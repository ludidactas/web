import { tableroVacio } from '@/lib/go/motor'
import { afterAll, beforeAll, describe, expect, it, spyOn } from 'bun:test'
import { migraciones } from '../wss/migraciones'
import { clavePendientes, clavesDeBackup } from '../wss/migraciones/backup'
import { MIGRACION_ID, planificarIds } from '../wss/migraciones/ids-opacos'
import {
  armarPlan,
  correrMigraciones,
  loguearResumenPlan,
  restaurarMigracion,
  type EntradaPendiente,
  type PlanMigracion,
} from '../wss/migraciones/runner'
import redis from '../wss/redis'
import { borrarSala, eliminarSalaDeProfe } from '../wss/salas/db'
import { AccesoSala, MetodosLogin, RolSala } from '../wss/validators/auth'
import { CONFIG_DEFAULTS } from '../wss/validators/overlay'
import type { SalaData } from '../wss/validators/salas'

const sufijo = crypto.randomUUID()
const prefijoCtl = `test-migrar-ids-ctl-${sufijo}`
const salaId = `test-migrar-ids-${sufijo}`
const salaRotaId = `test-migrar-ids-rota-${sufijo}`
const salaNombreId = `test-migrar-ids-nombre-${sufijo}`
const salaGoogleId = `test-migrar-ids-google-${sufijo}`
const salasMigradas = [salaId, salaNombreId, salaGoogleId]

const dni = '20333444555'
const nombre = 'Zoilo Quispe'
const nombreInvitado = 'Zoilo del Padrón'
const otroJugador = 'Bernabé Cárdenas'
const ip = '10.20.30.40'
const agente = 'Mozilla/5.0 (X11; Linux) Gecko/20100101 Firefox/130.0'
const emailProfe = `profe-${sufijo}@test.com`
const nombreProfe = 'Aurelia Quintanilla'
const dniDos = '27111222333'
const nombreDos = 'Facundo Ibarra'
const nombrePorNombre = 'Clotilde Mamani'
const emailGoogle = `ximena.vargas-${sufijo}@test.com`
const nombreGoogle = 'Ximena Vargas'
const avatarGoogle = `https://lh3.example.test/a/avatar-${sufijo}`
const secretos = [
  dni,
  nombre,
  nombreInvitado,
  otroJugador,
  ip,
  agente,
  emailProfe,
  nombreProfe,
  dniDos,
  nombreDos,
  nombrePorNombre,
  emailGoogle,
  nombreGoogle,
  avatarGoogle,
]

const salaDe = (id: string, metodo_login = MetodosLogin.DNI): SalaData => ({
  id,
  profe: { email: emailProfe, nombre: nombreProfe },
  config: {
    nombre_profe: nombreProfe,
    link: 'x',
    metodo_login,
    acceso: AccesoSala.Lista,
    overlay: CONFIG_DEFAULTS,
  },
})

const sesionVieja = {
  rol: RolSala.Estudiante,
  idSala: salaId,
  metodo: MetodosLogin.DNI,
  dni,
  nombre,
  userId: dni,
  userIp: ip,
  agente,
}

const sesionDos = {
  rol: RolSala.Estudiante,
  idSala: salaId,
  metodo: MetodosLogin.DNI,
  dni: dniDos,
  nombre: nombreDos,
  userId: dniDos,
  userIp: ip,
  agente,
}

const sesionPorNombre = {
  rol: RolSala.Estudiante,
  idSala: salaNombreId,
  metodo: MetodosLogin.Nombre,
  nombre: nombrePorNombre,
  userId: nombrePorNombre,
  userIp: ip,
  agente,
}

const sesionGoogle = {
  rol: RolSala.Estudiante,
  idSala: salaGoogleId,
  metodo: MetodosLogin.Google,
  email: emailGoogle,
  nombre: nombreGoogle,
  avatar: avatarGoogle,
  userId: emailGoogle,
  userIp: ip,
  agente,
}

const partidaVieja = {
  id: 'p1',
  salaId,
  tamaño: 9 as const,
  modo: 'partida' as const,
  negro: { userId: dni, nombre },
  blanco: { userId: otroJugador, nombre: otroJugador },
  tablero: tableroVacio(9),
  turno: 'N' as const,
  capturasNegras: 0,
  capturasBlancas: 0,
  pases: 0,
  historial: [],
  ultimaJugada: null,
  removidas: null,
  vivo: null,
  confirmaron: { negro: false, blanco: false },
  estado: 'jugando' as const,
  resultado: null,
  motivoFin: null,
  ganadorUserId: dni,
  creadaEn: '2026-01-01T00:00:00.000Z',
}

const pendienteViejo = {
  id: 'p1',
  tablero: tableroVacio(9),
  tamaño: 9 as const,
  removidas: null,
  creadaEn: partidaVieja.creadaEn,
  info: { modo: 'partida' as const, negro: nombre, blanco: otroJugador, ganador: 'negro' as const, puntos: null },
}

