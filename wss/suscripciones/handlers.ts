import { registrar } from '../contrato/registrar'
import { comandosSuscripcionesProfe } from '../contrato/suscripciones'
import { registradoComoAdmin } from '../middleware/auth'
import type { SocketProfe } from '../middleware/roles'
import { alternarSuscripcion } from './cliente'
import { getEstadoSuscripcion } from './estado'
import { getPlanDeProfe } from './planes'

export const handlersSuscripcionesProfe = async (socket: SocketProfe) => {
  const email = socket.data.session.email

  registrar(socket, comandosSuscripcionesProfe, {
    'suscripcion:plan': async () => getPlanDeProfe(email),
    'suscripcion:estado': async () => ({
      estado: await getEstadoSuscripcion(email),
      puedeAlternar: registradoComoAdmin(email),
    }),
    'suscripcion:alternar': async () => {
      if (!registradoComoAdmin(email)) throw new Error('Solo admins')
      return alternarSuscripcion(email)
    },
  })
}
