'use client'

import Image from 'next/image'
import Link, { useLinkStatus } from 'next/link'
import { Icon } from '@iconify/react/dist/iconify.js'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'

/** Botones flotantes (abajo a la derecha) para alternar entre las vistas de la sala, cada una con su
 * propia ruta (`{basePath}/[idSala]/encuestas`, `{basePath}/[idSala]/go`). Se reutiliza para la sala
 * del profe (`/salas`, por defecto) y la del estudiante (`/sala`); en las dos se muestra solo en
 * desktop, en mobile esa navegación vive en las tabs. */
export default function SalaFloatingNav({
  idSala,
  basePath = '/salas',
  className,
}: {
  idSala: string
  basePath?: string
  className?: string
}) {
  const pathname = usePathname()
  const enGo = pathname?.endsWith('/go')

  return (
    <div className={cn('fixed bottom-4 right-4 z-40 flex flex-col gap-3', className)}>
      <BotonFlotante
        href={`${basePath}/${idSala}/encuestas`}
        activo={!enGo}
        src="/img/EncuestaIcon.png"
        alt="Encuestas"
      />
      <BotonFlotante href={`${basePath}/${idSala}/go`} activo={!!enGo} src="/img/Go.png" alt="Go" />
    </div>
  )
}

function BotonFlotante({ href, activo, src, alt }: { href: string; activo: boolean; src: string; alt: string }) {
  return (
    <Link
      href={href}
      aria-label={alt}
      aria-current={activo}
      className={cn(
        'relative w-20 h-20 p-1 rounded-full shadow-lg overflow-hidden bg-white transition-transform hover:scale-105 active:scale-95',
        activo ? 'ring-4 ring-ld-violeta' : 'ring-2 ring-white'
      )}
    >
      <Image src={src} alt={alt} width={56} height={56} className="w-full h-full object-contain" />
      <IndicadorCarga />
    </Link>
  )
}

/** Spinner sobre el botón mientras carga la vista a la que navega: la sala queda en pantalla hasta que llega. */
function IndicadorCarga() {
  const { pending } = useLinkStatus()
  if (!pending) return null
  return (
    <span className="absolute inset-0 flex items-center justify-center bg-white/70">
      <Icon className="w-12 h-12 text-ld-violeta" icon="line-md:loading-alt-loop" aria-label="Cargando" />
    </span>
  )
}
