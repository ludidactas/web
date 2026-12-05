# Suscripciones

> **Estado: diseño, sin implementar.** Este documento fija el enfoque antes de escribir código. Lo marcado
> como _Abierto_ o _A verificar_ se resuelve (y se actualiza acá) durante el POC.

Un profe se suscribe pagando en un proveedor de pagos; el proveedor nos avisa por webhook; el wss
habilita el plan correspondiente. Primer proveedor: Mercado Pago (POC). Proveedor para escalar: Pagos360.

## Cómo lo vive el profe

1. Está logueado con Google y toca "Suscribirme".
2. Lo mandamos al checkout del proveedor.
3. Paga. Pasados unos segundos, su plan pasa a `pro` y puede crear más salas.
4. Si cancela o el cobro falla, al vencer su suscripción vuelve a `gratis`.

El profe nunca "valida" nada: no vuelve a una página de éxito que confirme el pago. El estado lo decide
el webhook, no el redirect del navegador.

## Cómo está construido

```
Browser ──(token del wss)──▶ checkout (crea el pago con external_reference = email de Google)
                                          │
Proveedor ──webhook──▶ suscripciones/ (VPS) ──▶ Postgres ◀── wss (getPlanDeProfe)
```

```
suscripciones/        servicio HTTP chico (Application propia en Coolify): recibe webhooks, escribe en Postgres
src/db/schema.ts      tablas de Drizzle, compartidas entre el servicio y el wss
wss/suscripciones/    consumo en el wss: `getPlanDeProfe(email)` es el único lugar que conoce los límites de cada plan
```

- **Next no toca la base.** La identidad ya viaja en el JWT que Next firma (`src/server/token_wss.ts`) con
  el email de Google; Postgres vive en la red privada del VPS junto al servicio y al wss.
- **Un servicio aparte, no una ruta del wss.** El wss hace `process.exit(1)` ante cualquier
  `unhandledRejection` (`wss/mount.ts`): un payload inesperado en el handler de un webhook tumbaría todas
  las conexiones de juego. Con servicio propio, los deploys y las caídas de cada uno son independientes.
- **El wss lee la suscripción al conectar o al crear una sala**, no la lleva en el token: el JWT dura 24 h
  y el estado de una suscripción puede cambiar antes (cancelación, vencimiento).

### Identidad: `external_reference`

El vínculo entre un pago y un profe es el `external_reference` que ponemos al crear el checkout (el email
de Google del token). El email del pagador en el proveedor no se usa para identificar: puede pagar otra
persona (la escuela, un familiar) o tener otro email.

### Tablas (borrador)

```
webhook_events   id, proveedor, evento_id, payload (jsonb), recibido_en, procesado_en, error
                 unique (proveedor, evento_id)
suscripciones    email (único), proveedor, proveedor_ref, estado, vence_en, actualizada_en
```

Estados normalizados: `activa | pendiente | vencida | cancelada`. Cada proveedor traduce los suyos a estos
en su adaptador; el resto del sistema no sabe qué proveedor cobró.

### Recepción de un webhook

El receptor es chico y se mantiene así. Invariantes, en orden:

1. Verifica la autenticidad sobre el **body crudo**, antes de parsear.
2. Inserta el evento en `webhook_events`. El `unique (proveedor, evento_id)` hace idempotente cualquier
   reintento del proveedor.
3. Responde 200.
4. Procesa fuera del request (bullmq, ya disponible en el stack): consulta el estado actual al proveedor y
   actualiza `suscripciones`.

Persistir antes de responder significa que un fallo al procesar no pierde el evento; queda con `error` y
se puede reprocesar.

### Proveedores

Una ruta por proveedor (`/webhooks/mercadopago`, `/webhooks/pagos360`), cada una con su adaptador:
verificar autenticidad, extraer `evento_id` y `external_reference`, traducir el estado. Agregar un proveedor
es agregar un adaptador y una ruta.

## Cosas que confunden fácil

- **El webhook avisa que algo pasó, no el estado final.** Los eventos pueden llegar repetidos o fuera de
  orden; por eso el paso 4 consulta el estado actual al proveedor en vez de confiar en el payload.
- **El redirect del navegador tras pagar no es confirmación.** Solo el webhook (verificado) cambia el plan.
- **`getPlanDeProfe` es síncrona hoy** (`wss/suscripciones/planes.ts`); leer de Postgres la vuelve
  asíncrona, y sus llamadores (`assertPuedeCrearSala`) la esperan.

## A verificar antes de implementar

- **Mercado Pago:** esquema de firma (`x-signature`) y qué trae exactamente la notificación. Probar contra
  el sandbox con credenciales de prueba.
- **Pagos360:** si firma sus webhooks y con qué esquema. Si no firma, la autenticidad se resuelve de otra
  forma (token secreto en la URL, o confirmar siempre contra su API), lo que cambia el receptor. Leer su
  documentación antes de diseñar el adaptador.

## Abierto

- **Quién crea el checkout.** (a) Un route handler de Next con la sesión: pone las credenciales del
  proveedor en Vercel. (b) El servicio de suscripciones, que recibe el mismo token del wss y lo verifica:
  las credenciales quedan en el VPS y Next no participa. Se inclina por (b).
- **Cache de plan en Redis** para no consultar Postgres en cada conexión. Con decenas de salas no hace
  falta; se decide si la latencia o la carga lo piden.
- **Qué pasa con las salas existentes al bajar de plan** (profe con más salas que el máximo de `gratis`).
