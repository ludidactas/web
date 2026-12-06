# Ludidactas

Plataforma web de Ludidactas.

Software artesanal para respaldar y potenciar el desempeño digital docente.

## Arquitectura

Guía corta para orientarse en la estructura de la app.

## Servicios

Next y el wss son los dos procesos principales; alrededor viven Postgres, el servicio de suscripciones y, solo en desarrollo, un IdP falso.

```mermaid
flowchart LR
  B[Navegador]
  subgraph Vercel
    N["Next · src/"]
  end
  subgraph VPS["VPS · Coolify"]
    W["wss · wss/"]
    S["suscripciones · suscripciones/"]
    R[(Redis)]
    P[(Postgres)]
  end
  G["Google (prod)"]
  I["IdP falso (solo dev)"]
  MP[Proveedor de pagos]
  B -- "páginas" --> N
  B -- "socket.io" --> W
  N -- "login OIDC" --> G
  N -. "login OIDC en dev" .-> I
  W --> R
  W -- "lee el plan" --> P
  W -- "red privada" --> S
  S --> P
  MP -- "webhook" --> S
```

| Servicio      | Carpeta              | Dónde corre                           | Qué hace                                                                                         | Datos                                  |
| ------------- | -------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------- |
| Next          | `src/`               | Vercel                                | UI, login (next-auth) y firma del token con el que el navegador se autentica en el wss           | ninguno                                |
| wss           | `wss/`, `wss-cli/`   | Coolify, una Application por ambiente | Tiempo real: salas, encuestas, Go, asistencia. Decide el plan del profe y el límite de sus salas | Redis (uno por ambiente); lee Postgres |
| suscripciones | `suscripciones/`     | Coolify, una Application por ambiente | Recibe los webhooks de los proveedores de pago y mantiene las suscripciones; crea los checkouts  | Postgres                               |
| IdP falso     | `scripts/idp-dev.ts` | solo desarrollo (compose o `idp:dev`) | Proveedor OIDC local que reemplaza a Google                                                      | ninguno                                |

Cada servicio con diseño propio lo documenta en su carpeta: [suscripciones](suscripciones/README.md), [salas](wss/salas/README.md).

### Next y WSS

La app Next (`src/`) y el server de tiempo real (`wss/`) corren en **instancias distintas** (en dev, Next con `bun dev` y el wss en docker compose o con `wss:dev`; en prod, dos deploys). Cada una tiene su propia memoria y su propio estado; las conexiones socket viven en el wss.

Toda interacción de tiempo real pasa por `socket.io`. El server (`wss/`) y el cliente (`wss-cli/`) son espejos: por cada handler de server hay uno de cliente, y los mensajes entre ambos se declaran en un contrato ([docs/contrato-wss.md](docs/contrato-wss.md)).

## Autenticación (next-auth + IdP falso en dev)

El login lo maneja next-auth en `src/app/auth.ts`. La sesión es un JWT (stateless): no hay tabla de sesiones, el token _es_ la sesión. El WSS es un proceso aparte y no comparte esa sesión: valida su propio token (`wss/middleware/auth.ts`).

El provider cambia según el entorno, pero el flujo es el mismo:

- **Prod** → Google.
- **Dev** → un **IdP OIDC falso** local, en `scripts/idp-dev.ts`: lo levanta el servicio `idp` de `docker compose` (puerto 3006) o `npm run idp:dev`. Existe porque Google rechaza IPs de LAN, lo que impide probar el login real desde el celular. El IdP falso corre el flujo OIDC **completo y real** (la misma ruta de next-auth que usa Google en prod), pero acepta LAN y no requiere registrar ninguna app.

En dev, el login del profe y el del estudiante muestran un **selector de cuentas** del IdP, para ver la app como cada una:

| Cuenta                | Para qué                                                                                |
| --------------------- | --------------------------------------------------------------------------------------- |
| `profe.test@fake.com` | La cuenta por defecto: la usan los tests y `idp:check`.                                 |
| `admin.test@fake.com` | Admin del wss y de suscripciones, porque `.env.development` la trae en `POLLS_ADMINS`.  |
| `ana@fake.com`        | Con `bun run suscripciones:sembrar`, profe con suscripción `activa` (plan `pro`).       |
| `beto@fake.com`       | Con `bun run suscripciones:sembrar`, profe con suscripción `cancelada` (plan `gratis`). |
| `caro@fake.com`       | Sin suscripción.                                                                        |

