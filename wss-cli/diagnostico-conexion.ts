/** Por qué falló un intento de conexión al WSS, según lo que se alcanza desde este navegador. */
export enum CausaFalloConexion {
  /** El navegador no tiene red. */
  SinInternet = 'sin_internet',
  /** Hay red (la web propia responde) pero el WSS no. */
  ServidorCaido = 'servidor_caido',
  /** El WSS responde ahora: la conexión se cortó y no se pudo retomar. */
  ConexionCortada = 'conexion_cortada',
}

export const MENSAJE_FALLO_CONEXION: Record<CausaFalloConexion, string> = {
  [CausaFalloConexion.SinInternet]: 'Sin conexión a internet. Revisá tu red y recargá la página.',
  [CausaFalloConexion.ServidorCaido]:
    'El servidor de salas no está disponible en este momento. Probá de nuevo en unos minutos.',
  [CausaFalloConexion.ConexionCortada]: 'Se cortó la conexión con el servidor. Recargá la página para reconectar.',
}

/** Errores de `connect_error` de socket.io que indican que el transporte no llegó al server. */
export const esFalloDeTransporte = (msg: string) =>
  ['xhr poll error', 'websocket error', 'timeout', 'transport error'].includes(msg)

/** `true` si la request llega al servidor (sin importar qué responda) antes del timeout. */
const alcanza = async (url: string, timeoutMs: number) => {
  try {
    // `no-cors`: solo interesa si la request llega, no leer la respuesta.
    await fetch(url, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) })
    return true
  } catch {
    return false
  }
}

/** Sondea el navegador y el WSS para clasificar un fallo de transporte. */
export async function diagnosticarFalloDeConexion(urlWss: string): Promise<CausaFalloConexion> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return CausaFalloConexion.SinInternet

  if (await alcanza(`${urlWss}/socket.io/?EIO=4&transport=polling`, 5000)) return CausaFalloConexion.ConexionCortada

  // El WSS no responde: si la web propia tampoco, el problema es la red de este navegador.
  const hayRed = await alcanza(window.location.origin, 5000)
  return hayRed ? CausaFalloConexion.ServidorCaido : CausaFalloConexion.SinInternet
}