async function sembrar() {
  await redis.hset('salas', salaId, JSON.stringify(salaDe(salaId)))
  await redis.hset('salas_owners', salaId, emailProfe)
  await redis.sadd(`profe:${emailProfe}:salas`, salaId)
  await redis.hset(`sala:${salaId}:estudiantes`, dni, JSON.stringify(sesionVieja))
  await redis.sadd(`sala:${salaId}:allowed_list`, dni, dniDos)
  await redis.hset(`sala:${salaId}:estudiantes`, dniDos, JSON.stringify(sesionDos))
  await redis.hset(`sala:${salaId}:allowed_names`, dni, nombreInvitado)
  await redis.rpush(
    `sala:${salaId}:asistencia`,
    JSON.stringify({ userId: dni, evento: 'conexion', ts: 10 }),
    JSON.stringify({ userId: dni, evento: 'desconexion', ts: 20 })
  )
  await redis.rpush(
    `sala:${salaId}:asistencia_pendiente`,
    JSON.stringify({ inicio: 1, fin: 2, estudiantes: [{ userId: dni, nombre, presente: true }] })
  )
  await redis.hset(`sala:${salaId}:poll:p1:votos`, { a: 2, b: 1 })
  await redis.sadd(`sala:${salaId}:poll:p1:votos:${dni}`, 'a')
  await redis.sadd(`sala:${salaId}:poll:p1:aportes:${dni}`, 'a')
  await redis.sadd(`sala:${salaId}:poll:p1:votantes`, dni, otroJugador)
  await redis.sadd(`sala:${salaId}:poll:p1:opcion:a:votantes`, dni)
  await redis.sadd(`sala:${salaId}:poll:p1:opcion:b:votantes`, otroJugador)
  await redis.set(`sala:${salaId}:go:p1`, JSON.stringify(partidaVieja))
  await redis.sadd(`sala:${salaId}:go`, 'p1')
  await redis.set(`sala:${salaId}:go:activa:${dni}`, 'p1')
  await redis.hset(`sala:${salaId}:go:stats:${dni}`, { jugadas: 3, ganadas: 2 })
  await redis.hset(`sala:${salaId}:partidas_drive_pendientes`, 'p1', JSON.stringify(pendienteViejo))

  for (const [id, metodo, sesion, identidad] of [
    [salaNombreId, MetodosLogin.Nombre, sesionPorNombre, nombrePorNombre],
    [salaGoogleId, MetodosLogin.Google, sesionGoogle, emailGoogle],
  ] as const) {
    await redis.hset('salas', id, JSON.stringify(salaDe(id, metodo)))
    await redis.hset('salas_owners', id, emailProfe)
    await redis.sadd(`profe:${emailProfe}:salas`, id)
    await redis.hset(`sala:${id}:estudiantes`, identidad, JSON.stringify(sesion))
    await redis.rpush(
      `sala:${id}:asistencia`,
      JSON.stringify({ userId: identidad, evento: 'conexion', ts: 10 }),
      JSON.stringify({ userId: identidad, evento: 'desconexion', ts: 20 })
    )
  }
  await redis.sadd(`sala:${salaGoogleId}:allowed_list`, emailGoogle)

  await redis.hset('salas', salaRotaId, JSON.stringify(salaDe(salaRotaId)))
  await redis.hset(
    `sala:${salaRotaId}:estudiantes`,
    dni,
    '{no es json',
    dniDos,
    JSON.stringify({ ...sesionDos, idSala: salaRotaId })
  )
  await redis.sadd(`sala:${salaRotaId}:allowed_list`, dni, dniDos)
  await redis.rpush(
    `sala:${salaRotaId}:asistencia`,
    JSON.stringify({ userId: dniDos, evento: 'conexion', ts: 10 }),
    '{"userId":"x","evento":"invalido"}'
  )
  await redis.rpush(`sala:${salaRotaId}:asistencia_pendiente`, '{pendiente roto')
  await redis.sadd(`sala:${salaRotaId}:go`, 'p_rota')
  await redis.set(`sala:${salaRotaId}:go:p_rota`, '{"id":"p_rota","rota":true}')
  await redis.sadd(`sala:${salaRotaId}:go:basura_set`, 'x')
  await redis.sadd(`sala:${salaRotaId}:go:activa:${dni}`, 'p1')
  await redis.set(`sala:${salaRotaId}:poll:p1:votantes`, 'corrupto')
}

