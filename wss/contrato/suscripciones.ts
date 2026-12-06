import { comandoAck, devuelve, sinPayload } from './definir'
import type { Plan } from '../suscripciones/planes'
import type { EstadoSuscripcion } from '../suscripciones/estado'

/** Comandos de suscripción del profe: valen desde que conecta, sin sala abierta. */
export const comandosSuscripcionesProfe = {
  /** Plan del profe (el panel de cuenta muestra la suscripción y el límite de salas). */
  'suscripcion:plan': comandoAck(sinPayload, devuelve<Plan>()),
  /** Estado de su fila de suscripción (`null` si no tiene) y si puede alternarlo (solo admins). */
  'suscripcion:estado': comandoAck(sinPayload, devuelve<{ estado: EstadoSuscripcion | null; puedeAlternar: boolean }>()),
  /** Solo admins: alterna su suscripción entre `activa` y `cancelada`. Devuelve el estado nuevo. */
  'suscripcion:alternar': comandoAck(sinPayload, devuelve<EstadoSuscripcion | null>()),
}
