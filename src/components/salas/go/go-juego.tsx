'use client'

import { Boton } from '@/components/custom/ld-boton-svg'
import { ContenidoCargando } from '@/components/custom/contenido-cargando'
import { LdSvg } from '@/components/custom/ld-svg'
import getInitials, { getRandomColor } from '@/lib/avatarname'
import { ldVerde, ldVerdeClaro, ldVerdeOscuro, ldVioletaClaro, ldVioletaOscuro, sobreBlanco } from '@/lib/colores-ld'
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { imagenPartida, ImagenPersonal } from '@/lib/go/imagen-partida'
import { infoExport, nombreImagenPartida, TEXTO_MOTIVO_FIN } from '@/lib/go/info-export'
import { BLANCO, calcularPuntaje, Color, NEGRO } from '@/lib/go/motor'
import { PiedraIcono } from '@/lib/go/tablero-go-base'
import { descargarBlob } from '@/lib/imagen-compartible'
import { cn } from '@/lib/utils'
import { storeGo } from '@/wss-cli/stores/go-store'
import { ModoPartida, Partida, TAMAÑOS_TABLERO, TamañoTablero } from '@/wss/validators/go'
import BlancoGana from '@/svg/dist/ilustraciones/BlancoGana.svg'
import BlancoPierde from '@/svg/dist/ilustraciones/BlancoPierde.svg'
import NegroGana from '@/svg/dist/ilustraciones/NegroGana.svg'
import NegroPierde from '@/svg/dist/ilustraciones/NegroPierde.svg'
import { Icon } from '@iconify/react/dist/iconify.js'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { renderToStaticMarkup } from 'react-dom/server'
import { toast } from 'sonner'
import { BotonesImagen } from './botones-imagen'
import { ElegirModoInvitacion } from './elegir-modo-invitacion'
import { PartidaGo } from './partida-go'
import { HudPartida } from './hud-partida'
import { OtrasFormasDeJugar } from './llamadas-go'
import { useSonidoJugada } from './use-sonido-jugada'

/**
 * Todo el flujo de Go de quien juega en una sala — buscar contrincante, invitaciones, la partida
 * propia en curso, observar la de otro — como varios componentes chicos que comparten el mismo estado
 * (`storeGo`, poblado por los eventos de sockets) y se turnan según el estado de la partida. El
 * tablero en sí (dibujo + click) es aparte, en `./partida-go.tsx`.
 */

/** Comandos de Go de una conexión (estudiante o profe): ambas comparten exactamente esta forma, ver
 * `estudiante-go-handlers.ts` / `profe-go-handlers.ts` del lado cliente. */
export type AccionesGo = {
  pedirContrincantes: () => Promise<void>
  invitar: (contrincanteId: string, opciones?: { tamaño?: TamañoTablero; modo?: ModoPartida }) => Promise<Partida>
  aceptar: (partidaId: string) => Promise<Partida>
  rechazar: (partidaId: string) => Promise<void>
  jugar: (partidaId: string, fila: number, columna: number) => Promise<Partida>
  pasar: (partidaId: string) => Promise<Partida>
  marcarMuerta: (partidaId: string, fila: number, columna: number) => Promise<Partida>
  confirmarConteo: (partidaId: string) => Promise<Partida>
  abandonar: (partidaId: string) => Promise<Partida>
  observar: (partidaId: string) => Promise<Partida>
  dejarDeObservar: (partidaId: string) => Promise<void>
}

/** Flujo completo de Go (invitaciones, buscador de contrincantes, partida en curso) para quien juega:
 * usado tanto por el estudiante como por el profe, cada uno con sus propios `acciones` de conexión.
 * `miId` es el id opaco por sala que el server devuelve por `go:identidad`. */
