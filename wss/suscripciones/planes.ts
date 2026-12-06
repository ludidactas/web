import { eq } from 'drizzle-orm'
import { db } from '../../suscripciones/db'
import { suscripciones } from '../../suscripciones/db/schema'
import { LimiteSalasAlcanzado } from '../validators/errors'
import * as salaDb from '../salas/db'
import { registradoComoAdmin } from '../middleware/auth'

/**
 * Plan de un profe. `getPlanDeProfe` es la ÚNICA pieza que conoce los límites de cada plan: el resto
 * (contar salas, bloquear la creación, mostrar el plan en la cuenta) consume su resultado.
 */
export type Plan = {
  id: 'gratis' | 'pro'
  /** Máximo de salas que puede tener el profe. */
  maxSalas: number
}

const PLAN_GRATIS: Plan = { id: 'gratis', maxSalas: 2 }
const PLAN_PRO: Plan = { id: 'pro', maxSalas: 10 }

/**
 * Plan del profe: `pro` para quien figura en `POLLS_ADMINS` (con o sin suscripción) y para quien tiene una
 * suscripción `activa` no vencida; `gratis` en cualquier otro caso. Se lee de Postgres en cada llamada (una búsqueda por clave primaria,
 * solo al crear una sala o pedir el plan, no al conectar estudiantes): un cambio de suscripción rige al
 * instante, sin invalidar nada. Si Postgres no responde, el profe queda en `gratis` y el error se loguea:
 * la caída de la base no impide operar el resto del wss.
 */
export async function getPlanDeProfe(email: string): Promise<Plan> {
  if (registradoComoAdmin(email)) return PLAN_PRO
  if (!process.env.DATABASE_URL) return PLAN_GRATIS
  try {
    const [fila] = await db
      .select({ estado: suscripciones.estado, venceEn: suscripciones.venceEn })
      .from(suscripciones)
      .where(eq(suscripciones.email, email))
    const vigente = fila?.estado === 'activa' && (!fila.venceEn || fila.venceEn > new Date())
    return vigente ? PLAN_PRO : PLAN_GRATIS
  } catch (err) {
    console.error(`❌ No se pudo leer la suscripción de ${email}; se usa el plan gratis:`, err)
    return PLAN_GRATIS
  }
}

/** Lanza `LimiteSalasAlcanzado` si el profe ya llegó al máximo de salas de su plan. */
export async function assertPuedeCrearSala(email: string): Promise<void> {
  const plan = await getPlanDeProfe(email)
  const actuales = (await salaDb.getIdsSalasDeProfe(email)).length
  if (actuales >= plan.maxSalas) throw new LimiteSalasAlcanzado(plan.maxSalas)
}
