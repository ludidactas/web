// Tablas de Drizzle. `bun run db:generate` genera las migraciones SQL en ./drizzle.
// Diseño de la suscripción: ver `suscripciones/README.md`.
import { index, integer, jsonb, pgEnum, pgTable, text, timestamp, unique } from 'drizzle-orm/pg-core'

/** Estados normalizados: cada proveedor traduce los suyos a estos en su adaptador. */
export const estadoSuscripcion = pgEnum('estado_suscripcion', ['activa', 'pendiente', 'vencida', 'cancelada'])

/** Una fila por profe. `email` es el `external_reference` del checkout: el email de Google, en minúsculas. */
export const suscripciones = pgTable('suscripciones', {
  email: text('email').primaryKey(),
  // Cómo llegó a existir la suscripción: un proveedor de pagos (`mercadopago`, `pagos360`) u otro origen
  // (`admin`, `programa_ministerio`). Texto libre: sumar un origen no requiere una migración.
  origen: text('origen').notNull(),
  // Id de la suscripción en el proveedor; solo existe si el origen es un proveedor de pagos.
  proveedorRef: text('proveedor_ref'),
  // Evento que originó la suscripción (el primero); `null` si no vino de un webhook.
  eventoOriginadorId: integer('evento_originador_id').references(() => webhookEvents.id),
  // Texto libre, igual que `origen`: sumar un tipo de suscripción no requiere una migración.
  tipo: text('tipo').notNull().default('estandar'),
  estado: estadoSuscripcion('estado').notNull(),
  venceEn: timestamp('vence_en', { withTimezone: true }),
  actualizadaEn: timestamp('actualizada_en', { withTimezone: true }).notNull().defaultNow(),
})

/**
 * Cada notificación del proveedor, persistida antes de responder 200. El `unique (proveedor, evento_id)`
 * hace idempotente cualquier reintento; un evento que falla al procesarse queda con `error` y se puede
 * reprocesar.
 */
export const webhookEvents = pgTable(
  'webhook_events',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    proveedor: text('proveedor').notNull(),
    eventoId: text('evento_id').notNull(),
    // `external_reference` del evento (une con `suscripciones.email`).
    // Nullable: el adaptador puede no encontrarlo en el payload.
    email: text('email'),
    payload: jsonb('payload').notNull(),
    recibidoEn: timestamp('recibido_en', { withTimezone: true }).notNull().defaultNow(),
    procesadoEn: timestamp('procesado_en', { withTimezone: true }),
    error: text('error'),
  },
  (t) => [
    unique('webhook_events_proveedor_evento_id_unique').on(t.proveedor, t.eventoId),
    index('webhook_events_email_idx').on(t.email),
  ]
)