export default function GoJuego({ miId, acciones }: { miId: string; acciones: AccionesGo }) {
  const { inicializado, partida, invitaciones, contrincantes, observando } = storeGo()
  const { pedirContrincantes, invitar, aceptar, rechazar, observar, dejarDeObservar, abandonar } = acciones

  useSonidoJugada(observando ?? partida)

  // Tengo una partida pendiente donde soy el invitado?
  const soyInvitado = partida?.estado === 'pendiente' && partida.blanco.userId === miId
  // Si me llega una invitación mientras `partida` todavía tiene la mía anterior ya terminada, no la
  // mostramos acá arriba de la tuya propia (eso lo hace elegir dejar de mirar su tablero, ver abajo):
  // solo la sumamos a la lista una vez que `partida` se soltó (`!partida`, ver más abajo).
  const invitacionesEntrantes =
    soyInvitado && !invitaciones.some((i) => i.id === partida!.id) ? [...invitaciones, partida!] : invitaciones

  // Mientras juego, puedo "pausar" para ver la lista de contrincantes sin abandonar mi partida (no
  // navega afuera de Go: la partida sigue jugándose en el server, y una tarjeta en esa lista me deja
  // volver a ella). Si deja de estar jugando/contando (terminó, o me quedé sin partida), se cancela
  // sola: no tiene sentido seguir "pausado" de algo que ya no está en curso.
  const [pausada, setPausada] = useState(false)
  const enPausa = pausada && (partida?.estado === 'jugando' || partida?.estado === 'contando')

  useEffect(() => {
    if (partida && partida.estado !== 'jugando' && partida.estado !== 'contando') setPausada(false)
  }, [partida])

  useEffect(() => {
    if (inicializado && (!partida || soyInvitado || enPausa) && !observando) pedirContrincantes()
  }, [inicializado, partida, soyInvitado, enPausa, observando, pedirContrincantes])

  // Sin partida propia, con una pendiente de responder, o pausando la propia: en los tres casos seguís
  // viendo la sala (lista de contrincantes) en vez de que otra vista tape toda la pantalla.
  const viendoSala = !partida || soyInvitado || enPausa

  function pantalla() {
    // Hasta que no sabemos si ya hay una partida en curso, no podemos decidir qué pantalla mostrar
    // (mostrar el buscador de contrincantes de entrada parpadea si después resulta que sí había una).
    if (!inicializado)
      return (
        <p className="flex flex-col items-center gap-2 justify-center mt-20 text-slate-500 text-3xl">
          <Icon className="w-10 h-10" icon={'eos-icons:bubble-loading'} />
          Cargando…
        </p>
      )

    if (observando)
      return (
        <PartidaObservada
          partida={observando}
          onDejarDeObservar={() => dejarDeObservar(observando.id).catch((e) => toast.error(e.message))}
        />
      )

    if (viendoSala)
      return (
        <BuscarContrincante
          contrincantes={contrincantes}
          invitacionesEntrantes={invitacionesEntrantes}
          onRefrescar={pedirContrincantes}
          onInvitar={invitar}
          onObservar={observar}
          onAceptar={aceptar}
          onRechazar={rechazar}
          partidaEnPausa={enPausa ? partida : null}
          onVolverAPartida={() => setPausada(false)}
        />
      )

    if (partida.estado === 'pendiente')
      return <EsperandoContrincante partida={partida} miId={miId} rechazar={rechazar} />

    return (
      <PartidaEnCurso partida={partida} miId={miId} acciones={acciones} onVolverASala={() => setPausada(true)} />
    )
  }

  // Las llamadas son links estáticos: aparecen también mientras carga el estado, y se ocultan con una
  // partida a la vista (propia u observada).
  const mostrarLlamadas = !inicializado || (!observando && viendoSala)

  return (
    <>
      {pantalla()}
      {mostrarLlamadas && <OtrasFormasDeJugar opciones={['dojo', 'tablero']} className="max-w-5xl mx-auto mt-10" />}
    </>
  )
}

/** Ejecuta acciones asincrónicas recordando cuál (por `clave`) está pendiente; los errores van a un toast. */
function useAccionPendiente() {
  const [pendiente, setPendiente] = useState<string | null>(null)
  const ejecutar = (clave: string, accion: () => Promise<unknown>) => {
    setPendiente(clave)
    accion()
      .catch((e) => toast.error(e.message))
      .finally(() => setPendiente(null))
  }
  return { pendiente, ejecutar }
}

