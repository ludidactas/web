import { DefaultEventsMap, ExtendedError, RemoteSocket, Socket } from 'socket.io'
import { z } from 'zod'
import { Salas } from '../salas/app'
import { socketIp } from '../utils'
import { MetodosLogin, PasaporteSchema, RolSala } from '../validators/auth'
import { ErrorSesion, TipoErrorSesion } from '../validators/errors'
import {
  identidadRealEstudiante,
  SESSION_ESTUDIANTE_POR_METODO_LOGIN,
  WssAdminSessionSchema,
  WssProfeSessionSchema,
  WssServerSession,
} from '../validators/session'
import { idOpaco } from '../id-opaco'
import {
  AuthGoogle,
  decodearTokenNextAuth,
  registradoComoAdmin,
  verificarYAutorizarAccesoEstudianteASala,
} from './auth'

// Acá tipamos el socket con la data de sesión, dependiendo del rol

/** Lo que vive en `socket.data` para una conexión autenticada. */
export type DataConSesion = {
  session: WssServerSession
}

/** Socket que ya pasó por autenticación y tiene una sesión válida, tiene .session */
export type SocketConSesion = Socket<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, DataConSesion>

/**
 * Equivalente a {@link SocketConSesion} pero para los sockets que devuelve `fetchSockets()`.
 * Es un snapshot de solo lectura.
 */
export type RemoteSocketConSesion = RemoteSocket<DefaultEventsMap, DataConSesion>

/** Lanza un ErrorSesion legible si el parseo de zod falla, sino devuelve la data tipada. */
const parsearAuth = <S extends z.ZodTypeAny>(schema: S, raw: unknown): z.infer<S> => {
  const { data, error, success } = schema.safeParse(raw)
  if (!success)
    throw new ErrorSesion(
      TipoErrorSesion.AuthInvalido,
      `Auth inválido: ${error.issues.map((e) => `${e.path.join('.')}: ${e.message}`).join(', ')}`
    )
  return data
}

/** Attachea la sesión al socket y la emite de inmediato al cliente, sin el campo de identidad real
 * (el dni queda en el server: lista de permitidos y planilla del profe). */
const abrirSesion = (socket: Socket, sessionData: WssServerSession) => {
  socket.data.session = sessionData
  console.log(`🤝 Abriendo sesión para ${sessionData.userId}`)

  const emision = { ...sessionData } as Record<string, unknown>
  delete emision.dni
  socket.emit('session:opened', emision)
}

/**
 * Hace login al server de websockets.
 * - Determina el rol del pasaporte.
 * - Si es estudiante: la sala decide el metodo de autenticación. Construimos la identidad contra el
 *   schema de ese metodo_login (inyectando el `metodo`, que el FE no manda), la verificamos contra la
 *   config (dni en lista, nombre libre) y recién ahí resolvemos su `userId` con el id opaco por sala.
 * - Si es profe o admin: validamos el token de Next y usamos su info para abrir la sesión.
 * - Público no establece sesión.
 */
const login = async (socket: SocketConSesion) => {
  // const { auth } = socket.handshake

  // Determinamos el rol.
  const auth = parsearAuth(PasaporteSchema, socket.handshake.auth)

  // Sesión de estudiante -- consultamos la config de la sala para autorizar.
  if (auth.rol === RolSala.Estudiante) {
    // Verificamos que la sala exista -- si no existe tira un error:
    await Salas.assertExiste(auth.idSala)

    const sala = await Salas.get(auth.idSala)

    const config = await sala.config()
    // Para auth de google, decodeamos el token a datos de usuario (la identidad es el email).
    let datosGoogle: AuthGoogle | undefined
    if (config.metodo_login === MetodosLogin.Google) {
      datosGoogle = decodearTokenNextAuth(auth.token)
    }

    // Una cuenta de Google puede no traer nombre: el email hace de nombre para mostrarlo.
    const identidadGoogle = datosGoogle && { ...datosGoogle, nombre: datosGoogle.nombre || datosGoogle.email }

    const identidad = parsearAuth(SESSION_ESTUDIANTE_POR_METODO_LOGIN[config.metodo_login], {
      ...auth,
      ...identidadGoogle,
      metodo: config.metodo_login,
    })

    // Verificamos la identidad contra la config de la sala (dni en lista, nombre libre, etc.)
    await verificarYAutorizarAccesoEstudianteASala(identidad, sala)

    // Recién con la identidad autorizada creamos/leemos su id en la sala.
    const session = { ...identidad, userId: await idOpaco(auth.idSala, identidadRealEstudiante(identidad)) }

    console.log(`👤 Iniciando sesión en la sala ${auth.idSala} desde IP ${socketIp(socket)}...`)
    abrirSesion(socket, session)
  }

  // Sesión de profe -- identidad pura. Qué sala opera NO se decide acá: se elige después con
  // `sala:abrir` (y ahí se valida propiedad). El token solo dice quién es.
  else if (auth.rol === RolSala.Profe) {
    const payload = decodearTokenNextAuth(auth.token)
    const session = parsearAuth(WssProfeSessionSchema, { rol: RolSala.Profe, ...payload })

    console.log(`🪪  Profe autenticado desde IP ${socketIp(socket)}...`)
    abrirSesion(socket, session)
  }

  // Sesión de admin -- requiere estar en la lista de admins; si no, se rechaza (no se degrada a profe).
  else if (auth.rol === RolSala.Admin) {
    const payload = decodearTokenNextAuth(auth.token)
    if (!registradoComoAdmin(payload.email))
      throw new ErrorSesion(TipoErrorSesion.AuthInvalido, 'No estás autorizado como admin.')

    const session = parsearAuth(WssAdminSessionSchema, { rol: RolSala.Admin, ...payload })

    console.log(`🪪  Admin autenticado desde IP ${socketIp(socket)}...`)
    abrirSesion(socket, session)
  }

  // Público: no establece sesión, pero la sala tiene que existir (si no, el cliente no recibiría nunca su config).
  else if (auth.rol === RolSala.Publico) {
    await Salas.assertExiste(auth.idSala)
    console.log(`👀 Cliente público conectado desde IP ${socketIp(socket)}...`)
  }

  // Los demás roles no establecen sesión y por lo tanto tampoco hacen login, se usa solo el auth del socket
  else {
    console.log(`👀 Cliente público conectado desde IP ${socketIp(socket)}...`)
  }
}

/** Los errores de `jsonwebtoken` se traducen a un mensaje que el usuario puede accionar. */
const mensajeDeError = (err: Error) => {
  if (err.name === 'TokenExpiredError') return 'Tu sesión venció. Recargá la página para volver a conectar.'
  if (err.name === 'JsonWebTokenError') return 'No pudimos validar tu sesión. Recargá la página o volvé a ingresar.'
  return err.message ?? 'Error de sesión'
}

/**
 * Middleware de sesión
 *
 * Las sesiones de estudiante son durables y anónimas.
 * Las sesiones de profe requieren token y caducan.
 */
export const conSession = async (socket: Socket, next: (err?: ExtendedError) => void) => {
  try {
    console.log('\n🔑 Conexión entrante efectuando login...')
    await login(socket)

    next()
  } catch (err) {
    console.log(`@conSession Error: `, err.message, 'con socketdata al momento: ', socket.data)
    err.data = {
      type: err instanceof ErrorSesion ? err.tipo : 'SessionError',
      message: mensajeDeError(err),
    }
    next(err)
  }
}
