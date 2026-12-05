import { randomUUID } from 'crypto'
import { mergeDeep } from 'remeda'

import { io } from '../io'
import redis from '../redis'
import { rooms } from '../rooms'
import { SocketProfe } from '../middleware/roles'
import { AccesoSala, RolSala } from '../validators/auth'
import { claveDeIdentidad, ETIQUETA_IDENTIDAD } from '../invitados/identidad'
import { ConfigActualizableParcial, configSala, ConfigSala, SalaData } from '../validators/salas'
import { CONFIG_DEFAULTS } from '../validators/overlay'
import { identidadRealEstudiante, WssEstudianteSession, WssServerSession } from '../validators/session'
import { ListaPermitidos } from '../invitados/app'

import * as db from './db'
import { reconstruirIntervalos } from '../asistencia/evaluacion'
import { ErrorSesion, TipoErrorSesion } from '../validators/errors'
import { DataConSesion, RemoteSocketConSesion } from '../middleware/session'
import type { EventoComun, EventosEstudiante, EventosProfe, EventosPublico, PayloadComun } from '../contrato/eventos'

export type { SalaData } from './db'

/** Cómo arma el payload de un evento para cada rol: ver `broadcastPorRol`. */
type PayloadPorRol<K extends EventoComun> = {
  profe: () => Promise<EventosProfe[K]> | EventosProfe[K]
  estudiante: (userId: string) => Promise<EventosEstudiante[K]> | EventosEstudiante[K]
  publico: () => Promise<EventosPublico[K]> | EventosPublico[K]
}

export type Sala = Awaited<ReturnType<typeof Salas.get>>

