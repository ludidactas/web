'use client'
import { LdSvg } from '@/components/custom/ld-svg'
import useConfirmarConDelay from '@/components/hooks/use-delay'
import { Input } from '@/components/ui/input'
import { oscilar } from '@/lib/animaciones'
import { cn } from '@/lib/utils'
import { EncuestaHidratadaEstudiante } from '@/wss/validators/polls'
import { formatDistanceToNow } from 'date-fns'
import { es } from 'date-fns/locale'
import { useEffect, useState } from 'react'
import LdMano from '@/components/custom/ld-mano'
import LoadingSala from '../loading-sala'
import { PreguntaMarkdown } from '../pregunta-markdown'
import Cabeza from '/svg/dist/ilustraciones/cabezas.svg'
import DibuEstudiante from '/svg/dist/ilustraciones/ups.svg'

import DebugPanel from '@/components/ui/debug-panel'
import { StatusDeConexion, statusesDeCarga } from '@/wss-cli/conexion-wss'
import { useConexionEstudiante } from '@/wss-cli/providers/wss-estudiante-context'
import { storeConfig } from '@/wss-cli/stores/config-store'
import { intersection } from 'remeda'
import { storeEncuestasEstudiante } from '@/wss-cli/stores/encuestas-store'
import { storeInvitado } from '@/wss-cli/stores/invitado-store'
import { Icon } from '@iconify/react/dist/iconify.js'
import { track } from '@/lib/analytics'
import { BannerSalaEstudiante } from '../banner-sala-estudiante'
import { TabsSalaEstudiante } from '../tabs-sala-estudiante'

/** Avisa al estudiante que su DNI está en la lista de invitados de la sala (se le tomó asistencia). */
export function AvisoInvitado() {
  const { esInvitado, info } = storeInvitado()

  if (!esInvitado) return null

  return (
    <p className="flex items-start sm:items-center max-w-max gap-1.5 text-xs sm:text-sm text-teal-600 bg-white rounded-full px-2 py-1 mt-2">
      <Icon className="w-8 h-8" icon={"ant-design:check-circle-twotone"} /> 
      Estás en la lista de invitados de esta sala{' '}
      {info?.nombre && <>con el nombre {info.nombre}</>}
    </p>
  )
}

