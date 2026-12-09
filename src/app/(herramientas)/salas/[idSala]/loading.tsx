import LoadingSala from '@/components/salas/loading-sala'

/** Mismo overlay y mensaje que `salas/loading.tsx`: al entrar a la sala, pasar de uno al otro no salta. */
export default function LoadingTabSalaProfe() {
  return <LoadingSala overlay mensaje="Renderizando sala..." />
}
