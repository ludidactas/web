/** Corre las migraciones de redis pendientes. El CMD del Dockerfile lo ejecuta antes de levantar el server. */
import { avisarTelegram } from './alertas'
import { migraciones } from './migraciones'
import { contarPendientes } from './migraciones/backup'
import { correrMigraciones } from './migraciones/runner'
import redis, { redisBullMQ } from './redis'

try {
  // Cierra la conexión de bullmq antes de correr para no disparar la guarda de exclusividad (`CLIENT LIST`).
  await redisBullMQ.quit().catch(() => redisBullMQ.disconnect())
  const entorno = process.env.ENTORNO
  const corridas = await correrMigraciones(redis, migraciones, {
    exigirExclusividad: entorno !== 'staging' && entorno !== 'development',
  })
  console.log(
    `✅ Migraciones de redis: ${corridas.length} aplicada(s), ${migraciones.length - corridas.length} al día.`
  )

  // Lo desviado a pendientes no frena el deploy: se avisa para que alguien lo revise antes de que venza.
  const pendientes = await contarPendientes(
    redis,
    migraciones.map((m) => m.id)
  )
  const conPendientes = Object.entries(pendientes).filter(([, n]) => n > 0)
  if (conPendientes.length > 0) {
    const detalle = conPendientes.map(([id, n]) => `${id}: ${n}`).join(', ')
    console.warn(`⚠️ Migraciones con entradas en pendientes (${detalle}).`)
    await avisarTelegram(
      'migracion-pendientes',
      `Migraciones con entradas en pendientes (${detalle}). Revisarlas antes de que venzan.`
    )
  }
  redis.disconnect()
} catch (err) {
  console.error('❌ Falló una migración de redis:', err)
  // El container no arranca y Coolify mantiene el anterior: sin este aviso el fallo pasa inadvertido.
  await avisarTelegram(
    'migracion-fallo',
    `Falló una migración de redis, el deploy no arrancó: ${String(err instanceof Error ? err.message : err).slice(0, 300)}`
  )
  process.exit(1)
}
