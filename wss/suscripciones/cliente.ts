import jwt from 'jsonwebtoken'
import type { EstadoSuscripcion } from './estado'

/** Cliente del servicio de suscripciones (`suscripciones/server.ts`), alcanzable solo desde el wss. */
const secret = process.env.WSS_SUSCRIPCIONES_SECRET
const url = process.env.SUSCRIPCIONES_URL

/** Token efímero que identifica al profe ante el servicio; se firma con el secreto propio de wss↔suscripciones. */
const tokenPara = (email: string) =>
  jwt.sign({ email }, secret!, { algorithm: 'HS256', audience: 'suscripciones', expiresIn: '1m' })

/** Alterna la suscripción del profe (solo admins) y devuelve el estado nuevo. */
export async function alternarSuscripcion(email: string): Promise<EstadoSuscripcion | null> {
  if (!secret || !url) throw new Error('Falta WSS_SUSCRIPCIONES_SECRET o SUSCRIPCIONES_URL.')
  let res: Response
  try {
    res = await fetch(`${url}/toggle`, { method: 'POST', headers: { Authorization: `Bearer ${tokenPara(email)}` } })
  } catch {
    throw new Error('No se pudo conectar con el servicio de suscripciones')
  }
  const body = await res.json()
  if (!res.ok) throw new Error(body.error ?? 'Error del servicio de suscripciones')
  return body.estado
}
