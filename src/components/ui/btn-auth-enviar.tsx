'use client'

import { ComponentProps } from 'react'
import { useFormStatus } from 'react-dom'
import { cn } from '@/lib/utils'
import { ContenidoCargando } from '@/components/custom/contenido-cargando'
import { BtnAuth } from './btn-auth'

/** `BtnAuth` de submit que muestra la carga mientras su form espera la server action (y el redirect que dispara). */
export function BtnAuthEnviar({ className, children, ...props }: Omit<ComponentProps<typeof BtnAuth>, 'type'>) {
  const { pending } = useFormStatus()
  return (
    <BtnAuth
      type="submit"
      disabled={pending}
      aria-busy={pending}
      className={cn(
        'transition hover:border-solid hover:rotate-0 hover:scale-105 hover:bg-teal-600 hover:text-white',
        pending && 'cursor-wait',
        className
      )}
      {...props}
    >
      <ContenidoCargando cargando={pending} iconClassName="w-16 h-16">
        {children}
      </ContenidoCargando>
    </BtnAuth>
  )
}
