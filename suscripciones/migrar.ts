// Aplica las migraciones de `./drizzle` y termina. Corre antes del server (ver `Dockerfile`): si falla, el
// proceso sale con error y el contenedor no arranca con un schema a medias.
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import { drizzle } from 'drizzle-orm/postgres-js'

const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
await migrate(drizzle(sql), { migrationsFolder: `${import.meta.dir}/drizzle` })
await sql.end()
console.log('✅ Migraciones de suscripciones aplicadas')
