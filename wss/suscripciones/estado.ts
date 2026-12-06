import { eq } from 'drizzle-orm'
import { db } from '../../suscripciones/db'
import { suscripciones } from '../../suscripciones/db/schema'

export type EstadoSuscripcion = (typeof suscripciones.$inferSelect)['estado']

/** Estado de la fila de suscripción del profe; `null` si no tiene. Lanza si Postgres no responde. */
export async function getEstadoSuscripcion(email: string): Promise<EstadoSuscripcion | null> {
  const [fila] = await db.select({ estado: suscripciones.estado }).from(suscripciones).where(eq(suscripciones.email, email))
  return fila?.estado ?? null
}
