import { RolSala } from '@/wss/validators/auth'
import { Pasaporte } from '@/wss/validators/auth'
import { TipoErrorSesion } from '@/wss/validators/errors'
import { isNullish } from 'remeda'
import { toast } from 'sonner'
import { create } from 'zustand'
import { configurarListeners, handshake, limpiarListeners, SocketWssCli, urlWss } from './utils-socket-wss'
import { idAleatorio } from './utils-id'
import { diagnosticarFalloDeConexion, esFalloDeTransporte, MENSAJE_FALLO_CONEXION } from './diagnostico-conexion'

// Máquina de estados finitos para la conexión al WebSocket Server (WSS).

/** Representa los posibles estados de nuestra conexión al WebSocket Server (WSS). */
export enum StatusDeConexion {
  /** Conexión quieta. O bien todavía no intentamos conectar o bien ya cerramos la conexión. */
  Quieto = 'idle',
  /** Estableciendo conexión con el WSS. */
  Conectando = 'connecting',
  /** Conexión establecida :) */
  Conectado = 'connected',
  /** Error. Si el estado es este `error` contiene un mensaje. */
  Error = 'error',
  /** El servidor rechazó la conexión por una razón conocida (sala inexistente, DNI inválido, etc.). No reconecta automáticamente. */
  Rechazado = 'rechazado',
}

/** Enumera los estados de la conexión para los que tenemos que mostrar la pantalla de loading */
export const statusesDeCarga = [StatusDeConexion.Quieto, StatusDeConexion.Conectando]

type Estado = {
  socket: SocketWssCli | null
  status: StatusDeConexion
  error: string | null
  /** `true` si al llegar a `Quieto` fue por una desconexión inesperada (`_manejarDesconexion`), no por
   *  el estado inicial ni por un `desconectar()` deliberado. `useWss` la usa para aplicar el delay de
   *  reintento solo a reconexiones, no a la conexión inicial. */
  huboCaidaPrevia: boolean
  /** ID de la última llamada a `iniciarConexion`. Permite descartar handshakes que quedaron en vuelo
   *  tras un cleanup (p.ej. React StrictMode desmonta/remonta en dev). */
  _conexionActualId: string | null
  // Agregamos una función central para iniciar o re-intentar la conexión
  iniciarConexion: (auth: Pasaporte) => Promise<void>
  desconectar: () => void
  // Acciones internas para gestionar transiciones de estado
  _manejarError: (err: any) => Promise<void>
  _manejarDesconexion: (reason: string) => void
  _limpiarSocket: (reason?: string, huboCaida?: boolean) => void
}

