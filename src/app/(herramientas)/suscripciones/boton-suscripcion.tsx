'use client'

import { useConsulta, useMutacion } from '@/components/hooks/use-consulta'
import { StatusDeConexion } from '@/wss-cli/conexion-wss'
import { useConexionProfe } from '@/wss-cli/providers/wss-profe-context'

/** Se monta con la conexión lista: el estado se pide al wss. */
function Boton() {
  const { pedirEstadoSuscripcion, alternarSuscripcion } = useConexionProfe()
  const estado = useConsulta(pedirEstadoSuscripcion)
  const alternar = useMutacion(alternarSuscripcion, (nuevo) =>
    estado.setData((anterior) => anterior && { ...anterior, estado: nuevo })
  )
  const error = estado.error ?? alternar.error

  return (
    <div className="flex flex-col items-center gap-3">
      <button
        className="px-6 py-3 rounded-lg bg-white shadow font-semibold disabled:opacity-50"
        disabled={estado.cargando || alternar.cargando || !estado.data?.puedeAlternar}
        onClick={() => alternar.mutar()}
      >
        {estado.data?.estado === 'activa' ? 'Desuscribir' : 'Suscribir'}
      </button>
      {estado.data && !estado.data.puedeAlternar && <p className="text-sm text-muted-foreground">Solo admins.</p>}
      {error && <p className="text-red-600">{error}</p>}
    </div>
  )
}

export default function BotonSuscripcion() {
  const { estado } = useConexionProfe()
  return estado === StatusDeConexion.Conectado ? <Boton /> : <p>Conectando...</p>
}
