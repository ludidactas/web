/**
 * Migración `ids-opacos`: convierte claves de Redis que usan la identidad real como userId a ids
 * opacos por sala (`sala:<id>:ids`).
 *
 * Implementa el protocolo de dos fases de `wss/migraciones/runner.ts`: planifica en lectura qué
 * claves migrar y cuáles desviar a `migraciones:pendientes:ids-opacos` (documentos corruptos o
 * tipos inesperados de Redis), para aplicar cada sala en un bloque `MULTI`/`EXEC` junto con
 * `sala:<id>:migrado_ids`.
 */
import { generarIdOpaco } from '../id-opaco'
import { asistenciaDeClaseSchema, eventoAsistenciaSchema } from '../validators/asistencia'
import { partidaSchema } from '../validators/go'
import { WssEstudianteSessionSchema } from '../validators/session'
import { versionado } from '../versionado'
import type { Planificador } from './runner'

export const MIGRACION_ID = 'ids-opacos'

const estudianteCodec = versionado({ schema: WssEstudianteSessionSchema })
const eventoCodec = versionado({ schema: eventoAsistenciaSchema })
const partidaCodec = versionado({ schema: partidaSchema })
const asistenciaDeClaseCodec = versionado({
  schema: asistenciaDeClaseSchema,
  migraciones: [
    (doc) => ({
      ...doc,
      estudiantes: Array.isArray(doc.estudiantes)
        ? doc.estudiantes.map((estudiante) => {
            if (typeof estudiante !== 'object' || estudiante === null || 'identidad' in estudiante) return estudiante
            return { ...estudiante, identidad: (estudiante as Record<string, unknown>).userId }
          })
        : doc.estudiantes,
    }),
  ],
})

const escaparPatron = (s: string) => s.replace(/[\\*?[\]]/g, '\\$&')

