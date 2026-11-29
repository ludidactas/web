import { MIGRACION_ID, planificarIds } from './ids-opacos'
import type { Migracion } from './runner'

/** Corren solas en cada arranque (CMD de `wss/Dockerfile` → `wss/migrar.ts`); las ya aplicadas se saltean. Ver `docs/versionado-redis.md`. */
export const migraciones: Migracion[] = [
  {
    id: MIGRACION_ID,
    destructiva: true,
    patrones: ['sala:*'],
    planificar: planificarIds,
  },
]
