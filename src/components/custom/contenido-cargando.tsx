import { cn } from '@/lib/utils'
import { Icon, addIcon } from '@iconify/react/dist/iconify.js'
import { ReactNode } from 'react'

const ICONO_CARGANDO = 'eos-icons:three-dots-loading'

// Va en el bundle: bajado de la API de iconify al mostrarse, llega después de que terminan las cargas cortas y el botón queda vacío.
// Los `begin` negativos arrancan la animación ya en curso: en el primer cuadro hay puntos visibles, no tres de radio 0.
const puntito = (cx: number, begin: string) =>
  `<circle cx="${cx}" cy="12" r="0" fill="currentColor"><animate attributeName="r" begin="${begin}" calcMode="spline" dur="1.5s" keySplines="0.2 0.2 0.4 0.8;0.2 0.2 0.4 0.8;0.2 0.2 0.4 0.8" repeatCount="indefinite" values="0;2;0;0"/></circle>`
addIcon(ICONO_CARGANDO, { body: puntito(18, '0s') + puntito(12, '-.33s') + puntito(6, '-.67s'), width: 24, height: 24 })

/** Contenido de un botón que, mientras `cargando`, muestra tres puntitos animados sin cambiar el tamaño del botón. */
export function ContenidoCargando({
  cargando,
  iconClassName,
  children,
}: {
  cargando: boolean
  iconClassName?: string
  children: ReactNode
}) {
  return (
    // Span inline (no flex) para que hereden el subrayado y demás decoraciones del botón.
    <span className="relative">
      <span className={cn(cargando && 'invisible')}>{children}</span>
      {cargando && (
        <Icon
          className={cn('absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-6', iconClassName)}
          icon={ICONO_CARGANDO}
          aria-label="Cargando"
        />
      )}
    </span>
  )
}
