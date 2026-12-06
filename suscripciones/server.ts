// Servicio de suscripciones (proceso aparte del wss). Diseño: ver `README.md`.
// Solo lo alcanza el wss, con un token firmado con `WSS_SUSCRIPCIONES_SECRET`.
import { sql } from 'drizzle-orm'
import jwt from 'jsonwebtoken'
import { db } from './db'
import { suscripciones } from './db/schema'

const secret = process.env.WSS_SUSCRIPCIONES_SECRET
const admins = process.env.POLLS_ADMINS?.split(',').map((e) => e.trim())
if (!secret || !admins || !process.env.DATABASE_URL) {
  console.error('Error: faltan WSS_SUSCRIPCIONES_SECRET, POLLS_ADMINS o DATABASE_URL.')
  process.exit(1)
}

const PORT = Number(process.env.PORT) || 3030

const json = (status: number, body: unknown) => Response.json(body, { status })

/** Email del token que firma el wss (`wss/suscripciones/cliente.ts`); `null` si falta o no verifica. */
function emailDelToken(req: Request): string | null {
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '')
  if (!token) return null
  try {
    const payload = jwt.verify(token, secret!, { audience: 'suscripciones', algorithms: ['HS256'] }) as {
      email?: string
    }
    return payload.email ?? null
  } catch {
    return null
  }
}

Bun.serve({
  port: PORT,
  async fetch(req) {
    const { pathname } = new URL(req.url)

    const email = emailDelToken(req)
    if (!email) return json(401, { error: 'Token inválido' })
    if (!admins!.includes(email)) return json(403, { error: 'Solo admins' })

    if (req.method === 'POST' && pathname === '/toggle') {
      const [fila] = await db
        .insert(suscripciones)
        .values({ email, origen: 'admin', estado: 'activa' })
        .onConflictDoUpdate({
          target: suscripciones.email,
          set: {
            estado: sql`case when ${suscripciones.estado} = 'activa' then 'cancelada'::estado_suscripcion else 'activa'::estado_suscripcion end`,
            actualizadaEn: sql`now()`,
          },
        })
        .returning({ estado: suscripciones.estado })
      return json(200, { estado: fila.estado })
    }

    return json(404, { error: 'No existe' })
  },
})

console.log(`🚀 Servicio de suscripciones en el puerto ${PORT}`)
