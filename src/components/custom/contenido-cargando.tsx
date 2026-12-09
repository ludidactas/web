import { cn } from '@/lib/utils'
import { Icon } from '@iconify/react/dist/iconify.js'
import { ReactNode } from 'react'

/** Contenido de un botón que, mientras `cargando`, muestra tres puntitos animados sin cambiar el tamaño del botón. */
export function ContenidoCargando({ cargando, children }: { cargando: boolean; children: ReactNode }) {
  return (
    // Span inline (no flex) para que hereden el subrayado y demás decoraciones del botón.
    <span className="relative">
      <span className={cn(cargando && 'invisible')}>{children}</span>
      {cargando && (
        <Icon
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-6"
          icon="eos-icons:three-dots-loading"
          aria-label="Cargando"
        />
      )}
    </span>
  )
}
