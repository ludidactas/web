# AGENTS.md

Criterio de trabajo y de review destilado de sesiones reales en este repo. No es un manual genérico:
cada punto salió de algo concreto que pasó acá. Se actualiza a medida que aparecen nuevos patrones —
no es un documento que se escribe una vez y se congela.

## Comentarios y documentación

- **Describir el qué actual, nunca la historia del cambio.** Nada de "en vez de", "antes hacía",
  "ahora usamos", "ya no". Tampoco negaciones tipo "esto no es X" o "no hay línea nítida entre A y B"
  que solo tienen sentido contrastando con una alternativa descartada — si hace falta explicar una
  decisión de diseño, se explica el requisito que cumple hoy, no contra qué se comparó.
  - Excepción real: una negación vale cuando es una trampa concreta para quien llama (ej. "esta
    función cancela el timer local, no toca redis" cuando existe una contraparte con nombre parecido
    que sí lo hace). Tiene que ser puntual, exacta y necesaria — no una salida fácil para no pensar la
    frase en positivo.
  - Esto aplica también a READMEs de feature, no solo a comentarios de código. Una sección "por qué
    elegimos X" describe el requisito y cómo X lo resuelve, no la implementación anterior que se dejó
    atrás.
- **Lo mínimo de mayor valor: una línea por defecto.** Un comentario de varias líneas se gana su lugar
  si previene una trampa o fija un invariante que el código no muestra (el orden en que hay que llamar
  algo, qué rompe si se saca un wrapper). No se comenta lo que ya dicen el nombre o el tipo: un docstring
  "Eventos de encuestas del profe" sobre `EventosPollsProfe` sobra.
- **Cada cosa se explica en una sola capa, y las demás apuntan.**
  - _Doc de feature o `docs/`:_ el diseño, el porqué y los gotchas ("cosas que confunden fácil").
  - _Docstring:_ qué hace la función y qué garantiza a quien la llama.
  - _Comentario en línea:_ por qué esa línea es así.
  - Si el detalle ya vive en el doc, el código dice una frase y remite a él ("ver
    `docs/contrato-wss.md`"), en vez de repetirlo en cada archivo que toca el tema. Si se actualiza uno
    y los demás repiten, se desincronizan.
- **Lo que previene o mitiga algo se dice en afirmativo y con su consecuencia.** "Con el wrapper, un
  throw no tira el proceso" orienta más que un párrafo sobre cómo falla sin él.
- **Si un comentario tiene que justificar por qué algo sigue ahí sin usarse, probablemente sobra el
  código.** Un tipo o una función sin llamadores se borra, o se anota como tarea en el proyecto de
  GitHub, no se deja explicado en el código.
- **Un README por feature no calca el formato de otro.** El de un feature con capas paralelas e
  independientes (reglas de un juego, por ejemplo) no le queda bien a un pipeline lineal con estado
  (una máquina de estados tipo apertura/cierre de clase). Antes de escribir, preguntarse qué forma
  cuenta mejor ESTE feature: capas con regla de dependencia, pipeline paso a paso, o una narrativa de
  "cómo lo vive el usuario" seguida de "cómo está construido". El árbol de archivos y una sección de
  gotchas ("cosas que confunden fácil") sirven casi siempre; el resto se adapta.
- **Documentar los límites conocidos y aceptados a propósito**, con la razón por la que no se
  cierran (ventana de tiempo insignificante, costo de arreglarlo no justifica el riesgo real). Si no
  se escribe, un review futuro lo va a "encontrar" y alguien va a gastar tiempo evaluando algo que ya
  se evaluó.

## Antes de integrar una librería externa

- **Correr un script de prueba contra casos conocidos antes de confiar en tipos o documentación.**
  No alcanza con que compile. Ejemplos reales de esta sesión: bullmq no arma su propia conexión a
  partir de `{host, port}` en este runtime (ESM/bun) — hace falta pasarle una instancia de `ioredis`
  ya construida, algo que ningún tipo de TypeScript iba a avisar. `job.remove()` tira si el job ya
  está activo. Agregar un job con un `jobId` que ya existe no falla ni lo reemplaza, silenciosamente
  no-opea. Ninguna de estas tres cosas se sabía de antemano — se encontraron ejecutando scripts
  chicos contra redis real.
- **Verificar la interacción entre herramientas, no solo cada una por separado.** Mezclar
  `setSystemTime` (bun:test) con bullmq real rompe todo: bullmq calcula el vencimiento de un job
  demorado con `Date.now()` en el momento de agendarlo, así que con el reloj mockeado un delay de 20'
  resuelve a un timestamp del pasado, y CUALQUIER Worker vivo conectado a ese redis —el del propio
  proceso de test, o un proceso de desarrollo corriendo en paralelo sin relación con el test— lo toma
  casi al instante. Esto causó una evaluación duplicada real en un test que llevaba rato pasando: la
  causa no estaba en el código de producción, estaba en cómo el test montaba su escenario.
- **Antes de "arreglar" un bug sospechoso, reproducirlo con un script mínimo.** Confirmar la hipótesis
  con evidencia (un log, un assert que falla de la manera esperada) antes de tocar el código de
  producción. Un output crudo de un tool de review automatizado (o una sospecha propia) es un punto de
  partida, no un hecho — se verifica contra el código real, línea por línea, antes de reportarlo o
  arreglarlo.

## Simplicidad — en las dos direcciones

- **Reemplazar un mecanismo armado a mano por una herramienta hecha para el problema, cuando el
  problema ya está resuelto en la industria.** Timers locales + reconciliación manual al bootear +
  un sorted set propio para sobrevivir un restart era más código y más superficie de bugs que una cola
  de jobs con delay sobre redis (bullmq) — que ya trae eso resuelto y testeado.
- **Pero no agregar una capa nueva solo porque "se siente más robusto".** Se descartó reemplazar los
  timers por polling periódico: agregaba una capa (el poll loop) sin necesidad real dado el volumen
  (decenas de salas, no miles). La pregunta de corte: ¿el problema real justifica la complejidad de la
  solución, o es sobre-ingeniería para un caso que no va a pasar a esta escala?

## Invariantes y validación

- **Encerrar el mismo invariante en todas las capas que puedan violarlo**, no solo en una. Un límite
  que solo vive en el schema del server no protege contra un valor que nunca llegó a mandarse porque
  el input del FE ya lo rechazó visualmente — pero un límite que solo vive en el FE no protege contra
  quien pega directo al server. Van los dos, y valen tests de cada capa por separado.

## Arquitectura: Next, WSS y estado en el cliente

- **La lógica de tiempo real vive en el wss.** Las Server Actions corren en la instancia de Next, y los
  sockets y su estado viven en el wss: una action no ve las conexiones, y además el viaje por EEUU suma
  latencia a una clase que se da en Rosario. Todo lo que necesita las conexiones va por socket.io, declarado
  en el contrato (`docs/contrato-wss.md`).
- **Un comando que espera resultado es un ack; el estado compartido es un evento.** Un comando (pido algo
  y espero un resultado puntual) se declara con `comandoAck` y el cliente usa `cmd.pedir`, con envelope
  `Ack<T> = { ok, data } | { ok, error }` (ej. `sala:crear` responde `{ idSala }`). El estado que el
  server empuja y varios observan va como evento/broadcast (ej. `salas:lista` a la room `profe:${email}`,
  que refresca todas las pestañas del profe). Si el emit espera respuesta, es un ack.
- **Un hecho que el cliente puede enterarse por dos vías termina en la misma pieza de estado.** Las dos
  vías son el evento en vivo que empuja el server con la pestaña abierta y la consulta de reconciliación al
  conectar o refrescar (ej. "¿tengo algo pendiente?"). Con una sola pieza de estado, la UI depende de qué
  dice el dato y no de cómo llegó; si no, se rompe cuando alguien refresca en el momento justo.
- **Los stores de zustand son singletons por pestaña y sobreviven a la navegación entre rutas.** Un store
  que guarda estado ligado a la entidad activa (ej. la config de la sala abierta) se limpia en el teardown
  de la conexión o la página; así la ruta siguiente no lee el valor de la anterior antes de que llegue el
  fresco.

## Verificación de cambios de UI

- **Los cambios de FE se verifican en un navegador real, no solo leyendo el JSX.** Un bug de "input
  numérico controlado por React muestra dígitos viejos" (`0137` al tipear `137`) solo apareció al
  mirar una captura de pantalla real — la lectura del código no lo iba a mostrar. Usar Playwright
  (`chromium`, headless) contra una ruta de preview temporal cuando el componente necesita props que
  no son triviales de alcanzar por el flujo normal de la app (auth, sala real, etc.) — se crea, se
  usa, se borra en la misma sesión, nunca se commitea.
- **Repetir la verificación después de cada fix relevante**, no confiar en que "debería funcionar
  ahora" — el fix del input numérico en sí introdujo un caso nuevo a verificar (campo vacío, borde
  rojo, mensaje de error) que también se chequeó con captura real antes de dar por cerrado.