Un `POLLS_ADMINS` en `.env.local` pisa al de `.env.development`: si lo definís, incluí ahí `admin.test@fake.com` para seguir usando esa cuenta de admin.

Además, solo en dev, hay un provider de credenciales (`credencialesMock`) que fabrica una sesión sin pasar por OIDC; lo usa `loginFake` para los e2e que solo necesitan estar logueados.

**`IDP_HOST`** e **`IDP_PUERTO`** (default `3006`): los leen dos procesos que deben coincidir — el IdP falso, que los usa como issuer, y la app (`auth.ts`), que arma el `issuer` que espera del provider. `IDP_HOST` es `localhost` en `.env.development`. Para probar por LAN (celular), pisarlo con la IP de la máquina en **ambos** procesos: el contenedor `idp` lee `.env.development` (cambiar ahí `IDP_HOST`, o correr `IDP_HOST=192.168.x.x npm run idp:dev` con el contenedor apagado) y Next con `IDP_HOST=192.168.x.x npm run expose`.

Cómo se verifica el login:

- `tests/idp-login.spec.ts` — e2e que atraviesa el flujo OIDC completo vía el botón real (levanta su propio IdP, es autocontenido).
- `npm run idp:check` (`scripts/check-idp-login.ts`) — chequeo manual standalone sin Playwright; requiere `npm run dev` + `npm run idp:dev` corriendo.

## Setup

