import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  dialect: 'postgresql',
  schema: './suscripciones/db/schema.ts',
  out: './suscripciones/drizzle',
  dbCredentials: { url: process.env.DATABASE_URL! },
})