async function volcar(...ids: string[]): Promise<Record<string, unknown>> {
  const salida: Record<string, unknown> = {}
  for (const id of ids) {
    salida[`salas:${id}`] = await redis.hget('salas', id)
    salida[`owners:${id}`] = await redis.hget('salas_owners', id)
    let cursor = '0'
    do {
      const [next, claves] = await redis.scan(cursor, 'MATCH', `sala:${id}:*`, 'COUNT', 200)
      cursor = next
      for (const clave of claves) {
        const tipo = await redis.type(clave)
        if (tipo === 'string') salida[clave] = await redis.get(clave)
        if (tipo === 'hash') salida[clave] = await redis.hgetall(clave)
        if (tipo === 'set') salida[clave] = (await redis.smembers(clave)).sort()
        if (tipo === 'list') salida[clave] = await redis.lrange(clave, 0, -1)
      }
    } while (cursor !== '0')
  }
  let cursor = '0'
  do {
    const [next, claves] = await redis.scan(cursor, 'MATCH', 'profe:*', 'COUNT', 200)
    cursor = next
    for (const clave of claves) salida[clave] = (await redis.smembers(clave)).sort()
  } while (cursor !== '0')
  return salida
}

async function limpiarControl(prefijo: string): Promise<void> {
  const { meta, datos, ttls } = clavesDeBackup(prefijo, MIGRACION_ID)
  await redis.del(`${prefijo}:aplicadas`, clavePendientes(prefijo, MIGRACION_ID), meta, datos, ttls)
}