// eslint-disable-next-line @typescript-eslint/no-namespace
export namespace Salas {
  /**
   * Devuelve la sala con las funciones para operar sobre ella. Si la sala no existe, lanza un error.
   *
   * @param salaId el id de la sala a obtener. Es la única info capturada en scope (¡no hay que capturar nada mutable! por eso pasamos el id y no la sala en sí)
   * @returns un objeto con funciones para operar sobre la sala, como `broadcast` para enviar mensajes a todos los clientes de la sala, o `listarEstudiantes` para obtener la lista de estudiantes conectados.
   */
  export async function get(salaId: string) {
    /** Devuelve una referencia fresca a la info más updateada en DB de la sala */
    async function getFromDb() {
      const sala = await db.getSala(salaId)
      if (!sala) throw new Error(`La sala ${salaId} no existe`)
      return sala
    }

    // Inmutable desde la creación de la sala, así que se puede capturar.
    const metodoLogin = (await getFromDb()).config.metodo_login

    /** Emite `evento` a cada conexión de la sala con el payload que `payloadDe` arma para su sesión. */
    async function emitirASala<K extends EventoComun>(
      evento: K,
      payloadDe: (sesion: WssServerSession | undefined) => Promise<unknown> | unknown
    ) {
      console.log(`📡 Broadcasteando evento '${evento}' en sala ${salaId}`)

      const sockets = await io.to(rooms.sala(salaId)).fetchSockets()

      await Promise.all(
        sockets.map(async (s) => {
          const payload = await payloadDe((s.data as DataConSesion | undefined)?.session)
          ;(s.emit as (evento: string, payload: unknown) => boolean)(evento, payload)
        })
      )
    }

    /** Envía el mismo payload a todos los roles de la sala. */
    const broadcast = <K extends EventoComun>(evento: K, data: PayloadComun<K>) => emitirASala(evento, () => data)

    /**
     * Envía a cada conexión de la sala el payload de su rol (profe y admin comparten el del profe; sin
     * sesión es público), para los eventos cuyo payload depende de quién lo recibe.
     */
    const broadcastPorRol = <K extends EventoComun>(evento: K, porRol: PayloadPorRol<K>) =>
      emitirASala(evento, (sesion) => {
        if (sesion?.rol === RolSala.Estudiante) return porRol.estudiante(sesion.userId)
        if (sesion?.rol === RolSala.Profe || sesion?.rol === RolSala.Admin) return porRol.profe()
        return porRol.publico()
      })

    /** `userIds` de los estudiantes con un socket vivo ahora mismo. */
    async function userIdsConectados() {
      const sockets = await io.in(rooms.estudiantes(salaId)).fetchSockets()
      return new Set(sockets.map((s) => s.data.session.userId))
    }

    /**
     * Indica si al `userId` le queda algún socket vivo, excluyendo `excluirSocketId`. Se usa al
     * desconectar para no marcar al estudiante como desconectado si sigue presente en otra pestaña/
     * clientId.
     */
    async function sigueConectado(userId: string, excluirSocketId?: string) {
      const sockets = await io.in(rooms.estudiantes(salaId)).fetchSockets()
      return sockets.some((s) => s.data.session.userId === userId && s.id !== excluirSocketId)
    }

    /** Si al profe le queda algún socket vivo, excluyendo `excluirSocketId`. */
    async function profeConectado(excluirSocketId?: string) {
      const sockets = await io.in(rooms.profe(salaId)).fetchSockets()
      return sockets.some((s) => s.id !== excluirSocketId)
    }

    /**
     * Devuelve la planilla de estudiantes de la sala: todos los que pasaron por ella (incluye
     * desconectados, con su sesión persistida), anotando `conectado` según tengan o no un socket
     * vivo ahora mismo. La presencia se deduce de los sockets, no se almacena.
     */
    async function listarEstudiantes() {
      const planilla = await db.getEstudiantes(salaId)
      const conectados = await userIdsConectados()

      return Object.values(planilla).map((session) => ({
        ...session,
        conectado: conectados.has(session.userId),
      }))
    }

    /** Se ocupa de kickear a los estudiantes que queden fuera luego de un cambio de auth (lista de permitido) */
    async function sanitizar() {
      const sala = await getFromDb()

      // Solo aplica cuando la sala admite únicamente a la lista
      if (sala.config.acceso !== AccesoSala.Lista) return

      // Se compara la identidad real de cada estudiante (nombre, DNI o email según el metodo_login) con la lista.
      const lista = ListaPermitidos.para(salaId, metodoLogin)
      const permitidos = new Set((await lista.obtener()).map((entrada) => claveDeIdentidad(metodoLogin, entrada)))

      // Seleccionamos los sockets de estudiantes cuya identidad real no esté en la lista de permitidos.
      const sockets = await io.in(rooms.estudiantes(salaId)).fetchSockets()
      const noPermitidos = sockets.filter(
        (s: RemoteSocketConSesion) =>
          s.data.session.rol === RolSala.Estudiante &&
          !permitidos.has(claveDeIdentidad(metodoLogin, identidadRealEstudiante(s.data.session)))
      )

      if (noPermitidos.length === 0) return

      console.warn(
        `⚠️  Kickeando estudiantes no permitidos en sala ${salaId}:`,
        noPermitidos.map((s) => s.data.session.userId)
      )

      // Los kickeamos
      noPermitidos.forEach((s) => {
        s.emit('sala:kick', {
          motivo: `Tu ${ETIQUETA_IDENTIDAD[metodoLogin]} ya no está en la lista de participantes permitidos.`,
        })
        s.disconnect()
      })
    }

    /** Desconecta, con aviso, todos los sockets del estudiante `userId`. */
    async function expulsar(userId: string, motivo: string) {
      const sockets = await io.in(rooms.estudiantes(salaId)).fetchSockets()
      sockets
        .filter((s: RemoteSocketConSesion) => s.data.session.userId === userId)
        .forEach((s) => {
          s.emit('sala:kick', { motivo })
          s.disconnect()
        })
    }

    /**
     * Registra el ingreso del estudiante: lo persiste en la planilla durable de la sala y anota su
     * conexión en el log de asistencia.
     */
    async function registrarIngreso(session: WssEstudianteSession) {
      await db.guardarEstudiante(salaId, session)
      await db.registrarEventoAsistencia(salaId, session.userId, 'conexion', Date.now())
      await db.marcarActividad(salaId)
    }

    /** Anota la desconexión del estudiante en el log de asistencia. */
    async function registrarDesconexion(userId: string) {
      await db.registrarEventoAsistencia(salaId, userId, 'desconexion', Date.now())
    }

    /** Devuelve, por userId, los intervalos de conexión reconstruidos del log de asistencia. */
    async function intervalosDeConexion() {
      return reconstruirIntervalos(await db.getEventosAsistencia(salaId))
    }

    async function actualizarConfig(config: ConfigActualizableParcial) {
      const sala = await getFromDb()
      const configActual = sala.config
      const merged = { ...mergeDeep(configActual, config) }

      for (const key of Object.keys(config)) {
        if ((config as Record<string, unknown>)[key] === null) delete (merged as Record<string, unknown>)[key]
      }

      const nuevaConfig = configSala.parse(merged)
      sala.config = nuevaConfig

      await db.guardarSala(sala)
    }

    return {
      id: salaId,

      /** Devuelve la sala actualizada */
      config: () => getFromDb().then((sala) => sala.config),

      /** Kickea a los estudiantes cuyo DNI/email no esté en la lista de permitidos actualizada */
      sanitizar,

      /** Desconecta, con aviso, los sockets de un estudiante */
      expulsar,

      /** Devuelve la lista de estudiantes, y anota si están presentes */
      listarEstudiantes,

      /** Broadcastea un mensaje a todos los sockets en la sala */
      broadcast,

      /** Broadcastea un mensaje cuyo payload depende del rol de cada socket */
      broadcastPorRol,

      /** Registra el ingreso del estudiante en la planilla durable de la sala (persiste su sesión) */
      registrarIngreso,

      /** Anota la desconexión del estudiante en el log de asistencia */
      registrarDesconexion,

      /** Indica si al estudiante le queda algún socket vivo (excluyendo el `socketId` dado) */
      sigueConectado,

      /** Indica si el profe tiene algún socket vivo ahora mismo */
      profeConectado,

      /** Devuelve, por userId, los intervalos de conexión reconstruidos del log de asistencia */
      intervalosDeConexion,

      /** Actualiza los campos mutables de la config (ya validados: `configActualizableParcial`) */
      actualizarConfig,

      /** Gestión de la lista de usuarios permitidos */
      listaPermitidos: () => ListaPermitidos.para(salaId, metodoLogin),

      /** Devuelve solo la data serializable (sin funciones) */
      raw: getFromDb,

      profe: (await getFromDb()).profe,
    }
  }

