# Suscripciones

Un profe se suscribe pagando en un proveedor de pagos; el proveedor nos avisa por webhook; el wss habilita
el plan correspondiente. Primer proveedor: Mercado Pago (POC). Proveedor para escalar: Pagos360.

## Estado

| Pieza                                                                                  | Estado          |
| -------------------------------------------------------------------------------------- | --------------- |
| Schema de Postgres (`suscripciones`, `webhook_events`) y migraciones al arrancar       | hecho           |
| El wss lee el plan del profe y limita la creación de salas (`getPlanDeProfe`)          | hecho           |
| Panel de cuenta con el plan ("Suscripción activa", "Plan gratuito") y límite de salas  | hecho           |
| Servicio con `POST /toggle` y página `/suscripciones`: un admin activa/cancela la suya | hecho (POC)     |
| Checkout con Mercado Pago (comando del wss → servicio → proveedor)                     | por implementar |
| Receptor de webhooks, adaptador de Mercado Pago y procesamiento del evento             | por implementar |
| Adaptador de Pagos360                                                                  | después del POC |

## Cómo lo vive el profe

1. Está logueado con Google y abre la pestaña **Cuenta** de `/salas`: ve su plan y cuántas salas puede crear.
2. Toca "Suscribirme" y lo mandamos al checkout del proveedor.
3. Paga. Pasados unos segundos, su plan pasa a `pro` y puede crear hasta 10 salas.
4. Si cancela o el cobro falla, al vencer su suscripción vuelve a `gratis` (2 salas).

El profe nunca "valida" nada: no vuelve a una página de éxito que confirme el pago. El estado lo decide el
webhook, no el redirect del navegador.

Los admins (`POLLS_ADMINS`) tienen plan `pro` sin suscripción, y en `/suscripciones` pueden activar y cancelar
la suya para probar el flujo.

## Cómo está construido

```mermaid
flowchart LR
  B[Navegador]
  W[wss]
  S["suscripciones/"]
  P[(Postgres)]
  MP[Proveedor de pagos]
  B -- socket.io --> W
  W -- "lee el plan" --> P
  W -- "red privada · token propio" --> S
  S -- "escribe" --> P
  MP -- "webhook · /webhooks/*" --> S
```