describe('migración ids-opacos', () => {
  let idEstudiante: string
  let idOtro: string
  let idDos: string
  let idDosRota: string
  let idPorNombre: string
  let idGoogle: string
  let antes: Record<string, unknown>
  let trasPlan: Record<string, unknown>
  let plan: PlanMigracion
  let corridas: string[]
  let consola: string

  beforeAll(async () => {
    await sembrar()
    antes = await volcar(...salasMigradas, salaRotaId)

    const salida: string[] = []
    const espias = (['log', 'error', 'warn'] as const).map((m) =>
      spyOn(console, m).mockImplementation((...args: unknown[]) => void salida.push(args.map(String).join(' ')))
    )
    try {
      plan = await armarPlan(redis, planificarIds)
      loguearResumenPlan(MIGRACION_ID, plan, true, prefijoCtl)
      trasPlan = await volcar(...salasMigradas, salaRotaId)
      corridas = await correrMigraciones(redis, migraciones, { prefijo: prefijoCtl, exigirExclusividad: false })
    } finally {
      espias.forEach((e) => e.mockRestore())
    }
    consola = salida.join('\n')

    const idDe = async (sala: string, identidad: string) => (await redis.hget(`sala:${sala}:ids`, identidad))!
    idEstudiante = await idDe(salaId, dni)
    idOtro = await idDe(salaId, otroJugador)
    idDos = await idDe(salaId, dniDos)
    idDosRota = await idDe(salaRotaId, dniDos)
    idPorNombre = await idDe(salaNombreId, nombrePorNombre)
    idGoogle = await idDe(salaGoogleId, emailGoogle)
  })

  afterAll(async () => {
    for (const id of [...salasMigradas, salaRotaId]) {
      await borrarSala(id)
      await eliminarSalaDeProfe(emailProfe, id)
    }
    await redis.srem(`profe:${emailProfe}:salas`, ...salasMigradas, salaRotaId)
    await limpiarControl(prefijoCtl)
  })

  it('armarPlan no cambia ninguna clave y clasifica los pendientes sin error', () => {
    expect(trasPlan).toEqual(antes)
    expect(plan.unidades.map((u) => u.etiqueta)).toEqual(expect.arrayContaining([...salasMigradas, salaRotaId]))
    expect(plan.pendientes.filter((p) => p.unidad === salaRotaId)).toHaveLength(7)
  })

  it('no imprime datos personales y reporta la sala con pendientes por su id', () => {
    for (const secreto of secretos) expect(consola).not.toContain(secreto)
    expect(consola).toContain(salaRotaId)
  })

  it('los ids quedan con la identidad sin cifrar como campo', async () => {
    expect(corridas).toEqual([MIGRACION_ID])
    expect((await redis.hkeys(`sala:${salaId}:ids`)).sort()).toEqual([dni, dniDos, otroJugador].sort())
    expect(await redis.hkeys(`sala:${salaNombreId}:ids`)).toEqual([nombrePorNombre])
    expect(await redis.hkeys(`sala:${salaGoogleId}:ids`)).toEqual([emailGoogle])
  })

  it('la marca de migración quedó escrita también en la sala con entradas pendientes', async () => {
    for (const id of [...salasMigradas, salaRotaId]) expect(await redis.exists(`sala:${id}:migrado_ids`)).toBe(1)
  })

  it('la planilla queda por id, sin IP ni User-Agent', async () => {
    expect((await redis.hkeys(`sala:${salaId}:estudiantes`)).sort()).toEqual([idEstudiante, idDos].sort())
    const documentos = await redis.hgetall(`sala:${salaId}:estudiantes`)
    const estudiante = JSON.parse(documentos[idEstudiante])
    expect(estudiante.userId).toBe(idEstudiante)
    expect(estudiante.userIp).toBeUndefined()
    expect(estudiante.agente).toBeUndefined()
    expect(JSON.parse(documentos[idDos]).userId).toBe(idDos)
  })

  it('la asistencia y los pendientes quedan por id, con la identidad intacta', async () => {
    const eventos = (await redis.lrange(`sala:${salaId}:asistencia`, 0, -1)).map((s) => JSON.parse(s))
    expect(eventos).toEqual([
      { userId: idEstudiante, evento: 'conexion', ts: 10, v: 0 },
      { userId: idEstudiante, evento: 'desconexion', ts: 20, v: 0 },
    ])

    const [pendiente] = (await redis.lrange(`sala:${salaId}:asistencia_pendiente`, 0, -1)).map((s) => JSON.parse(s))
    expect(pendiente.estudiantes).toEqual([{ userId: idEstudiante, identidad: dni, nombre, presente: true }])
  })

  it('las claves de encuestas y Go quedan por id', async () => {
    expect(await redis.exists(`sala:${salaId}:poll:p1:votos:${dni}`)).toBe(0)
    expect(await redis.exists(`sala:${salaId}:poll:p1:votos:${idEstudiante}`)).toBe(1)
    expect(await redis.exists(`sala:${salaId}:poll:p1:aportes:${idEstudiante}`)).toBe(1)
    expect(await redis.hgetall(`sala:${salaId}:poll:p1:votos`)).toEqual({ a: '2', b: '1' })
    expect((await redis.smembers(`sala:${salaId}:poll:p1:votantes`)).sort()).toEqual([idEstudiante, idOtro].sort())
    expect(await redis.smembers(`sala:${salaId}:poll:p1:opcion:a:votantes`)).toEqual([idEstudiante])
    expect(await redis.smembers(`sala:${salaId}:poll:p1:opcion:b:votantes`)).toEqual([idOtro])

    expect(await redis.get(`sala:${salaId}:go:activa:${dni}`)).toBeNull()
    expect(await redis.get(`sala:${salaId}:go:activa:${idEstudiante}`)).toBe('p1')
    expect(await redis.hgetall(`sala:${salaId}:go:stats:${idEstudiante}`)).toEqual({ jugadas: '3', ganadas: '2' })
    const partida = JSON.parse((await redis.get(`sala:${salaId}:go:p1`))!)
    expect(partida.negro).toEqual({ userId: idEstudiante, nombre })
    expect(partida.blanco).toEqual({ userId: idOtro, nombre: otroJugador })
    expect(partida.ganadorUserId).toBe(idEstudiante)
  })

  it('lo que la migración no toca queda igual', async () => {
    expect((await redis.smembers(`sala:${salaId}:allowed_list`)).sort()).toEqual([dni, dniDos].sort())
    expect(await redis.hgetall(`sala:${salaId}:allowed_names`)).toEqual({ [dni]: nombreInvitado })
    expect((await redis.smembers(`profe:${emailProfe}:salas`)).sort()).toEqual([...salasMigradas].sort())
    expect(await redis.hget('salas_owners', salaId)).toBe(emailProfe)
    expect(JSON.parse((await redis.hget('salas', salaId))!)).toEqual(salaDe(salaId))
    expect(await redis.hgetall(`sala:${salaId}:partidas_drive_pendientes`)).toEqual({
      p1: JSON.stringify(pendienteViejo),
    })
    expect(await redis.exists(`sala:${salaId}:ultima_actividad`)).toBe(1)
  })

  it('las salas por nombre y por Google quedan por id', async () => {
    expect(await redis.hkeys(`sala:${salaNombreId}:estudiantes`)).toEqual([idPorNombre])
    expect(idPorNombre).not.toBe(nombrePorNombre)
    const eventos = (await redis.lrange(`sala:${salaNombreId}:asistencia`, 0, -1)).map((s) => JSON.parse(s))
    expect(eventos.map((e) => e.userId)).toEqual([idPorNombre, idPorNombre])

    expect(await redis.hkeys(`sala:${salaGoogleId}:estudiantes`)).toEqual([idGoogle])
    expect(idGoogle).not.toBe(emailGoogle)
    expect(await redis.smembers(`sala:${salaGoogleId}:allowed_list`)).toEqual([emailGoogle])
  })

  it('en una sala con datos rotos, los datos válidos migran a id opaco', async () => {
    expect(await redis.hkeys(`sala:${salaRotaId}:estudiantes`)).toEqual([idDosRota])
    expect(idDosRota).not.toBe(dniDos)

    const eventosRota = (await redis.lrange(`sala:${salaRotaId}:asistencia`, 0, -1)).map((s) => JSON.parse(s))
    expect(eventosRota).toEqual([{ userId: idDosRota, evento: 'conexion', ts: 10, v: 0 }])
  })

  it('los ítems malformados y claves con tipo inesperado se sacan de las claves activas', async () => {
    expect(await redis.exists(`sala:${salaRotaId}:asistencia_pendiente`)).toBe(0)
    expect(await redis.exists(`sala:${salaRotaId}:go:p_rota`)).toBe(0)
    expect(await redis.smembers(`sala:${salaRotaId}:go`)).not.toContain('p_rota')
    expect(await redis.exists(`sala:${salaRotaId}:go:basura_set`)).toBe(0)
    expect(await redis.exists(`sala:${salaRotaId}:go:activa:${dni}`)).toBe(0)
    expect(await redis.exists(`sala:${salaRotaId}:poll:p1:votantes`)).toBe(0)
  })

  it('las entradas rechazadas quedan en pendientes:ids-opacos con su valor o DUMP y TTL', async () => {
    const clave = clavePendientes(prefijoCtl, MIGRACION_ID)
    expect(await redis.ttl(clave)).toBeGreaterThan(0)

    const guardadas = Object.values(await redis.hgetall(clave))
      .map((s) => JSON.parse(s) as EntradaPendiente)
      .filter((e) => e.unidad === salaRotaId)
    expect(guardadas).toHaveLength(7)
    expect(guardadas.map((e) => e.origen).sort()).toEqual(
      [
        'asistencia',
        'asistencia_pendiente',
        'estudiantes',
        'go:activa',
        'go:partida',
        'go:partida',
        'poll:votantes',
      ].sort()
    )
    expect(guardadas.find((e) => e.origen === 'estudiantes')).toMatchObject({ campo: dni, valor: '{no es json' })
    for (const e of guardadas.filter((x) => x.origen.startsWith('go:') || x.origen.startsWith('poll:'))) {
      expect(typeof e.dumpBase64).toBe('string')
    }
  })

  it('correr dos veces es idempotente y no cambia ninguna clave', async () => {
    const primera = await volcar(...salasMigradas, salaRotaId)
    const segunda = await correrMigraciones(redis, migraciones, { prefijo: prefijoCtl, exigirExclusividad: false })
    expect(segunda).toEqual([])
    expect(await volcar(...salasMigradas, salaRotaId)).toEqual(primera)
  })
})