/** Lógica de conexión y máquina de estados finitos para conexión del cliente al WSS */
export const conexionWss = create<Estado>((set, get) => ({
  socket: null,
  status: StatusDeConexion.Quieto,
  error: null,
  session: null,
  huboCaidaPrevia: false,
  _conexionActualId: null,

  // Creación/cierre del socket
  async iniciarConexion(auth) {
    const current = get()

    // Nos fijamos si hay un cambio de rol o sala en el socket para saber si es reconexión
    // (en cuyo caso, desconectar antes).
    // Maneja la transición Publico -> Autenticado.
    const sockAuth = current.socket && current.socket.auth

    const huboCambioDeSala =
      sockAuth &&
      sockAuth.rol === RolSala.Estudiante &&
      auth.rol === RolSala.Estudiante &&
      sockAuth.idSala !== auth.idSala

    const huboCambioDeRol = sockAuth && sockAuth.rol !== auth.rol

    const precisaAuthNueva = huboCambioDeRol || huboCambioDeSala

    // Si estamos intentando reconectar pero ya estamos conectados o en proceso, abortamos.
    if (!precisaAuthNueva && [StatusDeConexion.Conectado, StatusDeConexion.Conectando].includes(current.status)) {
      console.warn('❗ Conexión ya en curso o activa. Ignorando solicitud de inicio.')
      return
    }

    // Forzamos una desconexión limpia.
    if (precisaAuthNueva) {
      console.log('🔄 Detectado cambio de rol o sala. Forzando desconexión de socket anterior.')
      current.desconectar()
    }

    console.log(`🔌 Iniciando conexión WSS... Rol: ${auth.rol}`)
    const miId = idAleatorio() // Usamos un id para trackear la conexión y no abrir otra encima
    set({ status: StatusDeConexion.Conectando, error: null, _conexionActualId: miId, huboCaidaPrevia: false })

    try {
      // Handshake (crea el socket y lo retorna)
      const sock = await handshake(auth)

      // Si hubo un cleanup (StrictMode, desconexión manual) mientras el handshake estaba en vuelo,
      // descartamos este socket sin adjuntarle listeners — evita conexiones zombie.
      if (get()._conexionActualId !== miId) {
        console.warn('⚠️ Descartando handshake obsoleto.')
        sock.disconnect()
        return
      }

      // Asignamos los listeners del store *antes* de conectar
      configurarListeners({
        sock,
        listeners: {
          onConnect: (s) => set({ socket: s, status: StatusDeConexion.Conectado }),
          onDisconnect: (_, reason) => get()._manejarDesconexion(reason),
          onConnectionError: (_, err) => get()._manejarError(err),
        },
      })

      // Boom 🚀
      sock.connect()
    } catch (err) {
      console.error('Error durante el handshake:', err)
      set({ status: StatusDeConexion.Error, error: 'Error al iniciar el handshake.' })
    }
  },

  // Función pública para desconectar (cleanup forzada)
  desconectar(razon = 'Desconexión manual') {
    const { socket: sock, status } = get()

    if (isNullish(sock)) {
      // Limpiamos aunque no haya socket — cubre casos de Conectando y Error sin socket establecido
      if (status !== StatusDeConexion.Quieto) {
        console.warn('❗ Limpiando estado sin socket activo.')
        get()._limpiarSocket(razon)
      }
      return
    }

    console.log(`🔌 Desconectando del WSS (Forzado)...`)
    sock.disconnect()
    console.log(`♻️ Limpiando el socket`)
    get()._limpiarSocket(razon)
  },

  // Internas

  _limpiarSocket(razon = 'cleanup', huboCaida = false) {
    console.log(`🔄 Limpiando estado de conexión: ${razon}`)

    const sock = get().socket
    if (sock) limpiarListeners(sock)

    // Reseteamos todo el estado a Quieto, los errores en este punto ya fueron manejados y notificados al usuario.
    // El socket ya fue desconectado y limpiado, así que no hay riesgo de que quede un socket zombie con listeners activos.
    set({
      socket: null,
      status: StatusDeConexion.Quieto,
      error: null,
      _conexionActualId: null,
      huboCaidaPrevia: huboCaida,
    })
  },

  _manejarDesconexion(reason: string) {
    return get()._limpiarSocket(`Desconectado: ${reason}`, true)
  },

  async _manejarError(err: any) {
    let msg = err.data?.message ?? err.message ?? '⚠️ Error desconocido'

    // Un fallo de transporte (`xhr poll error`, etc.) no dice por qué: se sondea la red y el WSS para
    // mostrar la causa real (sin internet, server caído o conexión cortada).
    if (!err.data && esFalloDeTransporte(msg)) {
      const conexionId = get()._conexionActualId
      const causa = await diagnosticarFalloDeConexion(urlWss)
      // Si durante el sondeo hubo un cleanup o un nuevo intento, este error ya es obsoleto.
      if (get()._conexionActualId !== conexionId) return
      console.log('🩺 Diagnóstico de la falla de conexión:', causa)
      msg = MENSAJE_FALLO_CONEXION[causa]
    }

    console.log('❗ Error de conexión al WSS:', msg, 'Detalle del error:', err)
    toast.error(msg)

    // Todo error de sesión conocido (sala inexistente, identidad fuera de la lista, nombre en uso, auth
    // inválida) es un rechazo del server: no reconecta y el estudiante vuelve al login con el mensaje.
    const tipo = err.data?.type as TipoErrorSesion | undefined
    if (tipo && Object.values(TipoErrorSesion).includes(tipo)) {
      get()._limpiarSocket(`Rechazado: ${msg}`)
      set({ status: StatusDeConexion.Rechazado, error: msg })
    } else {
      console.log('❗ Error de conexión al WSS fatal:', msg)
      set({ status: StatusDeConexion.Error, error: msg })
    }
  },
}))