```
suscripciones/
  server.ts            servicio HTTP (Bun.serve): hoy `POST /toggle`; recibirá `/webhooks/*` y el checkout
  migrar.ts            aplica ./drizzle y termina; el Dockerfile lo corre antes del server
  sembrar.ts           filas de prueba para desarrollo (`bun run suscripciones:sembrar`)
  db/schema.ts         tablas de Drizzle; lo importan el servicio y el wss
  db/index.ts          cliente de Drizzle sobre `DATABASE_URL`
  drizzle/             migraciones SQL (se versionan)
  drizzle.config.ts    config de drizzle-kit (`db:generate`, `db:migrate`, `db:studio`)
  Dockerfile
wss/suscripciones/
  planes.ts            `getPlanDeProfe(email)`: el único lugar que conoce los límites de cada plan
  estado.ts            estado de la fila de suscripción de un profe
  cliente.ts           llamadas del wss al servicio (token propio)
  handlers.ts          comandos `suscripcion:*` del profe
wss/contrato/suscripciones.ts            contrato de esos comandos (ver docs/contrato-wss.md)
wss-cli/handlers/profe-suscripciones-handlers.ts   espejo cliente
src/app/(herramientas)/suscripciones/    página del POC (botón de admin)
```

- **Next no toca la base.** La identidad viaja en el JWT que Next firma (`src/server/token_wss.ts`) con el
  email de Google; el plan lo consulta el wss.
- **El servicio es un proceso aparte del wss.** El wss hace `process.exit(1)` ante cualquier
  `unhandledRejection` (`wss/mount.ts`): un payload inesperado en el handler de un webhook tumbaría todas
  las conexiones de juego. Con servicio propio, los deploys y las caídas de cada uno son independientes.
- **El wss lee el plan de Postgres en cada llamada que lo necesita** (crear una sala, abrir la cuenta), sin
  caché: es una búsqueda por clave primaria, y un cambio de suscripción rige al instante. Los estudiantes
  no lo consultan. El JWT lleva la identidad, no el estado: dura 24 h y el estado puede cambiar antes.

### Plan

`getPlanDeProfe` devuelve `pro` (10 salas) para quien figura en `POLLS_ADMINS` y para quien tiene una
suscripción `activa` con `vence_en` vacío o futuro; `gratis` (2 salas) en cualquier otro caso. Si Postgres no
responde, el profe queda en `gratis` y el error se loguea: la caída de la base no impide operar el resto del
wss.

### Tablas

```
suscripciones    email (PK), origen, proveedor_ref, evento_originador_id → webhook_events.id,
                 tipo (default 'estandar'), estado, vence_en, actualizada_en
webhook_events   id, proveedor, evento_id, email, payload (jsonb), recibido_en, procesado_en, error
                 unique (proveedor, evento_id) · índice por email
```

- `email` es el `external_reference` del checkout: el email de Google en minúsculas. Une cada evento con la
  suscripción.
- `origen` y `tipo` son texto libre: sumar un origen (`mercadopago`, `pagos360`, `admin`,
  `programa_ministerio`) o un tipo de suscripción no requiere una migración.
- `proveedor_ref` es el id de la suscripción en el proveedor; solo existe si el origen es un proveedor de pagos.
- `evento_originador_id` apunta al primer evento que creó la suscripción; es `null` si no vino de un webhook.
- `estado` es un enum cerrado: `activa | pendiente | vencida | cancelada`. Cada proveedor traduce los suyos a
  estos en su adaptador; el resto del sistema no sabe qué proveedor cobró.
- `webhook_events.email` es nullable y sin FK: el evento se guarda antes de que exista la fila de
  suscripción, y el adaptador puede no encontrar la referencia en el payload.

### Migraciones

`migrar.ts` corre al arrancar el contenedor y aplica `suscripciones/drizzle/`; si una migración falla, el
contenedor no arranca. En desarrollo, `bun run db:migrate` hace lo mismo desde el host.

- Cada migración tiene que ser compatible con el código del deploy anterior, que sigue sirviendo hasta que el
  nuevo esté sano: primero se agregan columnas, y se borra o renombra en un deploy posterior.
- Corre sola en producción: el SQL generado se revisa en el PR antes de mergear (un `DROP` o un `RENAME` no
  debería pasar sin que alguien lo mire).
- El migrador de drizzle no toma lock: con más de una instancia arrancando a la vez habría que agregar un
  `pg_advisory_lock`.

### Quién habla con quién

Cada vínculo tiene su propio secreto:

| Vínculo              | Token                                                                              | Secreto                    |
| -------------------- | ---------------------------------------------------------------------------------- | -------------------------- |
| Navegador → wss      | JWT de 24 h con el email de Google, audiencia `wss-client`; lo firma Next          | `WSS_TOKEN_SECRET`         |
| wss → servicio       | JWT de 1 minuto con el email del profe, audiencia `suscripciones`; lo firma el wss | `WSS_SUSCRIPCIONES_SECRET` |
| Proveedor → servicio | Firma del webhook sobre el body crudo (Mercado Pago: `x-signature`)                | la del proveedor           |

El servicio no recibe tokens de usuario y no puede validar ni firmar los de `wss-client`; quien llegue a
`WSS_TOKEN_SECRET` no puede hablarle al servicio.

### Identidad: `external_reference`

El vínculo entre un pago y un profe es el `external_reference` que ponemos al crear el checkout (el email de
Google del token). El email del pagador en el proveedor no se usa para identificar: puede pagar otra persona
(la escuela, un familiar) o tener otro email.

### Recepción de un webhook

El receptor es chico y se mantiene así. Invariantes, en orden:

1. Verifica la autenticidad sobre el **body crudo**, antes de parsear.
2. Inserta el evento en `webhook_events`. El `unique (proveedor, evento_id)` hace idempotente cualquier
   reintento del proveedor.
3. Responde 200.
4. Procesa fuera del request: consulta el estado actual al proveedor y actualiza `suscripciones`.

Persistir antes de responder significa que un fallo al procesar no pierde el evento; queda con `error` y se
puede reprocesar.

### Proveedores

Una ruta por proveedor (`/webhooks/mercadopago`, `/webhooks/pagos360`), cada una con su adaptador: verificar
autenticidad, extraer `evento_id` y `external_reference`, traducir el estado. Agregar un proveedor es agregar
un adaptador y una ruta.

## Decisiones

- **El usuario habla con el wss; el servicio no es alcanzable por usuarios.** El navegador pide el checkout
  por un comando del wss (que ya conoce el email del profe), y el wss se lo pide al servicio por la red
  privada. Lo único público del servicio es `/webhooks/*`, protegido por la firma del proveedor.
  - La superficie pública con credenciales del proveedor y escritura en la base se reduce a lo que el
    proveedor exige.
  - El rate limiting de Traefik que ya protege al wss cubre también la creación de checkouts, que gasta cuota
    de la API del proveedor.
  - El wss depende del servicio solo para crear checkouts; los planes se leen directo de Postgres, así que
    una caída del servicio no cambia el plan de nadie.
- **Los webhooks se autentican por firma.** Son llamadas de servidor a servidor: no pasan por un navegador y
  no involucran CORS.
- **Al bajar de plan no se borra nada.** Con `max` salas o más, el profe no puede crear nuevas
  (`assertPuedeCrearSala`); elige dos entre las que ya tiene para que sigan funcionando y caducan por la retención de 365 días sin uso.
  (`wss/salas/retencion.ts`). Las salas tienen planillas, encuestas y listas de estudiantes que no se
  recuperan, y un cobro fallido no justifica perderlas.
- **Los admins reciben el plan `pro`.** Es el mismo plan que el de una suscripción, con las mismas 10 salas.

## Plan para implementar Mercado Pago

1. **Verificar contra el sandbox** (ver _A verificar_): qué producto de Mercado Pago usamos, el esquema de
   `x-signature` y qué trae la notificación.
2. **Receptor** `/webhooks/mercadopago` en `server.ts`: verificar firma sobre el body crudo, insertar en
   `webhook_events`, responder 200. La idempotencia se prueba reenviando el mismo evento contra el
   `unique (proveedor, evento_id)`.
3. **Procesamiento:** consultar el estado actual a la API de Mercado Pago, traducirlo a un `estado` normalizado
   y hacer upsert en `suscripciones` (`origen='mercadopago'`, `proveedor_ref`, `evento_originador_id` solo al
   crear la fila). Marcar `procesado_en` o guardar `error`.
4. **Checkout:** comando `suscripcion:checkout` en el wss → `POST /checkout` en el servicio (token wss →
   servicio), que crea el pago con `external_reference` = email y devuelve la URL del checkout.
5. **Pantalla:** botón "Suscribirme" en la pestaña Cuenta, que redirige a esa URL. La pantalla refleja el
   plan cuando el wss lo lee de nuevo.
6. **Deploy:** una Application de Coolify con su Postgres (ver _Deploy_) y el ruteo público limitado a
   `/webhooks`.

## Deploy

Cada ambiente (producción, staging) tiene su propia Application, construida desde `suscripciones/Dockerfile`
con el contexto en la raíz del repo, y su propio Postgres gestionado por Coolify. Variables:

- `DATABASE_URL`, `PORT` (default `3030`).
- `WSS_SUSCRIPCIONES_SECRET`: el mismo valor que el wss del mismo ambiente, distinto del de los otros
  ambientes y de `WSS_TOKEN_SECRET`.
- `POLLS_ADMINS`: quién puede usar `/toggle`.

El wss del ambiente necesita `DATABASE_URL`, `SUSCRIPCIONES_URL` y el mismo `WSS_SUSCRIPCIONES_SECRET`. Sin
`DATABASE_URL`, el wss trata a todos como `gratis` sin consultar la base.

## Cosas que confunden fácil

- **El webhook avisa que algo pasó, no el estado final.** Los eventos pueden llegar repetidos o fuera de
  orden; por eso el procesamiento consulta el estado actual al proveedor en vez de confiar en el payload.
- **El redirect del navegador tras pagar no es confirmación.** Solo el webhook (verificado) cambia el plan.
- **Hay dos secretos distintos**: `WSS_TOKEN_SECRET` (Next ↔ wss) y `WSS_SUSCRIPCIONES_SECRET` (wss ↔
  servicio). Un token de uno no vale para el otro: la audiencia y el secreto difieren.
- **El botón de admin se valida en dos capas:** el wss (`suscripcion:alternar`) y el servicio (`/toggle`)
  comprueban `POLLS_ADMINS`. `puedeAlternar` en `suscripcion:estado` solo desactiva el botón.
- **Una cuenta no admin con plan `pro` sale de `bun run suscripciones:sembrar`** (`ana@fake.com` activa,
  `beto@fake.com` cancelada): un no admin no puede suscribirse desde la UI hasta tener el checkout.
- **El contenedor `suscripciones` y `bun run suscripciones:dev` usan el mismo puerto (3030).** Se corre uno
  u otro.

## A verificar antes de implementar

- **Mercado Pago:** qué producto usamos (suscripciones recurrentes o pagos únicos: las notificaciones y el
  estado a consultar cambian), esquema de firma (`x-signature`) y qué trae exactamente la notificación.
  Probar contra el sandbox con credenciales de prueba.
- **Pagos360:** si firma sus webhooks y con qué esquema. Si no firma, la autenticidad se resuelve de otra
  forma (token secreto en la URL, o confirmar siempre contra su API), lo que cambia el receptor. Leer su
  documentación antes de diseñar el adaptador.
- **Coolify:** cómo se alcanzan dos Applications por red interna, y limitar el ruteo público de Traefik al
  path `/webhooks`.

## Abierto

- **Cómo se procesa un evento fuera del request.** El servicio no tiene Redis, que es lo que usaría una cola
  (bullmq). Una opción sin dependencia nueva: procesar en el mismo proceso tras responder 200, y barrer al
  arrancar (y cada tanto) los `webhook_events` con `procesado_en` vacío. Se decide al implementar el paso 3.