Requisitos: [bun](https://bun.sh) y Docker.

1. `bun i`
2. Crear `.env.local` (ignorado por git) con el secreto de sesión de Next: `NEXTAUTH_SECRET=$(openssl rand -base64 32)`. El resto de las variables de desarrollo (secretos de los JWT, `POLLS_ADMINS`, `DATABASE_URL`, `IDP_HOST`...) ya están en `.env.development`, que se versiona; `.env.local` las pisa si hace falta.
3. `docker compose up --build -d` levanta Redis, Postgres, el wss (`:3005`), suscripciones (`:3030`, migra la base al arrancar) y el IdP falso (`:3006`).
4. `bun dev` levanta Next en `:3000`.
5. Entrar a `/login` y elegir una cuenta del IdP (ver **Autenticación**).

Docker compose es solo para desarrollo; en producción cada servicio es una Application de Coolify (ver **Deploy y ambientes**).

- Ver logs: `docker compose logs -f wss` (o `suscripciones`, `idp`).
- Apagar todo: `docker compose down`. Redis es efímero a propósito; los datos de Postgres viven en un volumen que `down` no borra (`down -v` sí).
- Los contenedores no tienen hot-reload: después de tocar `wss/`, `suscripciones/` o `scripts/idp-dev.ts`, `docker compose up --build -d` de nuevo (el IdP monta el repo, así que solo necesita `docker compose restart idp`).
- **Con hot-reload:** dejar solo `docker compose up -d redis postgres` y correr el servicio a mano: `bun run wss:dev`, `bun run suscripciones:dev`, `bun run idp:dev`. Un servicio corriendo a mano y su contenedor usan el mismo puerto: se corre uno u otro.
- Datos de prueba de suscripciones: `bun run suscripciones:sembrar`.
- Los tests e2e se corren con `bun/npm e2e`. Playwright levanta su propio stack (redis `:4379`, wss `:4005`, IdP `:4006`, Next `:4000` con un build de e2e en `.next-e2e/`), así que no usa ni toca el entorno de desarrollo y convive con `idp:dev`.
- Cada corrida buildea Next con su propio directorio de salida (`.next-e2e/`).
- Los tests unitarios y de integración (`bun run test`, `bun run test:integracion`) usan un redis aparte en el puerto 6395 (`REDIS_PORT` en `.env.test`): `redis-server --port 6395`

### Variables de entorno

Lista completa. "Runtime" lee la variable en el proceso del server; "build-time" queda inlineado en el bundle del browser al buildear Next, así que un cambio requiere rebuild/redeploy, no solo reiniciar. En desarrollo los valores no secretos viven en `.env.development`; los secretos propios (y lo que quieras pisar) van en `.env.local`.

| Variable                                                          | Quién la lee                                                                                      | Cuándo         | Para qué                                                                                                                                                                                                      |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WSS_TOKEN_SECRET`                                                | Next (`src/server/token_wss.ts`, firma) y wss (`wss/middleware/auth.ts`, verifica)                | runtime        | Secret del JWT de corta vida que autentica el socket contra el wss. Valor distinto del secreto de sesión (`NEXTAUTH_SECRET`/`AUTH_SECRET`). Obligatoria: sin valor, el wss no arranca y el token no se firma. |
| `WSS_SUSCRIPCIONES_SECRET`                                        | wss (`wss/suscripciones/cliente.ts`, firma) y suscripciones (`suscripciones/server.ts`, verifica) | runtime        | Secret del JWT de 1 minuto entre el wss y el servicio de suscripciones. Distinto de `WSS_TOKEN_SECRET`; mismo valor en el wss y el servicio de un ambiente. Obligatoria en el servicio.                       |
| `SUSCRIPCIONES_URL`                                               | wss (`wss/suscripciones/cliente.ts`)                                                              | runtime        | Dónde el wss alcanza al servicio de suscripciones. En compose, `http://suscripciones:3030`.                                                                                                                   |
| `DATABASE_URL`                                                    | suscripciones (`db/`, `migrar.ts`, drizzle-kit) y wss (`wss/suscripciones/`)                      | runtime        | Postgres de suscripciones. Sin ella el wss trata a todos como plan `gratis` sin consultar la base; el servicio no arranca.                                                                                    |
| `NEXTAUTH_SECRET` / `AUTH_SECRET`                                 | Next, internamente (Auth.js)                                                                      | runtime        | Firma la cookie de sesión del navegador. `AUTH_SECRET` es el nombre nuevo de Auth.js v5; si no está seteado, cae a `NEXTAUTH_SECRET`. No lo usa el wss.                                                       |
| `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET`                           | Next (`src/server/google/cliente.ts`, provider de login y cliente de Drive)                       | runtime        | Credenciales de la app OAuth de Google.                                                                                                                                                                       |
| `POLLS_ADMINS`                                                    | wss (`wss/middleware/auth.ts`) y suscripciones (`suscripciones/server.ts`)                        | runtime        | Emails con rol admin, separados por coma. Los admins tienen plan `pro` y pueden usar `/toggle` de suscripciones.                                                                                              |
| `NEXT_PUBLIC_HOST`                                                | wss (`wss/salas/app.ts`), pese al nombre                                                          | runtime        | Host que se antepone al armar el `link` de una sala nueva (queda guardado en Redis al crearla, no se recalcula después).                                                                                      |
| `NEXT_PUBLIC_ENCUESTA_HOST`                                       | Next, client-side (`wss-cli/utils-socket-wss.ts`)                                                 | **build-time** | Host del wss al que se conecta el cliente de socket.io desde el browser.                                                                                                                                      |
| `IDP_HOST` / `IDP_PUERTO`                                         | Next (`src/app/auth.ts`) + `scripts/idp-dev.ts`; `IDP_PUERTO` también Playwright                  | runtime        | Issuer del IdP falso de desarrollo (`IDP_PUERTO`, default `3006`). Ver sección **Autenticación** (login por LAN).                                                                                             |
| `APP_HOST`                                                        | `scripts/check-idp-login.ts`                                                                      | runtime        | Solo para el chequeo manual de login, no para correr la app.                                                                                                                                                  |
| `REDIS_HOST` / `REDIS_PORT` / `REDIS_USERNAME` / `REDIS_PASSWORD` | wss (`wss/redis.ts`)                                                                              | runtime        | Conexión a Redis. Host/puerto por default apuntan a `127.0.0.1:6379` (sin auth) si no están seteadas — para local alcanza con tener un Redis corriendo ahí, no hace falta setear nada.                        |
| `PORT`                                                            | wss (`wss/server.ts`) y suscripciones (`suscripciones/server.ts`)                                 | runtime        | Puerto del server: `3005` en el wss, `3030` en suscripciones (defaults).                                                                                                                                      |

### Postgres (Drizzle)

Postgres 18 corre en `docker compose` con datos persistentes en un volumen. Queda en `localhost:5433` y `.env.development` ya trae el `DATABASE_URL` correspondiente. Hoy guarda solo las suscripciones; el diseño está en [suscripciones/README.md](suscripciones/README.md).

- Levantar solo la DB: `docker compose up -d postgres`
- Schema en `suscripciones/db/schema.ts`; migraciones SQL en `suscripciones/drizzle/` (se versionan)
- Generar una migración tras tocar el schema: `bun run db:generate`
- Aplicarla desde el host: `bun run db:migrate` (usa `DATABASE_URL` del entorno si está seteada, si no la de `.env.development`). El contenedor de suscripciones las aplica solo al arrancar.
- Explorar datos: `bun run db:studio`

## Datos personales y retención

- **Sesiones:** el wss no guarda IP ni User-Agent. El `userId` de un usuario público es `publico-<aleatorio>`.
- **DNI en el navegador del estudiante:** `wss-cli/dni-guardado.ts` lo guarda en `localStorage` con vencimiento a 24 h desde que se guarda (leerlo no lo renueva) y borra los vencidos al entrar a una sala.
- **Salas:** `wss/salas/retencion.ts` corre un barrido diario (bullmq) que borra con `Salas.eliminar`, planilla de asistencia incluida, las salas con más de 365 días sin uso. Cuenta como uso crear la sala, que un estudiante ingrese y que el profe la abra. A las salas sin fecha de actividad el primer barrido les pone la fecha de ese día, así que desplegar no borra nada.
- **Límites aceptados:**
  - Una sala usada solo por encuestas o votos, sin ingresos nuevos ni que el profe la reabra, vence a los 365 días.
  - Si el profe abre la sala entre que el barrido lee su actividad y la borra, la sala se borra igual; la ventana es de milisegundos.
  - Cada instancia del wss corre su propio Worker contra el mismo Redis; un wss de desarrollo conectado a un Redis compartido también barre.
  - Los DNI guardados antes del vencimiento a 24 h se descartan y el estudiante los escribe de nuevo una vez.

## Deploy y ambientes

**Next (`src/`)** se deploya en Vercel:

- Producción: rama `main`, en `ludidactas.com`.
- Staging: rama `staging`, con preview permanente en `staging.ludidactas.com`.

**WSS (`wss/`)** se deploya en un VPS que corre [Coolify](https://coolify.io) (PaaS self-hosted), con panel en `https://deploy.ludidactas.com`. Coolify gestiona ahí los containers Docker del wss, sus Redis, y el proxy reverso (Traefik) que expone todo con TLS automático (Let's Encrypt) — todo el tráfico entra por Traefik, que rutea por dominio a cada servicio y renueva los certificados solo.

El wss corre como dos Applications de Coolify independientes, ambas construidas desde el mismo `wss/Dockerfile`, cada una con su propio Redis (también gestionado por Coolify) y sus propias variables de entorno — nada se comparte entre ambientes, así una prueba de estrés deliberada en staging no puede afectar producción:

| Environment | Branch    | Dominio                      | Redis              |
| ----------- | --------- | ---------------------------- | ------------------ |
| Producción  | `main`    | `ws.ludidactas.com`          | `redis-production` |
| Staging     | `staging` | `wss.staging.ludidactas.com` | `redis-staging`    |

Cada Application del wss tiene seteadas sus propias `PORT`, `REDIS_HOST`/`REDIS_PORT`/`REDIS_USERNAME`/`REDIS_PASSWORD`, `DATABASE_URL`, `SUSCRIPCIONES_URL`, `WSS_SUSCRIPCIONES_SECRET` y los secrets de auth (mismos nombres que en local, ver la tabla de variables de entorno) — con valores independientes por ambiente.

**Suscripciones (`suscripciones/`)** corre como una Application más de Coolify por ambiente, construida desde `suscripciones/Dockerfile`, con su propio Postgres gestionado por Coolify; aplica sus migraciones al arrancar. Variables y ruteo: [suscripciones/README.md](suscripciones/README.md#deploy).

Todas las Applications tienen auto-deploy activado (`Deploy on push` vía webhook): un push a `main` o a `staging` redeploya sola la Application correspondiente, sin acción manual en Coolify.
