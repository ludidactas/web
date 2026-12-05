import { describe, it, expect, beforeAll, afterAll, afterEach, mock, setSystemTime } from 'bun:test'

mock.module('../wss/io', () => ({
  io: { in: () => ({ fetchSockets: async () => [] }) },
}))

import * as db from '../wss/salas/db'
import { DURACION_MINIMA_CLASE_MS } from '../wss/asistencia/evaluacion'
import { FormaEvaluacionAsistencia, type CondicionAsistencia } from '../wss/validators/asistencia'
import { AccesoSala, MetodosLogin, RolSala } from '../wss/validators/auth'
import { WssEstudianteSessionSchema } from '../wss/validators/session'
import { CONFIG_DEFAULTS } from '../wss/validators/overlay'
import type { SalaData } from '../wss/validators/salas'

const MIN = 60_000
const T0 = 1_700_000_000_000

function salaCon(salaId: string, condicion: CondicionAsistencia | null): SalaData {
  return {
    id: salaId,
    profe: { email: 'profe@test.com', nombre: 'Profe Test' },
    config: {
      nombre: 'Sala test',
      nombre_profe: 'Profe Test',
      link: 'http://localhost/sala',
      metodo_login: MetodosLogin.Nombre,
      acceso: AccesoSala.Libre,
      condicion_asistencia: condicion,
      overlay: CONFIG_DEFAULTS,
    },
  }
}

function estudiante(salaId: string, nombre: string) {
  return WssEstudianteSessionSchema.parse({
    rol: RolSala.Estudiante,
    idSala: salaId,
    metodo: MetodosLogin.Nombre,
    nombre,
    userId: `handle-${nombre}`,
  })
}

let salaId: string
let seguimiento: typeof import('../wss/asistencia/seguimiento')

beforeAll(async () => {
  salaId = `test-asistencia-${Date.now()}`
  seguimiento = await import('../wss/asistencia/seguimiento')
})

afterEach(async () => {
  setSystemTime()
  // Cancela cierres pendientes.
  await seguimiento.registrarApertura(salaId)
  await db.borrarSala(salaId)
})

afterAll(async () => {
  await seguimiento.registrarApertura(salaId)
  await db.borrarSala(salaId)
})

/**
 * Abre la clase en `T0` y hace salir al profe `duracionMin` después, para probar cómo evalúa
 * `evaluarYEncolarClase` un registro ya cerrado — no pasa por `registrarApertura`/
 * `registrarSalidaDelProfe` (esas dos tienen sus propios tests en el describe de bullmq más abajo)
 * porque agendan un job real con `Date.now()`, y acá el reloj está mockeado: bullmq calcularía el
 * vencimiento contra un timestamp del pasado y lo procesaría de una, en paralelo con esta misma
 * llamada directa — dos evaluaciones para la misma clase.
 */
async function correrClase(duracionMin: number, registrarEventos: () => Promise<void>) {
  setSystemTime(T0)
  await db.guardarRegistroDeClase(salaId, { inicio: T0, fin: null })

  await registrarEventos()

  const fin = T0 + duracionMin * MIN
  setSystemTime(fin)
  await db.guardarRegistroDeClase(salaId, { inicio: T0, fin })

  await seguimiento.evaluarYEncolarClase(salaId)
}

