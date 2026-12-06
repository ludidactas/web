import type { comandosSuscripcionesProfe } from '@/wss/contrato/suscripciones'
import { Socket } from 'socket.io-client'
import { comandos } from '../contrato-cli'

/** SUSCRIPCIÓN — espejo cliente de `handlersSuscripcionesProfe`. Solo comandos: no hay eventos que escuchar. */
export default function profeSuscripcionesHandlers(socket: Socket | null) {
  const cmd = comandos<typeof comandosSuscripcionesProfe>(socket)

  return {
    montar: () => () => {},
    acciones: {
      pedirPlan: () => cmd.pedir('suscripcion:plan'),
      pedirEstadoSuscripcion: () => cmd.pedir('suscripcion:estado'),
      alternarSuscripcion: () => cmd.pedir('suscripcion:alternar'),
    },
  }
}