describe('ids-opacos en sala mixta (datos pre-migración + ids opacos vivos)', () => {
  const sufijoMixta = crypto.randomUUID()
  const prefijoMixta = `test-migrar-ids-mixta-ctl-${sufijoMixta}`
  const salaMixtaId = `test-migrar-ids-mixta-${sufijoMixta}`
  const opacoExistente = 'aaaa111122223333'
  const opacoOtro = 'bbbb444455556666'

  beforeAll(async () => {
    await redis.hset('salas', salaMixtaId, JSON.stringify(salaDe(salaMixtaId)))
    await redis.hset(`sala:${salaMixtaId}:ids`, dni, opacoExistente, otroJugador, opacoOtro)
    await redis.hset(
      `sala:${salaMixtaId}:estudiantes`,
      dni,
      JSON.stringify({ ...sesionVieja, idSala: salaMixtaId, nombre: 'Nombre Viejo', userId: dni }),
      opacoExistente,
      JSON.stringify({ ...sesionVieja, idSala: salaMixtaId, nombre: 'Nombre Nuevo', userId: opacoExistente }),
      opacoOtro,
      JSON.stringify({
        rol: RolSala.Estudiante,
        idSala: salaMixtaId,
        metodo: MetodosLogin.Nombre,
        nombre: otroJugador,
        userId: opacoOtro,
      })
    )
    await redis.rpush(
      `sala:${salaMixtaId}:asistencia`,
      JSON.stringify({ userId: dni, evento: 'conexion', ts: 10 }),
      JSON.stringify({ userId: opacoExistente, evento: 'desconexion', ts: 20 })
    )
    await redis.sadd(`sala:${salaMixtaId}:poll:p1:votos:${dni}`, 'a')
    await redis.sadd(`sala:${salaMixtaId}:poll:p1:votos:${opacoExistente}`, 'b')
    await redis.sadd(`sala:${salaMixtaId}:poll:p1:aportes:${opacoExistente}`, 'x')
    await redis.sadd(`sala:${salaMixtaId}:poll:p1:votantes`, dni, opacoExistente, opacoOtro)
    await redis.set(`sala:${salaMixtaId}:go:activa:${dni}`, 'p_vieja')
    await redis.set(`sala:${salaMixtaId}:go:activa:${opacoExistente}`, 'p_nueva')
    await redis.hset(`sala:${salaMixtaId}:go:stats:${dni}`, { jugadas: '3', ganadas: '2' })
    await redis.hset(`sala:${salaMixtaId}:go:stats:${opacoExistente}`, { jugadas: '4', ganadas: '1' })
    await redis.set(
      `sala:${salaMixtaId}:go:p_mixta`,
      JSON.stringify({
        ...partidaVieja,
        id: 'p_mixta',
        salaId: salaMixtaId,
        negro: { userId: dni, nombre },
        blanco: { userId: opacoOtro, nombre: otroJugador },
        ganadorUserId: opacoExistente,
      })
    )

    await correrMigraciones(redis, migraciones, { prefijo: prefijoMixta, exigirExclusividad: false })
  })

  afterAll(async () => {
    await borrarSala(salaMixtaId)
    await limpiarControl(prefijoMixta)
  })

  it('no re-randomiza ids que ya son valores en sala:<id>:ids', async () => {
    expect(await redis.hgetall(`sala:${salaMixtaId}:ids`)).toEqual({
      [dni]: opacoExistente,
      [otroJugador]: opacoOtro,
    })
  })

  it('en estudiantes, colapsa el par mixto bajo el id opaco existente conservando la sesión nueva', async () => {
    expect((await redis.hkeys(`sala:${salaMixtaId}:estudiantes`)).sort()).toEqual([opacoExistente, opacoOtro])
    const guardado = JSON.parse((await redis.hget(`sala:${salaMixtaId}:estudiantes`, opacoExistente))!)
    expect(guardado.userId).toBe(opacoExistente)
    expect(guardado.nombre).toBe('Nombre Nuevo')
  })

  it('en asistencia, unifica eventos viejos y nuevos bajo el mismo id opaco', async () => {
    const eventos = (await redis.lrange(`sala:${salaMixtaId}:asistencia`, 0, -1)).map((s) => JSON.parse(s))
    expect(eventos).toEqual([
      { userId: opacoExistente, evento: 'conexion', ts: 10, v: 0 },
      { userId: opacoExistente, evento: 'desconexion', ts: 20, v: 0 },
    ])
  })

  it('en encuestas, une los sets de clave vieja y nueva, conserva aportes ya opacos y deduplica votantes', async () => {
    expect(await redis.exists(`sala:${salaMixtaId}:poll:p1:votos:${dni}`)).toBe(0)
    expect((await redis.smembers(`sala:${salaMixtaId}:poll:p1:votos:${opacoExistente}`)).sort()).toEqual(['a', 'b'])
    expect(await redis.smembers(`sala:${salaMixtaId}:poll:p1:aportes:${opacoExistente}`)).toEqual(['x'])
    expect((await redis.smembers(`sala:${salaMixtaId}:poll:p1:votantes`)).sort()).toEqual([opacoExistente, opacoOtro])
  })

  it('en go:activa, conserva la partida activa nueva (opaca) y elimina la vieja', async () => {
    expect(await redis.exists(`sala:${salaMixtaId}:go:activa:${dni}`)).toBe(0)
    expect(await redis.get(`sala:${salaMixtaId}:go:activa:${opacoExistente}`)).toBe('p_nueva')
  })

  it('en go:stats, suma jugadas y ganadas de la clave vieja y la nueva y elimina la vieja', async () => {
    expect(await redis.exists(`sala:${salaMixtaId}:go:stats:${dni}`)).toBe(0)
    expect(await redis.hgetall(`sala:${salaMixtaId}:go:stats:${opacoExistente}`)).toEqual({
      jugadas: '7',
      ganadas: '3',
    })
  })

  it('en partidas de Go, resuelve la identidad vieja y conserva intactos los ids ya opacos', async () => {
    const partida = JSON.parse((await redis.get(`sala:${salaMixtaId}:go:p_mixta`))!)
    expect(partida.negro.userId).toBe(opacoExistente)
    expect(partida.blanco.userId).toBe(opacoOtro)
    expect(partida.ganadorUserId).toBe(opacoExistente)
  })
})