  export async function existe(salaId: string) {
    return db.existeSala(salaId)
  }

  export async function assertExiste(salaId: string) {
    if (!(await existe(salaId))) throw new ErrorSesion(TipoErrorSesion.SalaNoExiste, `La sala ${salaId} no existe.`)
  }

  /** Crea una sala nueva y la asigna al profe del socket. Devuelve la sala lista para operar. */
  export async function crear(socket: SocketProfe, config: Omit<ConfigSala, 'nombre_profe' | 'link' | 'overlay'>) {
    const id = randomUUID().split('-')[0]
    const email = socket.data.session.email

    // Los defaults de creación (metodo_login, acceso) los aplica `configCreacionSala` en el
    // caller; acá solo sumamos los campos que genera el server (incluida la config del overlay por defecto).
    const configCompleta: ConfigSala = {
      ...config,
      nombre_profe: socket.data.session.nombre || email,
      link: `${process.env.NEXT_PUBLIC_HOST}/sala/${id}/`,
      overlay: CONFIG_DEFAULTS,
    }

    const salaData: SalaData = {
      id,
      profe: { email, nombre: configCompleta.nombre_profe },
      config: configCompleta,
    }

    await db.guardarSala(salaData)
    await db.agregarSalaAProfe(email, id)
    await db.marcarActividad(id)
    // La sala nace con ids por sala: esta marca es la que usa `ids-opacos` para saltearla.
    await redis.set(`sala:${id}:migrado_ids`, String(Date.now()))

    console.log(`🏠 Sala ${id} creada para profe ${email}`)
    return await get(id)
  }

  /**
   * Elimina una sala: kickea a los clientes conectados, borra su data y sus claves derivadas, y
   * quita la relación con el profe. Se asume que el caller ya validó propiedad (`assertEsDueño`).
   */
  export async function eliminar(email: string, salaId: string) {
    const sockets = await io.in(rooms.sala(salaId)).fetchSockets()
    sockets.forEach((s) => {
      s.emit('sala:kick', { motivo: 'La sala fue eliminada.' })
      s.disconnect()
    })
    await db.borrarSala(salaId)
    await db.eliminarSalaDeProfe(email, salaId)
    console.log(`🗑️  Sala ${salaId} eliminada por ${email}`)
  }

  /** Funciones de relaciones: */

  /** Devuelve todas las salas (data cruda) de un profe. Puede ser una lista vacía. */
  export async function getSalasDeProfe(email: string): Promise<SalaData[]> {
    const ids = await db.getIdsSalasDeProfe(email)
    const salas = await Promise.all(ids.map((id) => db.getSala(id)))
    return salas.filter((s): s is SalaData => s !== null)
  }

  /**
   * Verifica que `email` sea el dueño de la sala. Si no lo es (o la sala no existe) lanza
   * `SalaNoExiste` — tratamos "no es tuya" como "no existe" para no filtrar salas ajenas.
   */
  export async function assertEsDueño(email: string, salaId: string) {
    const dueño = await db.getEmailProfe(salaId)
    if (dueño !== email)
      throw new ErrorSesion(TipoErrorSesion.SalaNoExiste, `La sala ${salaId} no existe o no te pertenece.`)
  }
}