function InvitacionesEntrantes({
  invitaciones,
  aceptar,
  rechazar,
}: {
  invitaciones: ReturnType<typeof storeGo.getState>['invitaciones']
  aceptar: (id: string) => Promise<unknown>
  rechazar: (id: string) => Promise<unknown>
}) {
  const { pendiente, ejecutar } = useAccionPendiente()
  return (
    <div className="flex flex-col gap-2 items-center w-full">
      <h2 className="text-lg font-bold">¡Te invitaron a jugar Go!</h2>
      {invitaciones.map((i) => (
        <div key={i.id} className="flex flex-col gap-2 items-center bg-white rounded-xl p-4 w-full border">
          <p>
            <span className="font-semibold">{i.negro.nombre}</span> te invitó a{' '}
            {i.modo === 'atari' ? 'un Atari Go' : 'una partida'} en un tablero de {i.tamaño}x{i.tamaño}
          </p>
          <div className="flex gap-2">
            <button
              className="bg-emerald-500 text-white px-4 py-2 rounded"
              disabled={pendiente !== null}
              onClick={() => ejecutar(`aceptar:${i.id}`, () => aceptar(i.id))}
            >
              <ContenidoCargando cargando={pendiente === `aceptar:${i.id}`}>Aceptar</ContenidoCargando>
            </button>
            <button
              className="bg-slate-200 px-4 py-2 rounded"
              disabled={pendiente !== null}
              onClick={() => ejecutar(`rechazar:${i.id}`, () => rechazar(i.id))}
            >
              <ContenidoCargando cargando={pendiente === `rechazar:${i.id}`}>Rechazar</ContenidoCargando>
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}

function BuscarContrincante({
  contrincantes,
  invitacionesEntrantes,
  onRefrescar,
  onInvitar,
  onObservar,
  onAceptar,
  onRechazar,
  partidaEnPausa,
  onVolverAPartida,
}: {
  contrincantes: ReturnType<typeof storeGo.getState>['contrincantes']
  invitacionesEntrantes: ReturnType<typeof storeGo.getState>['invitaciones']
  onRefrescar: () => Promise<unknown>
  onInvitar: (contrincanteId: string, opciones: { tamaño: TamañoTablero; modo: ModoPartida }) => Promise<unknown>
  onObservar: (partidaId: string) => Promise<unknown>
  onAceptar: (partidaId: string) => Promise<unknown>
  onRechazar: (partidaId: string) => Promise<unknown>
  /** Mi propia partida, si estoy acá "pausándola" en vez de sin ninguna partida activa. */
  partidaEnPausa: Partida | null
  onVolverAPartida: () => void
}) {
  const [tamaño, setTamaño] = useState<TamañoTablero>(9)
  const { pendiente, ejecutar } = useAccionPendiente()

  return (
    <div className="flex flex-col gap-6 items-center max-w-2xl mx-auto w-full">
      <section className="flex flex-col gap-6 w-full rounded-3xl bg-ld-violeta-oscuro/5 p-5 sm:p-8">
        <h2 className="text-2xl sm:text-3xl text-center font-bold text-ld-violeta-oscuro">Nueva Partida</h2>

        {partidaEnPausa && (
          <div className="flex items-center justify-between gap-3 bg-indigo-50 border border-indigo-200 rounded-xl p-3 w-full text-sm">
            <span>Tenés una partida en curso.</span>
            <button className="text-indigo-600 font-semibold underline shrink-0" onClick={onVolverAPartida}>
              Volver a mi partida
            </button>
          </div>
        )}

        <div className="flex flex-col gap-4">
          <h3 className="font-bold">1. Elegí el tamaño del tablero</h3>
          <div className="flex gap-4 text-sm justify-center sm:justify-start sm:pl-6">
            {TAMAÑOS_TABLERO.map((t) => (
              <button key={t} onClick={() => setTamaño(t)}>
                <Boton
                  color={tamaño === t ? ldVioletaClaro : sobreBlanco(ldVioletaClaro, 0.2)}
                  shadowColor={tamaño === t ? ldVioletaOscuro : sobreBlanco(ldVioletaClaro, 0.4)}
                  classNames={{
                    root: cn(
                      'flex items-center justify-center w-24 h-14 transition-transform',
                      tamaño === t ? 'scale-[1.15]' : 'hover:scale-105'
                    ),
                  }}
                >
                  <span className={cn('text-md font-bold', tamaño === t ? 'text-white' : 'text-ld-violeta')}>
                    {t}x{t}
                  </span>
                </Boton>
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-4">
          <h3 className="font-bold">2. Elegí un contrincante</h3>

          {contrincantes.length === 0 ? (
            <p className="text-slate-500 text-sm text-center">
              No hay compañeros conectados todavía.
              <br />
              <button
                className="underline mt-2"
                disabled={pendiente !== null}
                onClick={() => ejecutar('refrescar', onRefrescar)}
              >
                <ContenidoCargando cargando={pendiente === 'refrescar'}>Refrescar</ContenidoCargando>
              </button>
            </p>
          ) : (
            <ul className="flex flex-col gap-1 w-full sm:max-w-lg self-center rounded-2xl bg-white p-1.5">
              {contrincantes.map((c) => {
                const esMiContrincantePausado = c.partidaId != null && c.partidaId === partidaEnPausa?.id
                const invitacionDe = invitacionesEntrantes.find((i) => i.id === c.partidaId)
                return (
                  <li
                    key={c.userId}
                    className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-ld-verde/10"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-white text-sm font-bold"
                        style={{ backgroundColor: getRandomColor(c.nombre || 'Anonimo') }}
                      >
                        {getInitials(c.nombre || 'Anonimo')}
                      </div>
                      <span className="text-lg truncate">{c.nombre}</span>
                    </div>
                    {c.enPartida ? (
                      invitacionDe ? (
                        <div className="flex flex-col items-end gap-1">
                          <span className="text-xs text-slate-500">Te invitó a jugar</span>
                          <div className="flex gap-2">
                            <button
                              className="border-2 border-emerald-500 text-emerald-600 px-3 py-1 rounded-md text-sm hover:bg-emerald-50"
                              disabled={pendiente !== null}
                              onClick={() => ejecutar(`aceptar:${invitacionDe.id}`, () => onAceptar(invitacionDe.id))}
                            >
                              <ContenidoCargando cargando={pendiente === `aceptar:${invitacionDe.id}`}>
                                Aceptar
                              </ContenidoCargando>
                            </button>
                            <button
                              className="border-2 border-slate-300 bg-slate-100 px-3 py-1 rounded-md text-sm hover:bg-slate-200"
                              disabled={pendiente !== null}
                              onClick={() => ejecutar(`rechazar:${invitacionDe.id}`, () => onRechazar(invitacionDe.id))}
                            >
                              <ContenidoCargando cargando={pendiente === `rechazar:${invitacionDe.id}`}>
                                Rechazar
                              </ContenidoCargando>
                            </button>
                          </div>
                        </div>
                      ) : esMiContrincantePausado ? (
                        <button
                          className="border-2 border-indigo-500 text-indigo-600 px-3 py-1.5 rounded-md text-sm hover:bg-indigo-50 shrink-0"
                          onClick={onVolverAPartida}
                        >
                          Volver a la partida
                        </button>
                      ) : (
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span className="border-2 border-slate-300 bg-slate-100 px-3 py-1 rounded-md text-xs sm:text-sm w-28 sm:w-auto sm:whitespace-nowrap text-center">
                            Ya está en una partida
                          </span>
                          {c.partidaId && (
                            <button
                              className="text-xs text-slate-500 underline"
                              disabled={pendiente !== null}
                              onClick={() => ejecutar(`observar:${c.partidaId}`, () => onObservar(c.partidaId!))}
                            >
                              <ContenidoCargando cargando={pendiente === `observar:${c.partidaId}`}>
                                Observar
                              </ContenidoCargando>
                            </button>
                          )}
                        </div>
                      )
                    ) : (
                      <ElegirModoInvitacion
                        nombre={c.nombre}
                        onElegir={(modo) =>
                          ejecutar(`invitar:${c.userId}`, () => onInvitar(c.userId, { tamaño, modo }))
                        }
                      >
                        <button
                          className="shrink-0 disabled:cursor-not-allowed"
                          disabled={!!partidaEnPausa || pendiente !== null}
                          title={partidaEnPausa ? 'Volvé a tu partida antes de invitar a alguien más' : undefined}
                        >
                          <Boton
                            color={ldVerde}
                            shadowColor={ldVerdeOscuro}
                            highlightColor={ldVerdeClaro}
                            disabled={!!partidaEnPausa}
                            classNames={{
                              root: cn(
                                'flex items-center justify-center w-24 sm:w-36 h-11 transition-transform',
                                !partidaEnPausa && 'hover:scale-105'
                              ),
                            }}
                          >
                            <span className="text-sm font-bold text-white">
                              <ContenidoCargando cargando={pendiente === `invitar:${c.userId}`}>
                                Invitar
                              </ContenidoCargando>
                            </span>
                          </Boton>
                        </button>
                      </ElegirModoInvitacion>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </section>

      {invitacionesEntrantes.length > 0 && (
        <InvitacionesEntrantes invitaciones={invitacionesEntrantes} aceptar={onAceptar} rechazar={onRechazar} />
      )}
    </div>
  )
}

function EsperandoContrincante({
  partida,
  miId,
  rechazar,
}: {
  partida: NonNullable<ReturnType<typeof storeGo.getState>['partida']>
  miId: string
  rechazar: AccionesGo['rechazar']
}) {
  const soyNegro = partida.negro.userId === miId
  const contrincante = soyNegro ? partida.blanco : partida.negro

  return (
    <div className="flex flex-col gap-4 items-center">
      <p className="text-lg">Esperando a que {contrincante.nombre} acepte la invitación...</p>
      <button
        className="text-sm underline text-slate-500"
        onClick={() => rechazar(partida.id).catch((e) => toast.error(e.message))}
      >
        Cancelar
      </button>
    </div>
  )
}

/** Apenas más angosto que el HUD (`hud-partida.tsx`, 576px en desktop). */
const TAMAÑO_TABLERO = 'max-w-md sm:max-w-[34rem] max-h-[70vh]'

/** Partida ajena, en modo solo lectura (sin acciones), para quien la está observando. */
function PartidaObservada({ partida, onDejarDeObservar }: { partida: Partida; onDejarDeObservar: () => void }) {
  if (partida.estado === 'pendiente') {
    return (
      <div className="flex flex-col gap-4 items-center">
        <p className="text-lg">
          Esperando a que {partida.blanco.nombre} acepte la invitación de {partida.negro.nombre}...
        </p>
        <button className="flex gap-1 items-center text-sm underline text-slate-500" onClick={onDejarDeObservar}>
          <Icon icon={'akar-icons:arrow-back'} />
          Volver a la Sala
        </button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4 items-center w-full px-2">
      <HudPartida partida={partida} final={partida.estado === 'terminada'} />

      {partida.estado === 'contando' && <p className="text-sm text-slate-600">Contando piedras muertas…</p>}

      <div className="w-full flex flex-col items-center gap-3">
        <PartidaGo
          className={TAMAÑO_TABLERO}
          tablero={partida.tablero}
          tamaño={partida.tamaño}
          removidas={partida.removidas}
          vivo={partida.vivo}
          modoConteo={partida.estado === 'contando'}
          turno={partida.estado === 'jugando' ? partida.turno : undefined}
          ultimaJugada={partida.ultimaJugada}
          deshabilitado
        />

      </div>

      <button
        className="flex gap-1 items-center text-ld-violeta-oscuro text-md hover:scale-105"
        onClick={onDejarDeObservar}
      >
        <Icon icon={'akar-icons:arrow-back'} />
        Volver a la Sala
      </button>
    </div>
  )
}

/** Puntaje final (si hubo conteo) y motivo de fin cuando no fue por conteo. */
function DetalleFin({ partida }: { partida: Pick<Partida, 'resultado' | 'motivoFin'> }) {
  return (
    <>
      {partida.resultado && (
        <p className="text-slate-600 text-sm">
          Negro {partida.resultado.negro} — Blanco {partida.resultado.blanco}
        </p>
      )}
      {partida.motivoFin && partida.motivoFin !== 'conteo' && (
        <p className="text-slate-500 text-xs">{TEXTO_MOTIVO_FIN[partida.motivoFin]}</p>
      )}
    </>
  )
}

/** Capturas de los dos jugadores, para el diálogo de resultado. `capturasNegras`/`capturasBlancas` cuentan, como en
 * `Partida`, las piedras que capturó cada jugador (no las que le capturaron a él), así que el ícono
 * de cada número es el del color CAPTURADO: negro captura blancas, blanco captura negras. */
function PanelCapturas({ capturasNegras, capturasBlancas }: { capturasNegras: number; capturasBlancas: number }) {
  if (capturasNegras === 0 && capturasBlancas === 0) return null

  return (
    <div className="flex items-center gap-2 text-sm font-semibold text-slate-600">
      Capturas:
      <span className="inline-flex items-center gap-1">
        <PiedraIcono color={BLANCO} className="h-4 w-4" /> {capturasNegras}
      </span>
      <span className="inline-flex items-center gap-1">
        <PiedraIcono color={NEGRO} className="h-4 w-4" /> {capturasBlancas}
      </span>
    </div>
  )
}

const ILUSTRACION_RESULTADO = {
  [NEGRO]: { gana: NegroGana, pierde: NegroPierde },
  [BLANCO]: { gana: BlancoGana, pierde: BlancoPierde },
}

const ilustracionResultado = (miColor: Color, gane: boolean) => ILUSTRACION_RESULTADO[miColor][gane ? 'gana' : 'pierde']

/** Ventana que aparece al terminar mi partida, con la ilustración de mi color ganando o perdiendo.
 * Con empate no aparece: el HUD final ya lo cuenta.
 *
 * No modal, así el resto de la página sigue clickeable mientras está abierta; se cierra solo con
 * "Seguir" (ni click afuera ni Escape). Radix no dibuja overlay en modo no modal: el fondo oscuro
 * sobre el área del juego lo portalea este componente al `container`. */
function DialogResultado({
  abierto,
  onCerrar,
  partida,
  miColor,
  gane,
  container,
}: {
  abierto: boolean
  onCerrar: () => void
  partida: Partida
  miColor: Color
  gane: boolean
  container: HTMLElement | null
}) {
  return (
    <Dialog open={abierto} onOpenChange={(open) => !open && onCerrar()} modal={false}>
      {abierto &&
        container &&
        createPortal(<div className="fixed inset-0 z-50 bg-black/80 rounded-xl animate-in fade-in-0" />, container)}
      <DialogContent
        container={container}
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
        // Mismo gradiente que el HUD, en versión opaca: sobre el overlay oscuro, el del HUD (al 35%) se
        // vería apagado. Son sus colores tal como quedan sobre blanco.
        className="max-w-sm p-4 sm:p-10 rounded-3xl sm:rounded-3xl border-0 bg-gradient-to-r from-[#A6E3EF] to-[#D4BEFF]"
      >
        <div className="flex flex-col items-center gap-2 rounded-3xl bg-white p-4 sm:p-6">
          <LdSvg
            className="w-56 h-auto drop-shadow-xl"
            SvgComponent={ilustracionResultado(miColor, gane)}
          />
          <DialogHeader>
            <DialogTitle className={cn('text-center text-3xl', gane ? 'text-emerald-600' : 'text-slate-600')}>
              {gane ? '¡Ganaste!' : 'Perdiste'}
            </DialogTitle>
          </DialogHeader>
          <DetalleFin partida={partida} />
          <PanelCapturas capturasNegras={partida.capturasNegras} capturasBlancas={partida.capturasBlancas} />
          <DialogClose asChild>
            <button className="bg-indigo-500 text-white px-6 py-2 mt-2 rounded-full hover:scale-105">Seguir</button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function PartidaEnCurso({
  partida,
  miId,
  acciones,
  onVolverASala,
}: {
  partida: NonNullable<ReturnType<typeof storeGo.getState>['partida']>
  miId: string
  acciones: AccionesGo
  onVolverASala: () => void
}) {
  const { jugar, pasar, marcarMuerta, confirmarConteo, abandonar } = acciones

  const soyNegro = partida.negro.userId === miId
  const miColor = soyNegro ? NEGRO : BLANCO
  const esMiTurno = partida.turno === miColor

  // Al terminar con ganador aparece la ventana de resultado; el HUD pasa a su versión final recién
  // cuando se cierra. Con empate no hay ventana y el HUD final aparece directo.
  const [resultadoVisto, setResultadoVisto] = useState(false)
  const hayGanador = partida.estado === 'terminada' && partida.ganadorUserId !== null
  const hudFinal = partida.estado === 'terminada' && (!hayGanador || resultadoVisto)

  // Contenedor del área del juego: se lo pasamos como `container` a los dialogs de esta partida para
  // que el overlay quede acotado a esta zona en vez de tapar toda la pantalla (el div de abajo tiene
  // `contain: layout`, que hace que sea el containing block de sus hijos `fixed`, como el overlay).
  const [contenedorJuego, setContenedorJuego] = useState<HTMLDivElement | null>(null)

  // Jugada elegida en el tablero pero todavía sin enviar al server: el click ya no juega directo,
  // solo marca la intersección candidata. Se confirma (o cancela) con los botones de abajo, así el
  // jugador puede "probar" dónde poner la ficha antes de comprometerse.
  const [jugadaPendiente, setJugadaPendiente] = useState<{ fila: number; columna: number } | null>(null)
  const [confirmando, setConfirmando] = useState(false)

  // Si dejó de ser mi turno (jugada confirmada, o volví a la sala y perdí el estado), no tiene
  // sentido dejar una selección vieja colgada para la próxima vez que sea mi turno.
  useEffect(() => {
    if (!esMiTurno) setJugadaPendiente(null)
  }, [esMiTurno])

  function confirmarJugada() {
    if (!jugadaPendiente) return
    setConfirmando(true)
    jugar(partida.id, jugadaPendiente.fila, jugadaPendiente.columna)
      .then(() => setJugadaPendiente(null))
      .catch((e) => toast.error(e.message))
      .finally(() => setConfirmando(false))
  }

  // Con empate no hay ilustración que elegir: la imagen sale sin encabezado personal.
  const personal: ImagenPersonal | undefined =
    partida.ganadorUserId === null
      ? undefined
      : {
          ilustracion: (px) => {
            const Ilustracion = ilustracionResultado(miColor, partida.ganadorUserId === userId)
            return renderToStaticMarkup(<Ilustracion width={px} height={px} />)
          },
          capturasNegras: partida.capturasNegras,
          capturasBlancas: partida.capturasBlancas,
        }

  async function descargarImagen() {
    try {
      const info = infoExport(partida)
      const blob = await imagenPartida(
        partida.tablero,
        partida.tamaño,
        partida.removidas,
        info,
        partida.creadaEn,
        personal
      )
      descargarBlob(blob, nombreImagenPartida(info, partida.creadaEn))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo descargar la imagen')
    }
  }

  async function copiarImagen() {
    try {
      // El blob se pasa como promesa: Safari exige armar el ClipboardItem dentro del click.
      const imagen = imagenPartida(
        partida.tablero,
        partida.tamaño,
        partida.removidas,
        infoExport(partida),
        partida.creadaEn,
        personal
      )
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': imagen })])
    } catch {
      toast.error('No se pudo copiar la imagen. Probá con otro navegador.')
    }
  }

  // Previsualización en vivo: cómo quedaría el puntaje (con komi) si se confirma el conteo tal como
  // está marcado ahora mismo. Usa la misma función que el resultado final del servidor, así que
  // nunca puede mostrar un número distinto al que se confirma al terminar la partida.
  const conteoEnVivo = useMemo(
    () =>
      partida.estado === 'contando'
        ? calcularPuntaje(
            partida.tablero,
            partida.tamaño,
            partida.removidas,
            partida.capturasNegras,
            partida.capturasBlancas
          )
        : null,
    [
      partida.estado,
      partida.tablero,
      partida.removidas,
      partida.tamaño,
      partida.capturasNegras,
      partida.capturasBlancas,
    ]
  )

  return (
    <div
      ref={setContenedorJuego}
      className="relative [contain:layout] w-full flex flex-col gap-4 items-center p-2 rounded-2xl"
    >
      <HudPartida partida={partida} miColor={miColor} final={hudFinal} />

      <DialogResultado
        abierto={hayGanador && !resultadoVisto}
        onCerrar={() => setResultadoVisto(true)}
        partida={partida}
        miColor={miColor}
        gane={partida.ganadorUserId === userId}
        container={contenedorJuego}
      />

      {partida.estado === 'contando' && conteoEnVivo && (
        <div className="text-sm text-slate-600 text-center">
          <p>Marcá las piedras muertas y confirmá.</p>
          <p className="font-semibold mt-1">
            Conteo en vivo — Negro {conteoEnVivo.negro} · Blanco {conteoEnVivo.blanco}
          </p>
          <p>Confirmaron: {Number(partida.confirmaron.negro) + Number(partida.confirmaron.blanco)}/2</p>
        </div>
      )}

      <div className="w-full flex flex-col items-center gap-3">
        <PartidaGo
          className={TAMAÑO_TABLERO}
          tablero={partida.tablero}
          tamaño={partida.tamaño}
          removidas={partida.removidas}
          vivo={partida.vivo}
          modoConteo={partida.estado === 'contando'}
          miColor={partida.estado === 'jugando' && esMiTurno ? miColor : undefined}
          turno={partida.estado === 'jugando' ? partida.turno : undefined}
          esMiTurno={partida.estado === 'jugando' && esMiTurno}
          ultimaJugada={partida.ultimaJugada}
          pendiente={partida.estado === 'jugando' ? jugadaPendiente : null}
          deshabilitado={partida.estado === 'jugando' ? !esMiTurno || confirmando : partida.estado === 'terminada'}
          onJugar={(fila, columna) => {
            if (partida.estado === 'jugando') {
              // Clickear la misma intersección ya elegida la cancela; clickear otra reemplaza la selección.
              setJugadaPendiente((actual) =>
                actual && actual.fila === fila && actual.columna === columna ? null : { fila, columna }
              )
            } else if (partida.estado === 'contando') {
              marcarMuerta(partida.id, fila, columna).catch((e) => toast.error(e.message))
            }
          }}
        />

        {partida.estado === 'jugando' && (
          <button
            className="bg-emerald-500 text-white px-4 py-2 rounded-full disabled:opacity-40 enabled:hover:scale-105"
            disabled={!jugadaPendiente || confirmando}
            onClick={confirmarJugada}
          >
            Confirmar jugada
          </button>
        )}

      </div>

      <div className="w-full flex flex-wrap gap-x-4 gap-y-2 sm:gap-x-12 items-center justify-center">
        {partida.estado === 'contando' && !(soyNegro ? partida.confirmaron.negro : partida.confirmaron.blanco) && (
          <button
            className="bg-indigo-500 text-white px-4 py-2 rounded"
            onClick={() => confirmarConteo(partida.id).catch((e) => toast.error(e.message))}
          >
            Confirmar conteo
          </button>
        )}
        {partida.estado === 'terminada' ? (
          <>
            <button
              className="flex gap-1 items-center bg-indigo-500 text-white px-4 py-2 rounded"
              onClick={() => storeGo.getState().reset()}
            >
              <Icon icon={'akar-icons:arrow-back'} />
              Volver a la sala
            </button>
            <BotonesImagen onDescargar={descargarImagen} onCopiar={copiarImagen} />
          </>
        ) : (
          <>
            <button
              className="flex gap-1 items-center whitespace-nowrap text-sm text-ld-violeta-oscuro hover:scale-105 font-bold"
              onClick={onVolverASala}
            >
              <Icon className="w-6 h-6" icon={'famicons:arrow-back-circle-outline'} />
              Volver a la sala
            </button>
            {partida.estado === 'jugando' && (
              <>
                {partida.modo !== 'atari' && (
                  <button
                    className="bg-ld-violeta text-white px-4 py-2 rounded-full disabled:opacity-40 enabled:hover:scale-105"
                    disabled={!esMiTurno}
                    onClick={() => pasar(partida.id).catch((e) => toast.error(e.message))}
                  >
                    Pasar
                  </button>
                )}
                <Dialog>
                  <DialogTrigger asChild>
                    <button
                      className="flex gap-1 items-center text-sm rounded-xl p-2 text-rose-500 hover:rotate-3 hover:scale-105 "
                      disabled={confirmando}
                    >
                      <Icon className="w-6 h-6" icon={'ci:close-circle'} />
                      Abandonar
                    </button>
                  </DialogTrigger>
                  <DialogContent
                    container={contenedorJuego}
                    overlayClassName="rounded-xl"
                    className="flex flex-col items-center rounded-xl"
                  >
                    <DialogHeader>
                      <DialogTitle className="text-center leading-6">
                        ¿Estás seguro que deseas abandonar la partida? Al abandonar la partida tu contrincante ganará
                        automáticamente
                      </DialogTitle>
                    </DialogHeader>
                    <div className="flex gap-2">
                      <DialogClose asChild>
                        <button className="bg-slate-200 px-4 py-2 min-w-40 text-xl rounded-full">Cancelar</button>
                      </DialogClose>
                      <DialogClose asChild>
                        <button
                          className="flex items-center justify-center gap-1 bg-rose-500 text-white px-4 py-2 min-w-40 text-xl rounded-full"
                          onClick={() => abandonar(partida.id).catch((e) => toast.error(e.message))}
                        >
                          Abandonar
                        </button>
                      </DialogClose>
                    </div>
                  </DialogContent>
                </Dialog>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
