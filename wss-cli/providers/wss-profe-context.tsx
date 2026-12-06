'use client'

import React, { createContext, useContext, useEffect, useMemo } from 'react'

import { RolSala } from '@/wss/validators/auth'
import { PasaporteProfe } from '@/wss/validators/auth'

import baseSalaHandlers from '../handlers/base-sala-handlers'
import profeGestionSalasHandlers from '../handlers/profe-gestion-salas-handlers'
import profeSuscripcionesHandlers from '../handlers/profe-suscripciones-handlers'
import profeSalaActivaHandlers from '../handlers/profe-sala-activa-handlers'
import profeEncuestasHandlers from '../handlers/profe-encuestas-handlers'
import profeAsistenciaHandlers from '../handlers/profe-asistencia-handlers'
import profeGoHandlers from '../handlers/profe-go-handlers'
import profeGoDriveHandlers from '../handlers/profe-go-drive-handlers'
import { useWss } from '../use-wss'
import { montarTodos } from '../contrato-cli'
import { StatusDeConexion } from '../conexion-wss'
import { storeConfig } from '../stores/config-store'
import { storeGo } from '../stores/go-store'

/**
 * Cose el socket del profe con su state. La conexión es token-only (identidad); qué sala se opera se
 * decide con `sala:abrir`. Si se pasa `abrirSalaId`, apenas conecta abre esa sala (la usa la página
 * de operación `/salas/[idSala]`); sin él, la conexión queda en modo gestión (la usa `/salas`).
 */
const useHandlersConexionSalaProfe = (auth: Omit<PasaporteProfe, 'rol'>, abrirSalaId?: string) => {
  const { socket, estado, error, WssDebugPanel } = useWss({ ...auth, rol: RolSala.Profe })

  // Cuando cambia el socket, re-definimos los handlers con el nuevo socket
  const handlers = useMemo(
    () => ({
      gestion: profeGestionSalasHandlers(socket),
      suscripciones: profeSuscripcionesHandlers(socket),
      salaActiva: profeSalaActivaHandlers(socket),
      base: baseSalaHandlers(socket),
      encuestas: profeEncuestasHandlers(socket),
      asistencia: profeAsistenciaHandlers(socket),
      go: profeGoHandlers(socket),
      goDrive: profeGoDriveHandlers(socket),
    }),
    [socket]
  )

  // Go queda fuera del modo gestión (sin `abrirSalaId`, ver `/salas`): su `go:mi_partida` no tiene quién lo
  // conteste hasta que hay una sala abierta (`sala:abrir`) y terminaría en un toast de error.
  useEffect(() => {
    const { go, ...sinGo } = handlers
    return montarTodos(abrirSalaId ? handlers : sinGo)
  }, [handlers, abrirSalaId])

  // Página de operación: apenas la conexión está lista, abrimos la sala pedida.
  useEffect(() => {
    if (abrirSalaId && estado === StatusDeConexion.Conectado) handlers.gestion.acciones.abrirSala(abrirSalaId)
  }, [abrirSalaId, estado, handlers])

  // Al salir de la sala limpiamos su config y estado de Go para no dejar valores stale al navegar.
  useEffect(
    () => () => {
      storeConfig.getState().set(null)
      storeGo.getState().resetConexion()
    },
    []
  )

  return {
    socket,
    estado,
    error,
    ...handlers.gestion.acciones,
    ...handlers.suscripciones.acciones,
    ...handlers.salaActiva.acciones,
    ...handlers.base.acciones,
    ...handlers.encuestas.acciones,
    ...handlers.go.acciones,
    WssDebugPanel,
  }
}

// Context
const ConexionProfeContext = createContext<ReturnType<typeof useHandlersConexionSalaProfe> | undefined>(undefined)

export const ConexionProfeProvider: React.FC<{
  auth: Omit<PasaporteProfe, 'rol'>
  abrirSalaId?: string
  children: React.ReactNode
}> = ({ auth, abrirSalaId, children }) => {
  return (
    <ConexionProfeContext.Provider value={useHandlersConexionSalaProfe(auth, abrirSalaId)}>
      {children}
    </ConexionProfeContext.Provider>
  )
}

// Hook para usar el contexto de Encuesta
export const useConexionProfe = () => {
  const context = useContext(ConexionProfeContext)
  if (!context) {
    throw new Error('Intentando usar useEncuestaAdmin fuera del EncuestaAdminProvider')
  }
  return context
}
