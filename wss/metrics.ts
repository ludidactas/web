import * as client from '@prometheus-io/client'
import { migraciones } from './migraciones'
import { contarPendientes } from './migraciones/backup'
import redis from './redis'

client.collectDefaultMetrics()

/** Sockets conectados en este momento (incluye todos los roles: profe, estudiante, dojo). */
export const conexionesActivas = new client.Gauge({
  name: 'wss_conexiones_activas',
  help: 'Sockets conectados actualmente',
})

/** Cuenta cada evento que entra por un socket, incluidos los que no tienen contrato registrado. */
export const eventosRecibidos = new client.Counter({
  name: 'wss_eventos_total',
  help: 'Eventos de socket recibidos, por nombre',
  labelNames: ['evento'],
})

/** Duración de un comando con ack, desde que entra hasta que se llama al callback. */
export const ackDuracion = new client.Histogram({
  name: 'wss_ack_duracion_segundos',
  help: 'Duración de comandos con ack',
  labelNames: ['evento'],
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
})

/** Entradas que una migración desvió a `migraciones:pendientes:<id>` y siguen sin revisar (vencen a los 7 días). */
export const migracionesPendientes = new client.Gauge({
  name: 'wss_migraciones_pendientes',
  help: 'Entradas en migraciones:pendientes sin revisar, por migración',
  labelNames: ['migracion'],
  async collect() {
    try {
      const porMigracion = await contarPendientes(
        redis,
        migraciones.map((m) => m.id)
      )
      this.reset()
      for (const [migracion, n] of Object.entries(porMigracion)) this.set({ migracion }, n)
    } catch {
      // Si redis falla, `/metrics` sigue respondiendo el resto; el error de redis ya se avisa por Telegram.
    }
  },
})

export const registro = client.register