## Al revisar un PR/diff

- **Mirar desde varios ángulos por separado** (correctness, reuse/simplificación, eficiencia/altitud,
  convenciones del repo) en vez de un solo pase genérico — cada ángulo encuentra cosas que los otros
  no, y combinarlos en una sola pasada diluye la atención en cualquiera de ellos.
- **Verificar cada finding contra el código real antes de reportarlo o arreglarlo.** Un review
  (automatizado o no) puede alucinar líneas, malinterpretar el orden de ejecución, o describir una raza
  que en la práctica no es alcanzable. Cada hallazgo se lee en el archivo real, y cuando hace falta se
  confirma con un script (ver "antes de integrar una librería externa").
- **Separar lo que se arregla de lo que se documenta como aceptado.** No todo hallazgo real amerita un
  fix — una ventana de milisegundos que requiere una coincidencia de timing extrema no vale la
  complejidad de una transacción redis. Pero si no se arregla, se anota en el README como límite
  conocido, con la razón — no se descarta en silencio.

## Limpieza

- Scripts de verificación descartables van al scratchpad de la sesión, o se crean y se borran en el
  mismo turno si tienen que vivir dentro del repo (rutas de preview, tests de debug) — nunca quedan en
  el working tree al terminar.
- `next build` (y por lo tanto `bun e2e`) reescribe `tsconfig.json` agregando `.next-e2e/types`: ese cambio
  se descarta con `git checkout tsconfig.json` antes de commitear.
- Antes de reportar una tarea como terminada: `git status` limpio de esos residuos, suite de tests
  corrida más de una vez si algo tocó concurrencia/estado compartido (una sola corrida en verde no
  descarta un flake real — ver el bug de evaluación duplicada, que solo aparecía en algunos runs hasta
  que se aisló la causa).
