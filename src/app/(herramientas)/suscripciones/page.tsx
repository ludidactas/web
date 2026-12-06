import { tokenWss } from '@/server/token_wss'
import { ConexionProfeProvider } from '@/wss-cli/providers/wss-profe-context'
import BotonSuscripcion from './boton-suscripcion'

export default async function SuscripcionesPage() {
  const token = await tokenWss()
  return (
    <ConexionProfeProvider auth={{ token }}>
      <main className="min-h-screen flex items-center justify-center bg-ld-gradiente-fondo">
        <BotonSuscripcion />
      </main>
    </ConexionProfeProvider>
  )
}