export default function EncuestasEstudiante({ idSala }: { idSala: string }) {
  const { estado, error } = useConexionEstudiante()

  const { items: encuestas } = storeEncuestasEstudiante()

  const { config } = storeConfig()

  // Confirmamos con delay si no hay encuestas, para evitar mostrar el mensaje de "no hay encuestas" durante la carga inicial.
  const { valor: posibleVacio, confirmado: confirmadoVacio } = useConfirmarConDelay(
    () => estado === StatusDeConexion.Conectado && encuestas.length === 0,
    1000
  )
  const encuestasVisibles = encuestas.filter((e) => e.isPublished)
  const conectando = statusesDeCarga.includes(estado)

  if (conectando) return <LoadingSala overlay mensaje="Contactando con server de salas..." />

  return (
    <div>
      <div className="flex flex-col md:px-10 md:mx-10 gap-4">
        <BannerSalaEstudiante
          icono={
            <>
              <LdSvg
                className="w-[100px] md:w-[200px]"
                SvgComponent={Cabeza}
                ids={['cabeza'] as const}
                animation={oscilar(['cabeza'], 2, 1, 0.4)}
              />
              <LdMano className="hidden md:block w-[100px] lg:w-[120px] shrink-0" />
            </>
          }
          titulo="Encuestas"
          subtitulo="¡Participa respondiendo a las preguntas en vivo!"
          // aviso={<AvisoInvitado />}
        />
        {/* -mx-2 compensa el p-2 de la página: en mobile las tabs van de borde a borde. */}
        <TabsSalaEstudiante idSala={idSala} actual="encuestas" className="-mx-2" />
        <div className="flex flex-col px-4 items-center justify-center md:gap-10 bg-white rounded-3xl md:p-10">
 <AvisoInvitado/>

          {encuestasVisibles.length > 0 && (
            <div className="w-full flex flex-col py-10 gap-2 items-center">
              {encuestasVisibles.map((e) => (
                <DisplayEncuesta key={e.id} encuesta={e} />
              ))}
            </div>
          )}

          {posibleVacio && !confirmadoVacio && (
            <div role="status" className="flex flex-col items-center gap-2 my-10 text-muted-foreground">
              <Icon className="h-16 w-16" icon="line-md:loading-alt-loop" />
              <p className="text-xl">Cargando...</p>
            </div>
          )}

          {confirmadoVacio && posibleVacio && (
            <div className="flex flex-col  items-center mb-10 justify-center">
              <LdSvg
                className="w-[300px] md:w-[500px] grayscale"
                SvgComponent={DibuEstudiante}
                ids={['signo1', 'signo2'] as const}
                animation={oscilar(['signo1', 'signo2'], 2, 1, 0.4)}
              />

              <p className="text-gray-500 text-xl font-bold md:w-[400px] text-center ">
                {error ? error : 'Parece que no hay encuestas activas.'}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function DisplayEncuesta({ encuesta }: { encuesta: EncuestaHidratadaEstudiante }) {
  const { votar } = useConexionEstudiante()

  const emitidos = encuesta.votosEmitidos ?? []

  const [seleccion, setSeleccion] = useState<EncuestaHidratadaEstudiante['opciones'][number]['id'][]>(emitidos)

  useEffect(() => {
    // Si la encuesta cambia actualizamos las opciones seleccionadas a las que diga el server.
    setSeleccion(encuesta.votosEmitidos ?? [])
  }, [encuesta])

  const [aportando, setAportando] = useState(false)
  const [aporte, setAporte] = useState('')

  /** Permite votar el server? */
  const yaVotado = !encuesta.puedoVotar

  /** Puede enviar si le está permitido y tiene algo seleccionado que enviar */
  const cambioSeleccion = intersection(seleccion, emitidos).length !== seleccion.length
  const hayAporte = aporte.trim().length > 0
  const puedeEnviar = encuesta.isOpen && encuesta.puedoVotar && (cambioSeleccion || hayAporte)

  function enviarVoto() {
    if (!puedeEnviar) {
      console.warn('Tratando de votar en encuestra donde no puede enviar!')
      return
    }

    const nuevas = seleccion.filter((optionId) => !encuesta.votosEmitidos?.includes(optionId))
    track({
      event: 'encuesta_respuesta_enviada',
      tipo: aportando && nuevas.length > 0 ? 'ambos' : aportando ? 'aporte' : 'opcion',
      opciones: nuevas.length,
    })

    // Si hay un aporte textual...
    if (aportando) {
      votar({ pollId: encuesta.id, tipo: 'aporte', aporte })
      setAporte('')
      setAportando(false)
    }

    // Si hay una opción u opciones...
    if (seleccion.length > 0) {
      seleccion?.forEach((optionId) => {
        if (!encuesta.votosEmitidos?.includes(optionId)) votar({ pollId: encuesta.id, tipo: 'opcion', optionId })
      })
    }
  }

  return (
    <div
      className={cn(
        'flex flex-col w-full md:w-2/3 gap-4 md:p-8 border-indigo-500/70 border-2 p-4 md:border-4 rounded-xl relative',
        yaVotado && 'border-slate-300'
      )}
    >
      {/* <DebugPanel
        classNames={{ button: 'absolute bottom-4' }}
        data={{
          seleccion,
          encuesta,
          cambioSeleccion,
          hayAporte,
          puedeEnviar,
        }}
      /> */}

      {/* Header - Titulo y status */}
      <HeaderEncuestaEstudiante encuesta={encuesta} />

      {/* Descripción */}
      {encuesta.descripcion && (
        <div className="mx-4 break-words text-left text-xs md:text-base text-slate-600">
          <PreguntaMarkdown texto={encuesta.descripcion} />
        </div>
      )}

      {/* Opciones */}
      <ol className=" break-all text-xs mx-4 md:text-lg flex flex-col gap-2">
        {encuesta.opciones.map((opcion) => {
          const seleccionada = seleccion && seleccion?.includes(opcion.id)

          // Si viene del server quiere decir que ya está emitido el voto para esa opción.
          const establecida = seleccionada && emitidos.includes(opcion.id)

          // Computamos el max efectivo:
          // - si tiene max, es ese,
          // - si no tiene max pero no admite aportes, es el numero de opciones,
          // - si no tiene max y admite aportes, es infinito.
          const maxEfectivo = encuesta.maxMultiplesVotos
            ? encuesta.maxMultiplesVotos
            : !encuesta.admiteAportes
              ? encuesta.opciones.length
              : Infinity

          return (
            <li
              key={opcion.id}
              className={cn('cursor-pointer rounded-md  p-2', {
                'hover:bg-cyan-500/30': !yaVotado && encuesta.isOpen,
                'bg-slate-200 border-white': seleccionada,
                'text-slate-400 hover:border-transparent': yaVotado,
                'border border-slate-700': establecida,
              })}
              onClick={() => {
                // Si estaba aportando, desactivamos.
                setAportando(false)

                // Si la opción está seleccionada y dentro de las ya emitidas, al hacer click no se deselecciona.
                if (establecida) return

                // Si la opción no estaba seleccionada, y ya tengo el maximo de opciones seleccionadas, no se puede seleccionar más.
                // si el max es 1, se reemplaza automáticamente la opción seleccionada.
                if (!seleccionada && seleccion.length >= maxEfectivo) {
                  if (maxEfectivo === 1 && encuesta.isOpen && !yaVotado) setSeleccion([opcion.id])
                  return
                }

                // Si la encuesta no está abierta o ya voté, no se puede seleccionar nada.
                if (!encuesta.isOpen || yaVotado) return

                // Si no admite multiples votos, al seleccionar una opción se deseleccionan las demás.
                if (!encuesta.admiteMultiplesVotos) {
                  setSeleccion([opcion.id])
                }
                // Si ya estaba seleccionada, al hacer click se deselecciona.
                else if (seleccionada) {
                  setSeleccion(seleccion.filter((id) => id !== opcion.id))
                }
                // Si admite multiples, se añade a las seleccionadas.
                else {
                  setSeleccion([...(seleccion ?? []), opcion.id])
                }
              }}
            >
              <span className="flex items-center gap-2">
                {/* Checkbox */}
                {encuesta.admiteMultiplesVotos && !seleccionada && <Icon icon="lucide:square" className="shrink-0" />}
                {encuesta.admiteMultiplesVotos && seleccionada && (
                  <Icon icon="lucide:square-check-big" className="shrink-0" />
                )}
                {/* Radio */}
                {!encuesta.admiteMultiplesVotos && !seleccionada && <Icon icon="lucide:circle" className="shrink-0" />}
                {!encuesta.admiteMultiplesVotos && seleccionada && (
                  <Icon icon="lucide:circle-check-big" className="shrink-0" />
                )}

                {/* Texto */}
                <span className="break-normal">{opcion.texto}</span>

                {/* Apéndice de votos */}
                {encuesta.isRevealed && (
                  <span className="break-normal shrink-0 self-end">
                    - {opcion.votos} {opcion.votos === 1 ? 'voto' : 'votos'}
                  </span>
                )}
              </span>
            </li>
          )
        })}

        {/* Input de aportes en caso que la encuesta lo admita */}
        {encuesta.admiteAportes && (
          <Input
            className={cn('mt-2 text-xs bg-slate-100', { 'bg-cyan-500/30': aportando })}
            placeholder="Otra respuesta..."
            value={aporte}
            onClick={() => {
              setAportando(true)
              if (!encuesta.admiteMultiplesVotos) setSeleccion([]) // Si no admite múltiples, al hacer click en aportar se deseleccionan las opciones
            }}
            onChange={(e) => {
              setAporte(e.target.value)
            }}
            onKeyUp={(e) => {
              if (e.key === 'Enter') {
                enviarVoto()
              }
            }}
            disabled={!encuesta.admiteAportes || yaVotado || !encuesta.isOpen || !encuesta.puedoAportar}
          />
        )}
      </ol>

      <span className="text-xs text-center text-slate-400">{encuesta.admiteAportes && 'Podés añadir respuestas'}</span>
      <span className="text-xs text-center text-slate-400">
        {/* Si no admite múltiples puede seleccionar una */}
        {!encuesta.admiteMultiplesVotos && 'Podés eleccionar una sola opción.'}

        {/* Si admite múltiples y tiene max, es ese */}
        {encuesta.admiteMultiplesVotos &&
          encuesta.maxMultiplesVotos &&
          `Podés seleccionar hasta ${encuesta.maxMultiplesVotos} opciones.`}

        {/* Si admite múltiples, no tiene max, y no admite aportes: puede seleccionar todas las opciones fijas */}
        {encuesta.admiteMultiplesVotos &&
          !encuesta.maxMultiplesVotos &&
          !encuesta.admiteAportes &&
          `Podés seleccionar hasta ${encuesta.opciones.length} opciones.`}

        {/* Si admite múltiples, no tiene max, y admite aportes: puede seleccionar varias (sin límite fijo) */}
        {encuesta.admiteMultiplesVotos &&
          !encuesta.maxMultiplesVotos &&
          encuesta.admiteAportes &&
          'Podés seleccionar varias opciones.'}
      </span>

      {/* Acciones */}
      <div className="flex items-center justify-center gap-4 my-2">
        {/* Mensaje de Ya votaste */}
        {yaVotado && <p className="text-md text-rose-800">Ya votaste</p>}

        {!encuesta.isOpen && <p className="text-md text-rose-800">Encuesta cerrada</p>}

        {/* Botón de Enviar */}
        {!yaVotado && encuesta.isOpen && (
          <button
            className={cn(
              'flex items-center gap-2 bg-indigo-500 text-white px-4 py-2 rounded',
              !puedeEnviar && 'grayscale cursor-not-allowed'
            )}
            disabled={!puedeEnviar}
            onClick={enviarVoto}
          >
            <Icon icon="lucide:send" width={16} height={16} />
            Enviar
          </button>
        )}
      </div>
    </div>
  )
}

function HeaderEncuestaEstudiante({ encuesta }: { encuesta: EncuestaHidratadaEstudiante }) {
  return (
    <div className="flex gap-4 md:gap-6 items-start justify-between rounded-xl">
      {/* Icono */}
      <div className={cn('flex items-center text-indigo-500  gap-2 md:gap-4', !encuesta.puedoVotar && 'grayscale')}>
        <Icon icon="lucide:message-circle-question" className="w-10 h-10 md:w-16 md:h-16 self-start shrink-0" />
        <h3 className="w-[90%] break-words text-left text-xs md:text-xl font-bold text-cyan-500">
          {encuesta.pregunta}
        </h3>
      </div>

      {/* Status */}
      <div className="flex flex-col items-end">
        <span
          className={`text-xs md:text-sm ${encuesta.isOpen ? 'text-emerald-700 animate-pulse duration-1000' : 'text-red-900'
            }`}
        >
          {encuesta.isOpen ? 'Abierta' : 'Cerrada'}
        </span>
        <span className="text-[0.07em] text-right md:text-xs text-slate-400">
          {formatDistanceToNow(new Date(encuesta.createdAt), { addSuffix: false, locale: es })}
        </span>
      </div>
    </div>
  )
}
