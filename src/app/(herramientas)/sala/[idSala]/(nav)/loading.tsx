import LoadingSala from '@/components/salas/loading-sala'

/** Overlay, en el mismo lugar que el que muestran las tabs mientras se conectan: pasar de uno al otro no salta. */
export default function LoadingTabSalaEstudiante() {
  return <LoadingSala overlay />
}