async function planificarSala(planificador: Planificador, salaId: string): Promise<void> {
  const k = (sufijo: string) => `sala:${salaId}:${sufijo}`
  const prefijo = (sufijo: string) => escaparPatron(k(sufijo))

  await planificador.unidad(salaId, async (u) => {
    // Sin `idOpaco`, que escribe en redis al resolver: los ids van en el MULTI de la sala.
    const idsExistentes = (await u.leerHash(k('ids'), 'ids')) ?? {}
    const ids = new Map(Object.entries(idsExistentes))
    const idsOpacos = new Set(ids.values())
    const idsNuevos: string[] = []
    const resolver = (identidad: string) => {
      const existente = ids.get(identidad)
      if (existente) return existente
      if (idsOpacos.has(identidad)) return identidad
      const id = generarIdOpaco()
      ids.set(identidad, id)
      idsOpacos.add(id)
      idsNuevos.push(identidad, id)
      return id
    }

    const estudiantes = await u.leerHash(k('estudiantes'), 'estudiantes')
    if (estudiantes !== null) {
      const porId = new Map<string, { valor: string; yaOpaco: boolean }>()
      let omitidos = 0
      for (const [identidad, str] of Object.entries(estudiantes)) {
        const session = u.parsearElemento(str, (s) => estudianteCodec.parsear(s), {
          origen: 'estudiantes',
          clave: k('estudiantes'),
          campo: identidad,
        })
        if (!session) {
          omitidos++
          continue
        }
        const id = resolver(identidad)
        const yaOpaco = identidad === id
        const previo = porId.get(id)
        if (!previo || yaOpaco) {
          porId.set(id, { valor: estudianteCodec.serializar({ ...session, userId: id }), yaOpaco })
        }
      }
      const planilla = [...porId.entries()].flatMap(([id, { valor }]) => [id, valor])
      if (planilla.length > 0 || omitidos > 0) u.reemplazar(k('estudiantes'), 'hset', planilla)
    }

    const listaAsistencia = await u.leerLista(k('asistencia'), 'asistencia')
    if (listaAsistencia !== null) {
      const eventos: string[] = []
      let omitidos = 0
      for (const str of listaAsistencia) {
        const evento = u.parsearElemento(str, (s) => eventoCodec.parsear(s), {
          origen: 'asistencia',
          clave: k('asistencia'),
        })
        if (!evento) {
          omitidos++
          continue
        }
        eventos.push(eventoCodec.serializar({ ...evento, userId: resolver(evento.userId) }))
      }
      if (eventos.length > 0 || omitidos > 0) u.reemplazar(k('asistencia'), 'rpush', eventos)
    }

    const listaPendientes = await u.leerLista(k('asistencia_pendiente'), 'asistencia_pendiente')
    if (listaPendientes !== null) {
      const pendientes: string[] = []
      let omitidos = 0
      for (const str of listaPendientes) {
        const asistencia = u.parsearElemento(str, (s) => asistenciaDeClaseCodec.parsear(s), {
          origen: 'asistencia_pendiente',
          clave: k('asistencia_pendiente'),
        })
        if (!asistencia) {
          omitidos++
          continue
        }
        const estudiantesConId = asistencia.estudiantes.map((e) => ({ ...e, userId: resolver(e.identidad) }))
        pendientes.push(asistenciaDeClaseCodec.serializar({ ...asistencia, estudiantes: estudiantesConId }))
      }
      if (pendientes.length > 0 || omitidos > 0) u.reemplazar(k('asistencia_pendiente'), 'rpush', pendientes)
    }

    const clavesVotoPoll: { clave: string; pollId: string; tipo: string; usuario: string }[] = []
    for (const clave of await planificador.escanear(`${prefijo('poll:')}*`)) {
      const resto = clave.slice(k('poll:').length)
      const voto = resto.match(/^([^:]+):(votos|aportes):(.+)$/)
      if (voto) {
        if (await u.asegurarTipo(clave, 'set', `poll:${voto[2]}`)) {
          clavesVotoPoll.push({ clave, pollId: voto[1], tipo: voto[2], usuario: voto[3] })
        }
      } else if (/^[^:]+:votantes$/.test(resto) || /^[^:]+:opcion:[^:]+:votantes$/.test(resto)) {
        const votantes = await u.leerSet(clave, 'poll:votantes')
        if (votantes !== null) u.reemplazar(clave, 'sadd', votantes.map((miembro) => resolver(miembro)))
      }
    }

    const gruposPoll = new Map<string, string[]>()
    for (const { clave, pollId, tipo, usuario } of clavesVotoPoll) {
      const destino = k(`poll:${pollId}:${tipo}:${resolver(usuario)}`)
      const grupo = gruposPoll.get(destino) ?? []
      grupo.push(clave)
      gruposPoll.set(destino, grupo)
    }
    for (const [destino, origenes] of gruposPoll) {
      if (origenes.length === 1) {
        u.renombrar(origenes[0], destino)
        continue
      }
      const miembros = new Set<string>()
      for (const origen of origenes) {
        for (const miembro of await planificador.redis.smembers(origen)) miembros.add(miembro)
        if (origen !== destino) u.emitir(origen, 'del')
      }
      u.reemplazar(destino, 'sadd', [...miembros])
    }

    const goIndexEsSet = await u.asegurarTipo(k('go'), 'set', 'go:index')
    const gruposActiva = new Map<string, string[]>()
    const gruposStats = new Map<string, string[]>()

    for (const clave of await planificador.escanear(`${prefijo('go:')}*`)) {
      const resto = clave.slice(k('go:').length)
      const usuario = resto.match(/^(activa|stats):(.+)$/)
      if (usuario) {
        const tipo = usuario[1] as 'activa' | 'stats'
        const esperado = tipo === 'activa' ? 'string' : 'hash'
        if (!(await u.asegurarTipo(clave, esperado, `go:${tipo}`))) continue
        const destino = k(`go:${tipo}:${resolver(usuario[2])}`)
        const mapa = tipo === 'activa' ? gruposActiva : gruposStats
        const grupo = mapa.get(destino) ?? []
        grupo.push(clave)
        mapa.set(destino, grupo)
        continue
      }

      const str = await u.leerString(clave, 'go:partida')
      if (str === null) {
        if (goIndexEsSet) u.emitir(k('go'), 'srem', resto)
        continue
      }
      const partida = await u.parsearClave(clave, str, (s) => partidaCodec.parsear(s), 'go:partida')
      if (!partida) {
        if (goIndexEsSet) u.emitir(k('go'), 'srem', resto)
        continue
      }
      u.emitir(
        clave,
        'set',
        partidaCodec.serializar({
          ...partida,
          negro: { ...partida.negro, userId: resolver(partida.negro.userId) },
          blanco: { ...partida.blanco, userId: resolver(partida.blanco.userId) },
          ganadorUserId: partida.ganadorUserId === null ? null : resolver(partida.ganadorUserId),
        })
      )
    }

    for (const [destino, origenes] of gruposActiva) {
      if (origenes.length === 1) {
        u.renombrar(origenes[0], destino)
        continue
      }
      // Si coexisten la clave bajo identidad y la de id opaco, la de id opaco es más reciente.
      const ganadora = origenes.includes(destino) ? destino : origenes[0]
      for (const origen of origenes) {
        if (origen !== ganadora) u.emitir(origen, 'del')
      }
      u.renombrar(ganadora, destino)
    }

    for (const [destino, origenes] of gruposStats) {
      if (origenes.length === 1) {
        u.renombrar(origenes[0], destino)
        continue
      }
      const totales: Record<string, number> = {}
      for (const origen of origenes) {
        for (const [campo, valor] of Object.entries(await planificador.redis.hgetall(origen))) {
          totales[campo] = (totales[campo] ?? 0) + (Number(valor) || 0)
        }
        if (origen !== destino) u.emitir(origen, 'del')
      }
      const pares = Object.entries(totales).flatMap(([campo, n]) => [campo, String(n)])
      u.reemplazar(destino, 'hset', pares)
    }

    if (idsNuevos.length > 0) u.emitir(k('ids'), 'hset', ...idsNuevos)
    u.emitir(k('ultima_actividad'), 'set', String(planificador.ahora), 'NX')
    u.emitir(k('migrado_ids'), 'set', String(planificador.ahora))
  })
}

export async function planificarIds(planificador: Planificador): Promise<void> {
  const ids = await planificador.redis.hkeys('salas')
  for (const salaId of ids) {
    if ((await planificador.redis.exists(`sala:${salaId}:migrado_ids`)) === 1) continue
    await planificarSala(planificador, salaId)
  }
}
