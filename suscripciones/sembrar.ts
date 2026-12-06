// Filas de prueba para desarrollo (`bun run suscripciones:sembrar`): una cuenta del IdP falso con suscripción
// activa y otra cancelada. Idempotente: reescribe el estado de cada una.
import { db } from './db'
import { suscripciones } from './db/schema'

if (process.env.NODE_ENV === 'production') throw new Error('Siembra solo para desarrollo')

const filas = [
  { email: 'ana@fake.com', estado: 'activa' },
  { email: 'beto@fake.com', estado: 'cancelada' },
] as const

for (const { email, estado } of filas) {
  await db
    .insert(suscripciones)
    .values({ email, origen: 'dev', estado })
    .onConflictDoUpdate({ target: suscripciones.email, set: { estado, actualizadaEn: new Date() } })
}

console.log(`✅ Sembradas: ${filas.map((f) => `${f.email} (${f.estado})`).join(', ')}`)
process.exit(0)
