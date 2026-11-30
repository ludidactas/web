'use client'

import { ContenidoCargando } from '@/components/custom/contenido-cargando'
import { Boton } from '@/components/custom/ld-boton-svg'
import { ldVioletaOscuro } from '@/lib/colores-ld'
import { cn } from '@/lib/utils'
import IlustracionSalas from '@/svg/dist/salas/IlustracionSalas.svg'
import TableroIlustracion from '@/svg/dist/ilustraciones/tablero.svg'
import Image from 'next/image'
import Link from 'next/link'
import { useState } from 'react'

/**
 * Tarjeta-link hacia otra parte de Go. En desktop muestra ilustración y título centrados, y al hacer hover
 * (o foco con teclado) se abre a la derecha el texto con el botón; en mobile se ve todo apilado.
 */
function TarjetaGo({
  ilustracion,
  titulo,
  texto,
  href,
  etiqueta,
}: {
  ilustracion: React.ReactNode
  titulo: string
  texto: string
  href: string
  etiqueta: string
}) {
  const [cargando, setCargando] = useState(false)
  return (
    <Link
      href={href}
      onClick={(e) => {
        if (!(e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0)) setCargando(true)
      }}
      className="group relative flex flex-col items-center gap-4 overflow-hidden rounded-xl bg-ld-violeta/5 p-5"
    >
      <div className="flex w-full flex-col items-center gap-3 transition-transform duration-500 ease-out md:group-hover:-translate-x-1/4 md:group-hover:scale-90 md:group-focus-visible:-translate-x-1/4 md:group-focus-visible:scale-90">
        <div className="w-36 md:w-40">{ilustracion}</div>
        <h3 className="text-2xl font-bold text-ld-violeta-oscuro text-center">{titulo}</h3>
      </div>
      <div className="flex flex-col items-center justify-center gap-3 transition duration-500 ease-out md:absolute md:inset-y-0 md:right-0 md:w-1/2 md:pl-2 md:pr-5 md:translate-x-6 md:opacity-0 md:group-hover:translate-x-0 md:group-hover:opacity-100 md:group-focus-visible:translate-x-0 md:group-focus-visible:opacity-100">
        <p className="text-slate-600 text-sm text-center md:text-left">{texto}</p>
        <Boton
          color={ldVioletaOscuro}
          classNames={{
            root: 'flex items-center p-2 justify-center w-40 h-16 group-hover:scale-105 transition-transform',
          }}
        >
          <span className="text-md font-bold text-white">
            <ContenidoCargando cargando={cargando}>{etiqueta}</ContenidoCargando>
          </span>
        </Boton>
      </div>
    </Link>
  )
}

const TARJETAS = {
  dojo: {
    ilustracion: <Image width={1403} height={1335} src="/img/dojo.png" alt="Dojo de Go" />,
    titulo: 'Dojo de Go',
    texto: 'Si aún estás aprendiendo a jugar, te invitamos a que visites nuestro Dojo de Go y practiques con nosotros.',
    href: '/go/dojo',
    etiqueta: 'Ir al Dojo',
  },
  tablero: {
    ilustracion: <TableroIlustracion className="w-full h-auto" />,
    titulo: 'Tablero de Go',
    texto:
      'Comparte un tablero para jugar con alguien más en el mismo dispositivo. Al terminar, podrás guardar el resultado.',
    href: '/go/tablero',
    etiqueta: 'Ir al tablero',
  },
  salas: {
    ilustracion: <IlustracionSalas className="w-full h-auto" />,
    titulo: 'Salas online',
    texto:
      'Si querés jugar online, podés crear una sala y compartir el link. Todas las personas con el link pueden entrar a jugar y observar las partidas en curso.',
    href: '/salas',
    etiqueta: 'Ir a salas',
  },
}

/** Sección "Otras formas de jugar": tarjetas hacia otras partes de Go, en el orden de `opciones`. */
export function OtrasFormasDeJugar({
  opciones,
  className,
}: {
  opciones: (keyof typeof TARJETAS)[]
  className?: string
}) {
  return (
    <section className={cn('flex flex-col gap-8 items-center w-full', className)}>
      <h2 className="text-2xl sm:text-3xl font-bold text-violet-700 text-center">Otras formas de jugar</h2>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 w-full">
        {opciones.map((o) => (
          <TarjetaGo key={o} {...TARJETAS[o]} />
        ))}
      </div>
    </section>
  )
}