describe('correrMigraciones con ids-opacos ante claves malformadas', () => {
  const sufijoRunner = crypto.randomUUID()
  const prefijoRunner = `migraciones-ids-resiliencia-${sufijoRunner}`
  const salaRunnerId = `test-migr-ids-runner-${sufijoRunner}`

  beforeAll(async () => {
    await redis.hset('salas', salaRunnerId, JSON.stringify(salaDe(salaRunnerId)))
    await redis.hset(`sala:${salaRunnerId}:estudiantes`, dni, JSON.stringify({ ...sesionVieja, idSala: salaRunnerId }))
    await redis.sadd(`sala:${salaRunnerId}:go:clave_set_vieja`, 'fosil')
    await redis.set(`sala:${salaRunnerId}:go:partida_rota`, '{json truncado')
  })

  afterAll(async () => {
    await borrarSala(salaRunnerId)
    await limpiarControl(prefijoRunner)
  })

  it('completa la migración con TTL en pendientes y restaurarMigracion devuelve las claves originales', async () => {
    const silenciar = spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const corridas = await correrMigraciones(redis, migraciones, {
        prefijo: prefijoRunner,
        exigirExclusividad: false,
      })
      expect(corridas).toEqual([MIGRACION_ID])
    } finally {
      silenciar.mockRestore()
    }
    const clave = clavePendientes(prefijoRunner, MIGRACION_ID)
    expect(await redis.exists(`sala:${salaRunnerId}:migrado_ids`)).toBe(1)
    expect(await redis.ttl(clave)).toBeGreaterThan(0)
    const pendientes = Object.values(await redis.hgetall(clave))
      .map((s) => JSON.parse(s) as EntradaPendiente)
      .filter((e) => e.unidad === salaRunnerId)
    expect(pendientes).toHaveLength(2)

    await restaurarMigracion(redis, MIGRACION_ID, { prefijo: prefijoRunner, exigirExclusividad: false })
    expect(await redis.exists(`sala:${salaRunnerId}:migrado_ids`)).toBe(0)
    expect(await redis.smembers(`sala:${salaRunnerId}:go:clave_set_vieja`)).toEqual(['fosil'])
    expect(await redis.get(`sala:${salaRunnerId}:go:partida_rota`)).toBe('{json truncado')
    expect(await redis.exists(clave)).toBe(0)
  })
})

