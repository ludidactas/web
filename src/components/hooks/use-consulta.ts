import { useCallback, useEffect, useRef, useState } from 'react'

/** Mensaje legible de lo que haya tirado una llamada. */
const mensajeDe = (e: unknown) => (e instanceof Error ? e.message : 'Error inesperado')

/**
 * Lectura que se dispara al montar: `{ data, error, cargando }`. `refrescar` la repite;
 * `setData` fija el valor cuando una mutación ya devolvió el estado nuevo.
 */
export function useConsulta<T>(fn: () => Promise<T>) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState<string>()
  const [cargando, setCargando] = useState(true)
  const fnRef = useRef(fn)
  useEffect(() => {
    fnRef.current = fn
  })

  const refrescar = useCallback(async () => {
    setCargando(true)
    setError(undefined)
    try {
      setData(await fnRef.current())
    } catch (e) {
      setError(mensajeDe(e))
    } finally {
      setCargando(false)
    }
  }, [])

  useEffect(() => {
    void refrescar()
  }, [refrescar])

  return { data, error, cargando, refrescar, setData }
}

/**
 * Escritura disparada por el usuario: `mutar(...args)` llama a `fn` y `onExito` recibe el resultado.
 * Un fallo queda en `error` (no tira); `cargando` vale mientras hay una llamada en curso.
 */
export function useMutacion<A extends unknown[], T>(fn: (...args: A) => Promise<T>, onExito?: (resultado: T) => void) {
  const [error, setError] = useState<string>()
  const [cargando, setCargando] = useState(false)

  const mutar = async (...args: A) => {
    setCargando(true)
    setError(undefined)
    try {
      onExito?.(await fn(...args))
    } catch (e) {
      setError(mensajeDe(e))
    } finally {
      setCargando(false)
    }
  }

  return { mutar, error, cargando }
}