describe('asistencia — pipeline completo contra Redis', () => {
  it('encola la clase evaluada con la presencia correcta y borra el log', async () => {
    const condicion: CondicionAsistencia = {
      forma_evaluacion: FormaEvaluacionAsistencia.TotalMinutos,
      minutos_minimos: 45,
    }
    await db.guardarSala(salaCon(salaId, condicion))

    const juan = estudiante(salaId, 'Juan')
    const maria = estudiante(salaId, 'María')
    await correrClase(60, async () => {
      await db.guardarEstudiante(salaId, juan)
      await db.guardarEstudiante(salaId, maria)
      // El log de asistencia registra el userId (id opaco por sala), igual que la planilla.
      await db.registrarEventoAsistencia(salaId, juan.userId, 'conexion', T0)
      await db.registrarEventoAsistencia(salaId, juan.userId, 'desconexion', T0 + 50 * MIN)
      await db.registrarEventoAsistencia(salaId, maria.userId, 'conexion', T0 + 40 * MIN)
      await db.registrarEventoAsistencia(salaId, maria.userId, 'desconexion', T0 + 50 * MIN)
    })

    const pendientes = await db.getAsistenciasPendientes(salaId)
    expect(pendientes).toHaveLength(1)
    expect(pendientes[0].inicio).toBe(T0)
    expect(pendientes[0].fin).toBe(T0 + 60 * MIN)

    const evaluados = [...pendientes[0].estudiantes].sort((a, b) => a.identidad.localeCompare(b.identidad))
    expect(evaluados).toEqual([
      { userId: juan.userId, identidad: 'Juan', nombre: 'Juan', presente: true },
      { userId: maria.userId, identidad: 'María', nombre: 'María', presente: false },
    ])

    expect(await db.getEventosAsistencia(salaId)).toEqual([])
    expect(await db.getRegistroDeClase(salaId)).toBeNull()
  })

  it('no encola nada si la sala no tiene condición de asistencia', async () => {
    await db.guardarSala(salaCon(salaId, null))

    await correrClase(60, async () => {
      await db.guardarEstudiante(salaId, estudiante(salaId, 'Juan'))
      await db.registrarEventoAsistencia(salaId, 'Juan', 'conexion', T0)
      await db.registrarEventoAsistencia(salaId, 'Juan', 'desconexion', T0 + 60 * MIN)
    })

    expect(await db.getAsistenciasPendientes(salaId)).toEqual([])
  })

  it('no encola nada si no se conectó ningún estudiante', async () => {
    const condicion: CondicionAsistencia = {
      forma_evaluacion: FormaEvaluacionAsistencia.TotalMinutos,
      minutos_minimos: 15,
    }
    await db.guardarSala(salaCon(salaId, condicion))

    await correrClase(60, async () => {})

    expect(await db.getAsistenciasPendientes(salaId)).toEqual([])
  })

  it('no encola nada si la clase duró menos del mínimo', async () => {
    const condicion: CondicionAsistencia = {
      forma_evaluacion: FormaEvaluacionAsistencia.TotalMinutos,
      minutos_minimos: 15,
    }
    await db.guardarSala(salaCon(salaId, condicion))

    await correrClase((DURACION_MINIMA_CLASE_MS - 1) / MIN, async () => {
      await db.guardarEstudiante(salaId, estudiante(salaId, 'Juan'))
      await db.registrarEventoAsistencia(salaId, 'Juan', 'conexion', T0)
      await db.registrarEventoAsistencia(salaId, 'Juan', 'desconexion', T0 + DURACION_MINIMA_CLASE_MS - 1)
    })

    expect(await db.getAsistenciasPendientes(salaId)).toEqual([])
  })

  it('no encola nada si la sala no existe', async () => {
    await correrClase(60, async () => {
      await db.registrarEventoAsistencia(salaId, 'Juan', 'conexion', T0)
    })

    expect(await db.getAsistenciasPendientes(salaId)).toEqual([])
    expect(await db.getRegistroDeClase(salaId)).toBeNull()
  })
})

describe('asistencia — el cierre de clase se agenda en la cola de bullmq', () => {
  it('registrarSalidaDelProfe agenda el cierre con el delay de gracia completo', async () => {
    await db.guardarSala(salaCon(salaId, null))
    await db.guardarRegistroDeClase(salaId, { inicio: Date.now(), fin: null })

    await seguimiento.registrarSalidaDelProfe(salaId)

    const job = await seguimiento.getJobDeCierrePendiente(salaId)
    expect(job).toBeDefined()
    expect(job?.data).toEqual({ salaId })
    expect(job?.opts.delay).toBe(20 * MIN)
  })

  it('registrarApertura cancela el cierre pendiente', async () => {
    await db.guardarSala(salaCon(salaId, null))
    await db.guardarRegistroDeClase(salaId, { inicio: Date.now(), fin: null })
    await seguimiento.registrarSalidaDelProfe(salaId)
    expect(await seguimiento.getJobDeCierrePendiente(salaId)).toBeDefined()

    await seguimiento.registrarApertura(salaId)

    expect(await seguimiento.getJobDeCierrePendiente(salaId)).toBeUndefined()
    expect(await db.getRegistroDeClase(salaId)).toEqual({ inicio: expect.any(Number), fin: null })
  })
})