describe('ids-opacos en sala con datos sanos, ya opacos y rotos conviviendo', () => {
  const sufijoConvivencia = crypto.randomUUID()
  const prefijoConvivencia = `test-migrar-ids-convivencia-ctl-${sufijoConvivencia}`
  const salaConvivenciaId = `test-migrar-ids-convivencia-${sufijoConvivencia}`
  const opacoExistente = 'cccc777788889999'
  const dniTres = '23444555666'
  const nombreTres = 'Teófilo Alarcón'
  let idTres: string

  beforeAll(async () => {
    await redis.hset('salas', salaConvivenciaId, JSON.stringify(salaDe(salaConvivenciaId)))
    await redis.hset(`sala:${salaConvivenciaId}:ids`, dni, opacoExistente)
    await redis.hset(
      `sala:${salaConvivenciaId}:estudiantes`,
      opacoExistente,
      '{sesion rota',
      dni,
      JSON.stringify({ ...sesionVieja, idSala: salaConvivenciaId, userId: dni }),
      dniTres,
      JSON.stringify({ ...sesionVieja, idSala: salaConvivenciaId, dni: dniTres, nombre: nombreTres, userId: dniTres })
    )
    await redis.rpush(
      `sala:${salaConvivenciaId}:asistencia_pendiente`,
      JSON.stringify({ inicio: 1, fin: 2, estudiantes: [{ userId: dni, nombre, presente: true }] }),
      '{pendiente roto'
    )
    await redis.sadd(`sala:${salaConvivenciaId}:go`, 'p_sana', 'p_rota')
    await redis.set(
      `sala:${salaConvivenciaId}:go:p_sana`,
      JSON.stringify({
        ...partidaVieja,
        id: 'p_sana',
        salaId: salaConvivenciaId,
        negro: { userId: dni, nombre },
        blanco: { userId: dniTres, nombre: nombreTres },
        ganadorUserId: opacoExistente,
      })
    )
    await redis.set(`sala:${salaConvivenciaId}:go:p_rota`, '{"id":"p_rota","rota":true}')
    await redis.sadd(`sala:${salaConvivenciaId}:go:basura_set`, 'x')
    await redis.sadd(`sala:${salaConvivenciaId}:go:activa:${opacoExistente}`, 'p_corrupta')
    await redis.set(`sala:${salaConvivenciaId}:go:activa:${dni}`, 'p_sana')
    await redis.hset(`sala:${salaConvivenciaId}:go:stats:${dniTres}`, { jugadas: '2', ganadas: '1' })
    await redis.set(`sala:${salaConvivenciaId}:poll:p1:votos:${opacoExistente}`, 'voto_corrupto')
    await redis.sadd(`sala:${salaConvivenciaId}:poll:p1:votos:${dni}`, 'a')
    await redis.set(`sala:${salaConvivenciaId}:poll:p1:votantes`, 'corrupto')
    await redis.sadd(`sala:${salaConvivenciaId}:poll:p2:votantes`, dni, opacoExistente, dniTres)

    const silenciar = spyOn(console, 'warn').mockImplementation(() => {})
    try {
      await correrMigraciones(redis, migraciones, { prefijo: prefijoConvivencia, exigirExclusividad: false })
    } finally {
      silenciar.mockRestore()
    }
    idTres = (await redis.hget(`sala:${salaConvivenciaId}:ids`, dniTres))!
  })

  afterAll(async () => {
    await borrarSala(salaConvivenciaId)
    await limpiarControl(prefijoConvivencia)
  })

  it('en asistencia_pendiente con ítems sanos y rotos, conserva migrada la clase sana y saca el ítem roto de la lista activa', async () => {
    const lista = (await redis.lrange(`sala:${salaConvivenciaId}:asistencia_pendiente`, 0, -1)).map((s) =>
      JSON.parse(s)
    )
    expect(lista).toHaveLength(1)
    expect(lista[0].estudiantes).toEqual([{ userId: opacoExistente, identidad: dni, nombre, presente: true }])
  })

  it('en Go con partidas sanas y rotas, p_sana migra y permanece en el índice mientras p_rota sale de las claves activas', async () => {
    expect(await redis.smembers(`sala:${salaConvivenciaId}:go`)).toEqual(['p_sana'])
    expect(await redis.exists(`sala:${salaConvivenciaId}:go:p_rota`)).toBe(0)
    expect(await redis.exists(`sala:${salaConvivenciaId}:go:basura_set`)).toBe(0)

    const partida = JSON.parse((await redis.get(`sala:${salaConvivenciaId}:go:p_sana`))!)
    expect(partida.negro.userId).toBe(opacoExistente)
    expect(partida.blanco.userId).toBe(idTres)
    expect(partida.ganadorUserId).toBe(opacoExistente)
  })

  it('en colisión entre dato viejo sano y destino opaco corrupto, prevalece el dato sano bajo el id opaco', async () => {
    expect((await redis.hkeys(`sala:${salaConvivenciaId}:estudiantes`)).sort()).toEqual([opacoExistente, idTres].sort())
    const estudiante = JSON.parse((await redis.hget(`sala:${salaConvivenciaId}:estudiantes`, opacoExistente))!)
    expect(estudiante.userId).toBe(opacoExistente)
    expect(estudiante.nombre).toBe(nombre)

    expect(await redis.exists(`sala:${salaConvivenciaId}:go:activa:${dni}`)).toBe(0)
    expect(await redis.get(`sala:${salaConvivenciaId}:go:activa:${opacoExistente}`)).toBe('p_sana')

    expect(await redis.exists(`sala:${salaConvivenciaId}:poll:p1:votos:${dni}`)).toBe(0)
    expect(await redis.smembers(`sala:${salaConvivenciaId}:poll:p1:votos:${opacoExistente}`)).toEqual(['a'])
  })

  it('las claves sanas vecinas de encuestas y go:stats migran a id opaco pese a las claves corruptas de la misma sala', async () => {
    expect(await redis.exists(`sala:${salaConvivenciaId}:poll:p1:votantes`)).toBe(0)
    expect((await redis.smembers(`sala:${salaConvivenciaId}:poll:p2:votantes`)).sort()).toEqual(
      [opacoExistente, idTres].sort()
    )
    expect(await redis.exists(`sala:${salaConvivenciaId}:go:stats:${dniTres}`)).toBe(0)
    expect(await redis.hgetall(`sala:${salaConvivenciaId}:go:stats:${idTres}`)).toEqual({ jugadas: '2', ganadas: '1' })
  })

  it('las 7 entradas desviadas de las claves activas quedan resguardadas en pendientes:ids-opacos con TTL, sin re-randomizar ids', async () => {
    expect(await redis.hgetall(`sala:${salaConvivenciaId}:ids`)).toEqual({
      [dni]: opacoExistente,
      [dniTres]: idTres,
    })

    const clave = clavePendientes(prefijoConvivencia, MIGRACION_ID)
    expect(await redis.ttl(clave)).toBeGreaterThan(0)

    const guardadas = Object.values(await redis.hgetall(clave))
      .map((s) => JSON.parse(s) as EntradaPendiente)
      .filter((e) => e.unidad === salaConvivenciaId)
    expect(guardadas).toHaveLength(7)
    expect(guardadas.map((e) => e.origen).sort()).toEqual(
      [
        'asistencia_pendiente',
        'estudiantes',
        'go:activa',
        'go:partida',
        'go:partida',
        'poll:votantes',
        'poll:votos',
      ].sort()
    )
    expect(guardadas.find((e) => e.origen === 'estudiantes')).toMatchObject({
      campo: opacoExistente,
      valor: '{sesion rota',
    })
    expect(guardadas.find((e) => e.origen === 'asistencia_pendiente')).toMatchObject({
      valor: '{pendiente roto',
    })
    for (const e of guardadas.filter((x) => x.origen.startsWith('go:') || x.origen.startsWith('poll:'))) {
      expect(typeof e.dumpBase64).toBe('string')
    }
  })
})
