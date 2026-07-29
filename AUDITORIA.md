# Auditoría del Sistema de Reserva de Restaurante

Fecha: 2026-07-29
Alcance revisado: `backend/models`, `backend/controller`, `backend/routes`, `backend/middlewares`, `backend/config`, `backend/consumers`, `backend/sockets`, `database/schema.sql`, `frontend/cliente/src`, `frontend/dashboard`, `docker-compose.yml`.

Todo lo que sigue está basado en lectura directa del código, no en suposiciones. Cada hallazgo referencia archivo y línea.

---

## Estado de las correcciones (actualizado 2026-07-29)

Tras esta auditoría se implementaron todos los "Quick wins" y las mejoras estructurales de seguridad/calidad/consistencia (se dejaron fuera, a propósito, las features de negocio nuevas: reservas a fecha futura, capacidad vs. número de personas, menú — ver Parte 2). Verificado con el backend corriendo de verdad contra MySQL y MongoDB reales (no solo lectura de código).

**Backend — corregido:**
- 🔒 `role` agregado al modelo `Usuario` (`cliente`/`admin`) y propagado en el JWT (login, registro, callback de Google).
- 🔒 Nuevo middleware `backend/middlewares/roleMiddleware.js` (`requireRole('admin')`).
- 🔒 `facturas.routes.js`, `mesas.routes.js`, `dashboard.routes.js`, `eventos.routes.js` ahora exigen JWT; las rutas de admin (`/admin/pendientes`, `/admin/liberar-todas`, `/admin/confirmar-pago`, `/api/dashboard`, `/api/eventos`) exigen además `role: 'admin'`.
- 🔒 Inyección SQL corregida en `eventoController.js` y `dashboardController.js` (fecha ahora parametrizada y validada con regex).
- 🔒 Inyección NoSQL cerrada en `authController.js` (se valida que `correo`/`contrasenia` sean strings; `correo` además debe tener formato de email válido).
- 🔒 XSS almacenado corregido: `pendingReservas.js` ahora escapa todo el HTML dinámico.
- 🔒 Eliminado el endpoint `POST /api/facturas` (`generarFactura`): no lo usaba ningún frontend y permitía que el cliente dictara el `subtotal` de su propia factura.
- 🔒 `.env.example`: `JWT_SECRET` ya no trae un valor real y débil, sino un placeholder con instrucciones para generar uno seguro.
- 🐛 `crearReserva` ahora valida que la mesa exista antes de reservarla (evita reservas fantasma en Mongo sin contraparte en MySQL).
- 🐛 `finalizarReserva` rechaza (400) reservas ya finalizadas/canceladas en vez de re-procesarlas en silencio.
- 🧹 Lógica duplicada extraída a `backend/services/reservaResolver.js` (resolución de reserva por id de Mongo o MySQL) y `backend/services/facturacion.js` (cálculo de IVA/totales, antes triplicado).
- 🧹 Logging con Winston unificado en `mesaController.js`, `dashboardController.js`, `eventoController.js` y `facturaController.js` (antes solo `reservaController.js` lo usaba de forma consistente).
- 🧹 Eliminado `test_register.js` (script suelto, no referenciado por la app).
- ➕ Nuevo script `backend/scripts/reconciliar.js` (`npm run reconciliar`, o `npm run reconciliar -- --fix` para aplicar correcciones) que detecta y opcionalmente repara diferencias entre `reservas` (MySQL) y la colección `Reserva` (Mongo).

**Frontend — corregido:**
- `frontend/dashboard/js/metrics.js`: todas las llamadas a `/api/dashboard`, `/api/mesas` y `/api/eventos` ahora envían el JWT (antes iban sin `Authorization`, lo que habría roto el dashboard al proteger esas rutas).
- `frontend/dashboard/js/pendingReservas.js`: `confirmarPago` ahora envía `Authorization` (antes no lo hacía, y era la ruta más sensible — confirmaba pagos). Además todo el HTML dinámico se escapa (corrige el XSS).
- `frontend/cliente/src/App.jsx` y `Auth.jsx`: sin cambios, ya enviaban el token correctamente.

**Acción manual pendiente para ti:** como ahora existe el concepto de rol, tu cuenta actual (y cualquiera existente) quedó como `cliente` por defecto. Para usar el dashboard de administración necesitas promover una cuenta a `admin` directamente en MongoDB, por ejemplo:
```js
// mongosh restaurante_auth
db.usuarios.updateOne({ correo: "tu_correo@ejemplo.com" }, { $set: { role: "admin" } })
```
Luego vuelve a iniciar sesión (el JWT viejo no tiene el rol nuevo) y pega ese token en el campo "Token JWT Administrativo" del dashboard.

**Deliberadamente fuera de esta pasada** (quedan documentados abajo, en la Parte 3, por si se quieren abordar después): reservas a fecha/hora futura, validación de capacidad vs. número de personas, distinción de no-show, propinas, rate limiting en login, suite de tests automatizados, módulo de menú/pedidos.

---

## Segunda pasada: UX/UI y navegación por rol (2026-07-29)

Motivada por: "no accedo como admin, solo busco esa ruta y ya puedo verlo", y por la falta de identidad visual coherente entre las 3 pantallas (login, app de cliente, dashboard admin).

**Bug funcional corregido — flujo "pedir cuenta" del cliente vs. "confirmar pago" del admin:**
Antes, el botón "Finalizar Consumo y Pedir Cuenta" del cliente marcaba la reserva como `finalizada` de inmediato y liberaba la mesa, lo que la hacía desaparecer de la cola de "pendientes" del admin (que filtraba `estado: 'pendiente'`) antes de que se pudiera cobrar — `confirmarPagoAdmin` la rechazaba con "la reserva ya fue finalizada". Además `confirmarPagoAdmin` dejaba la reserva en estado `confirmada` (no `finalizada`) y nunca avisaba por WebSocket que la mesa quedaba libre, así que ni siquiera cobrando por el camino "admin cobra directo" se liberaba la mesa en pantalla.

Se introdujo un estado intermedio real, `por_cobrar` (`database/schema.sql`, `database/migrations/001_estado_por_cobrar.sql`, `backend/models/mongo/Reserva.js`):
- El cliente pide la cuenta → la reserva pasa a `por_cobrar`. La mesa **no se libera** (nadie más se puede sentar) pero cambia de apariencia a "esperando cobro" (`mesa-por-cobrar` vía WebSocket).
- La cola de admin (`GET /api/reservas/admin/pendientes`) ahora incluye `pendiente` y `por_cobrar`, con badge distinto para cada una.
- `confirmarPagoAdmin` acepta ambos estados, marca `finalizada` (antes dejaba `confirmada` por error) y ahora sí emite `mesa-liberada`.
- `Mesa.js` y el chequeo de disponibilidad al crear una reserva tratan `por_cobrar` como mesa ocupada (antes solo `pendiente`/`confirmada`).
- El KPI "mesas ocupadas" del dashboard (`dashboardController.js`) también se corrigió para contar `por_cobrar` (se nos había pasado en la primera pasada de este cambio y quedó atrapado por el smoke test).

**Roles y navegación:**
- `frontend/cliente/src/App.jsx`: si el usuario logueado tiene `role: 'admin'`, se le redirige automáticamente a `/admin/` (tanto en login tradicional como en el callback de Google — el rol se lee del propio JWT, ya no hace falta pasarlo en la URL).
- `frontend/dashboard/admin.html` + nuevo `frontend/dashboard/js/adminAuth.js`: se reemplazó el campo "pegar JWT a mano" por un login real (mismo endpoint `/api/auth/login`). Si la cuenta no es admin, muestra "Esta cuenta no tiene permisos de administrador". Como cliente y dashboard comparten origen (NGINX) y `localStorage`, si ya iniciaste sesión como admin en `/`, `/admin/` te reconoce sin pedir nada de nuevo. Se agregó botón "Cerrar sesión" y link "← Volver a la app de reservas" en ambas direcciones.
- Si el token expira o dejó de tener rol admin, cualquier llamada del dashboard que reciba 401/403 dispara un evento que regresa a la pantalla de login con un mensaje claro (antes el dashboard se quedaba mostrando ceros en silencio).

**Identidad visual unificada:** `Auth.css` y `frontend/dashboard/css/dashboard.css` se reescribieron sobre la misma paleta dorado/navy de `App.css` (antes eran 3 esquemas de color distintos: blanco/rojo/verde, dorado/navy, y teal/naranja).

**Pulido adicional:**
- Ícono de Google reemplazado (antes cargaba una imagen externa desde Wikipedia) por un SVG inline en `Auth.jsx`.
- `alert()`/ejecución directa reemplazados por un sistema de toasts (`frontend/dashboard/js/toast.js`) y un modal de confirmación real antes de "Liberar todas las mesas" (antes era una sola acción sin ninguna confirmación).
- Estilos inline de `pendingReservas.js` movidos a clases CSS.
- Loading skeleton mientras carga el plano de mesas en `App.jsx`.
- Se corrigieron 3 problemas de lint pre-existentes en `App.jsx` no introducidos en esta pasada pero descubiertos al tocar el archivo: un `useEffect` que se llamaba condicionalmente (violación real de las Rules of Hooks — el `return <Auth/>` temprano saltaba por encima de un efecto más abajo) y dos variables de estado (`setToken`/`setUsuario`) declaradas pero nunca usadas.

**Verificado:** build de producción (`vite build`) y `eslint` limpios; flujo completo probado en vivo contra MySQL/MongoDB reales vía curl (pedir cuenta → mesa queda `por_cobrar` sin liberarse → aparece en cola admin → admin confirma pago → mesa se libera → KPI de ocupación correcto).

**Acción manual pendiente si ya tenías una base de datos MySQL corriendo:** ejecuta la migración `database/migrations/001_estado_por_cobrar.sql` (en instalaciones nuevas ya viene en `schema.sql`).

---

## PARTE 1 — Auditoría técnica

### 1. Seguridad

#### 1.1 Contraseñas
✅ Correcto. `backend/controller/authController.js:15` usa `bcrypt.hash(contrasenia, 10)` en el registro y `bcrypt.compare` en el login (línea 35). No hay contraseñas en texto plano ni hashes propios.

#### 1.2 Inyección SQL — 🔴 CRÍTICO, confirmado
La inmensa mayoría de las queries usan placeholders (`?`) correctamente vía `mysql2` (ver `backend/models/Reserva.js`, `Mesa.js`, `Factura.js`, `Evento.js`). Pero **dos controladores concatenan un parámetro de query string directamente dentro del SQL**:

- `backend/controller/eventoController.js:6-10`
  ```js
  const targetDate = dateParam ? `'${dateParam}'` : 'CURDATE()';
  const [eventos] = await db.query(`SELECT * FROM eventos WHERE DATE(fecha_evento) = ${targetDate} ...`);
  ```
- `backend/controller/dashboardController.js:6-24` — el mismo patrón se repite 3 veces (`ingresosTodayResult`, `reservasHoy`, `eventosTodayResult`).

`req.query.date` llega sin ningún filtro. Un `GET /api/eventos?date=2025-01-01' OR '1'='1` o un `UNION SELECT` es inyección SQL clásica. Además, **ninguna de estas dos rutas tiene autenticación** (ver 1.4), así que es explotable sin login. Es el hallazgo más grave de la auditoría.

**Fix:** usar placeholder también para la fecha: `WHERE DATE(fecha_evento) = ?`, `[dateParam || new Date().toISOString().slice(0,10)]`.

#### 1.3 Inyección NoSQL / manipulación de query — 🟠 Medio, confirmado
`backend/controller/authController.js:11` y `:31` hacen `Usuario.findOne({ correo })` donde `correo` viene directo de `req.body.correo` sin validar tipo. Como Express parsea JSON, un atacante puede enviar `{"correo": {"$ne": null}, "contrasenia": "..."}`. Mongoose interpretaría `$ne` como operador de query, no como valor literal — es la inyección NoSQL clásica de operador. En este caso concreto no permite bypass total de contraseña (bcrypt.compare fallaría al recibir un objeto), pero sí permite manipular qué documento se selecciona (enumeración de usuarios, posible DoS por excepción no controlada). **No hay validación de tipo** en ningún controlador que reciba filtros hacia Mongo.

**Fix:** validar `typeof correo === 'string'` antes de construir el filtro, en `authController.js` (`register`, `login`, `recover`).

#### 1.4 XSS — 🟠 Medio-alto, confirmado
- El frontend React (`frontend/cliente/src/App.jsx`) escapa automáticamente, no hay riesgo ahí.
- El **dashboard admin** (`frontend/dashboard/js/pendingReservas.js:75-98`) inyecta datos del backend directamente vía `innerHTML` con template literals: `` `<strong>${r.nombre_cliente}</strong>` ``. `nombre_cliente` proviene de `req.correo` (el email que el usuario eligió al registrarse, `backend/controller/reservaController.js:28`).
- **El registro no valida el formato del correo en el backend** (`authController.js:6-23`): solo verifica que no exista duplicado. La validación `type="email"` del `<input>` en `Auth.jsx:74` es solo del lado cliente y se salta trivialmente llamando `/api/auth/register` directo (curl/Postman).
- Consecuencia real: un atacante puede registrarse con `correo = "<img src=x onerror=alert(document.cookie)>"`, reservar una mesa, y ese payload se renderiza sin escapar en el dashboard que usa el administrador — **XSS almacenado contra el panel de administración**.

**Fix:** validar formato de correo con regex en `authController.js` (además de mantener la validación de UI), y cambiar `pendingReservas.js` para usar `textContent`/escape en vez de interpolar HTML crudo.

#### 1.5 JWT_SECRET y claves — Parcial
- El código nunca hardcodea `JWT_SECRET` como fallback (bien: `authController.js`, `authMiddleware.js`, `socketHandler.js` siempre leen `process.env.JWT_SECRET`).
- `.env` está en `.gitignore` y **no está trackeado en git** (verificado con `git ls-files` / `git log`), así que las credenciales reales no se filtraron al repositorio.
- Sin embargo, `.env.example` (que sí está versionado) trae un valor por defecto real y débil: `JWT_SECRET=23022003` (parece una fecha, fácil de adivinar/fuerza bruta). Si alguien copia `.env.example` a `.env` sin cambiarlo — algo muy común en proyectos académicos — el secreto de firma JWT de producción es trivial de adivinar.

**Fix:** dejar `JWT_SECRET=` vacío o con un placeholder tipo `<genera-uno-con-openssl-rand-hex-32>` en `.env.example`.

#### 1.6 Verificación de roles en endpoints sensibles — 🔴 CRÍTICO, confirmado
Este es el segundo hallazgo más grave:

- **No existe ningún concepto de rol** en el modelo de datos. `backend/models/mongo/Usuario.js` solo tiene `correo`, `contrasenia`, `googleId`. No hay campo `role`.
- `backend/routes/facturas.routes.js`, `mesas.routes.js`, `dashboard.routes.js` y `eventos.routes.js` **no aplican `authMiddleware` en absoluto**. Compárese con `reservas.routes.js:7`, que sí hace `router.use(authMiddleware)`.
- Esto significa que **sin ningún token**, cualquiera puede:
  - `POST /api/facturas/admin/confirmar-pago` → marcar cualquier reserva pendiente como pagada y generar una factura (`facturaController.js:64-125`).
  - `POST /api/facturas/pedir-cuenta` → facturar y liberar mesas de cualquier cliente.
  - `POST /api/facturas` → generar una factura arbitraria, **incluyendo el subtotal**: `facturaController.js:31` usa `req.body.subtotal` si el cliente lo manda, en vez de recalcularlo siempre desde `mesa.precio_base`. Un atacante puede facturarse (o facturar a otro) el monto que quiera.
  - `GET /api/dashboard`, `GET /api/eventos`, `GET /api/mesas` → ver métricas operativas y trazabilidad sin autenticarse.
- Para los endpoints que sí exigen JWT (`/api/reservas/admin/pendientes`, `/api/reservas/admin/liberar-todas` en `reservas.routes.js:13-14`), la única barrera es *estar logueado como cualquier usuario* — no hay verificación de que ese usuario sea realmente administrador. El propio dashboard (`frontend/dashboard/admin.html:25`, `pendingReservas.js:157-163`) simplemente toma el JWT que haya en `localStorage` y lo pega en un campo de texto; **cualquier cliente registrado puede pegar su propio token y liberar todas las mesas del restaurante o confirmar pagos de otros**.

**Fix (ver Parte 3):** agregar `role` al modelo de usuario, middleware `authorize('admin')`, y aplicar autenticación a *todas* las rutas.

---

### 2. Consistencia de datos entre MySQL y MongoDB

El patrón en todo `reservaController.js` es: **Mongo es la fuente autoritativa**, MySQL es una réplica síncrona de "mejor esfuerzo":

```js
// reservaController.js:68-96
const reservaGuardada = await nuevaReservaMongo.save();   // 1. Mongo: si falla, la request entera falla (correcto)
try {
    mysqlId = await SqlReserva.create({...});               // 2. MySQL: si falla...
    reservaGuardada.mysql_id = mysqlId;
    await reservaGuardada.save();
} catch (sqlError) {
    if (global.logger) global.logger.error(...);            // ...solo se loguea, no hay rollback ni reintento
}
```

**No hay rollback, ni transacción distribuida, ni patrón saga/outbox.** El mismo patrón "try/catch que solo loguea" se repite en `actualizarReserva` (líneas 211-223), `eliminarReserva` (256-264), `finalizarReserva` (319-326), `liberarTodasLasMesas` (383-389), y en `backend/models/Reserva.js` (`updateEstado`, `limpiarExpiradas`).

**Consecuencia concreta y verificable:** si la escritura en MySQL falla al crear una reserva (por ejemplo, `id_mesa` no existe → viola el `FOREIGN KEY` de `reservas.id_mesa` en `database/schema.sql:99-104`), la reserva queda **únicamente en MongoDB**, con `mysql_id = null`, y el cliente recibe `201 Created` como si todo hubiera salido bien. A partir de ahí:
- `GET /api/mesas` (`backend/controller/mesaController.js` → `Mesa.getAll()` en `backend/models/Mesa.js:6-19`) calcula el estado de la mesa haciendo `LEFT JOIN` contra la tabla `reservas` de **MySQL**. Como no hay fila en MySQL, la mesa se sigue mostrando como `disponible` aunque en Mongo (la fuente "autoritativa") esté `pendiente`/`confirmada`.
- El frontend (`App.jsx:82-94`) carga el estado inicial de mesas precisamente desde `GET /api/mesas` — es decir, el mismo bug puede mostrarle a un segundo cliente una mesa "libre" que en realidad ya tiene reserva activa en Mongo. El segundo intento de reservar sí sería rechazado en el paso de validación contra Mongo (`crearReserva:53-66`), pero el usuario ya vio una UI inconsistente y confusa.

**Mecanismo de reparación/detección:** no existe ninguno. No hay job, script ni endpoint que compare periódicamente `reservas` (MySQL) contra la colección `Reserva` (Mongo) y corrija diferencias. Los únicos consumidores de RabbitMQ (`auditoriaConsumer.js`, `notificacionesConsumer.js`, `expiracionConsumer.js`) no cumplen ese rol: son de notificación/expiración, no de reconciliación.

---

### 3. Manejo de errores y validaciones

- **`crearReserva`** (`reservaController.js:23-33`) valida que `id_mesa` exista en el body y que la identidad JWT sea válida, pero **nunca valida que `id_mesa` corresponda a una mesa real** (no llama a `Mesa.getById`). Si se reserva una mesa inexistente: el documento se crea en Mongo (Mongo no tiene FK), el `INSERT` en MySQL falla silenciosamente por la restricción `FOREIGN KEY` (ver punto 2), y el cliente recibe éxito. Resultado: una reserva "fantasma" permanente en Mongo, ligada a una mesa que no existe en ningún catálogo.
- **Finalizar una reserva ya finalizada:** `finalizarReserva` (`reservaController.js:274-353`) no comprueba el estado actual antes de sobrescribirlo — vuelve a poner `estado = 'finalizada'`, vuelve a emitir `broadcast('mesa-liberada', ...)` y a publicar `reserva.finalizada` en RabbitMQ, sin error. Es inofensivo pero indica falta de guardas explícitas (compárese con `confirmarPagoAdmin`, línea 78, que sí valida `reserva.estado !== 'pendiente'`).
- **`generarFactura`** (`facturaController.js:8-61`) tampoco valida el estado de la reserva ni la marca como finalizada/pagada después de facturar. Llamado dos veces con el mismo `id_reserva`, genera **dos facturas duplicadas** sin ningún control, y como esta ruta no tiene autenticación (punto 1.6), cualquiera puede repetirlo a voluntad.
- Los controladores en general devuelven códigos HTTP razonables (`400`/`401`/`403`/`404`/`500`), eso está bien hecho donde se implementa — el problema es cobertura desigual, no el patrón en sí.

---

### 4. Calidad y consistencia del código

- **Lógica duplicada — resolución de reserva por ID.** El bloque "intentar por ObjectId de Mongo, si no por `mysql_id`" se repite idéntico en `obtenerReservaPorId`, `actualizarReserva`, `eliminarReserva` y `finalizarReserva` dentro de `reservaController.js` (líneas 162-176, 192-203, 238-249, 285-296). Candidato claro a extraer a un helper `resolveReserva(id)`.
- **Lógica duplicada — cálculo de impuestos.** El cálculo `impuestos = subtotal * 0.15; total = subtotal + impuestos` (magic number `0.15`) aparece triplicado en `facturaController.js` (`generarFactura` línea 32, `confirmarPagoAdmin` línea 88, `pedirCuenta` líneas 152 y 161). Debería vivir en una sola función/constante (`IVA_ECUADOR = 0.15`).
- **Logging inconsistente con Winston.** `reservaController.js` usa `global.logger` de forma sistemática en cada rama. En cambio, `facturaController.js` **no usa `global.logger` en ningún punto** (solo `console.error` en el catch de `pedirCuenta`, línea 195), y `mesaController.js`, `dashboardController.js`, `eventoController.js` no registran ni un solo log. Dado que el proyecto tiene infraestructura de logging centralizado (Winston + rotación diaria, `backend/config/logger.js`) y hasta un endpoint de resumen de logs (`backend/routes/logs.routes.js`), dejar controladores completos sin instrumentar reduce mucho el valor de esa infraestructura para depurar incidentes reales (por ejemplo, el propio bug de inconsistencia Mongo/MySQL del punto 2 sería más fácil de diagnosticar si `facturaController` también logueara).

---

### 5. Cobertura de pruebas

**No existen tests automatizados.** `package.json` no tiene `devDependencies` de testing (ni Jest, ni Mocha, ni Supertest) ni script `"test"`; una búsqueda de `*.test.js` / `*.spec.js` / `__tests__` en todo el repo no arrojó resultados. El único archivo relacionado, `test_register.js` en la raíz, es un script suelto de prueba manual, no una suite automatizada.

**Qué tan grave es esto dado el tamaño del proyecto:** bastante grave, y no de forma pareja — es más grave justo en las partes más riesgosas del sistema:
- La sincronización dual Mongo/MySQL (punto 2) tiene múltiples ramas de error (`try/catch` que solo loguea) que **nunca se ejercitan** salvo manualmente. Un test que simule "MySQL cae, Mongo no" habría detectado el bug de `GET /api/mesas` mostrando mesas libres que no lo están.
- La concurrencia de selección de mesas vía WebSocket (`socketHandler.js`) y la expiración vía RabbitMQ TTL/DLQ (`expiracionConsumer.js`) son flujos asíncronos con condiciones de carrera potenciales (dos clientes reservando la misma mesa casi simultáneamente) que son exactamente el tipo de lógica que se rompe silenciosamente sin tests de regresión.
- Los huecos de autorización del punto 1.6 son del tipo que un test de integración básico (`supertest` pegándole a `/api/facturas` sin token y esperando 401) habría atrapado antes de llegar a producción.

Para un proyecto académico funcional esto es aceptable como estado inicial, pero si el objetivo es acercarlo a algo productivo, la ausencia total de tests es el segundo problema estructural más importante después de la falta de control de acceso.

---

## PARTE 2 — Evaluación del enfoque de negocio

### 1. ¿El modelo de "reservar" representa un restaurante real?
No del todo — **el sistema modela "ocupar una mesa ahora", no "reservar para una fecha futura".**
- `database/schema.sql:59-105`: la tabla `reservas` tiene `fecha_reserva DATETIME DEFAULT CURRENT_TIMESTAMP` (el momento en que se creó el registro) y `expiracion` (un TTL corto), pero **no tiene ningún campo tipo `fecha_hora_reserva` que represente "para cuándo" es la reserva.**
- El frontend confirma esto: `App.jsx:280-282` calcula la expiración como `ahora + 1 hora`, hardcodeado, y la mesa se marca `ocupada` inmediatamente al hacer el POST (`App.jsx:306-317`). No hay ningún selector de fecha/hora en la UI de reserva.
- En otras palabras: es un sistema de **"tomar mesa" en tiempo real** (como un semáforo de disponibilidad para walk-ins), útil para gestión de piso, pero no resuelve el caso de uso "quiero reservar mesa para el sábado a las 8pm", que es lo que la mayoría de usuarios espera de un "sistema de reservas de restaurante".

### 2. No-show
Lo único que existe es la expiración automática por TTL vía RabbitMQ (`expiracionConsumer.js`): si nadie "confirma" en el tiempo dado (implícitamente 1 hora, fijado en el frontend, no configurable por el negocio ni por el cliente), la reserva pasa a `finalizada` y la mesa se libera. No hay:
- Ninguna distinción entre "finalizada normalmente" y "finalizada por no-show" — ambas caen en el mismo estado `finalizada` (`estado ENUM('pendiente','confirmada','cancelada','finalizada')`, `schema.sql:77-87`), así que el negocio no puede ni medir su tasa de no-shows.
- Ningún recordatorio previo al cliente ("tu reserva expira en 10 minutos") — `notificacionesConsumer.js` solo simula un envío genérico al crear/finalizar, no hay notificación programada antes del vencimiento.
- Ninguna penalización, lista negra o requisito de depósito/garantía para reservas repetidamente incumplidas.

### 3. Capacidad de la mesa vs. número de personas
**No hay ninguna relación.** `mesas.capacidad` existe en el esquema (`schema.sql:39`, default 4) y se devuelve en `Mesa.getAll()`/`Mesa.getById()` (`backend/models/Mesa.js`), pero:
- `POST /api/reservas` (`reservaController.js:23-33`) **no recibe ni valida `numero_personas`** — el body solo acepta `id_mesa` y `expiracion`.
- El esquema de Mongo (`backend/models/mongo/Reserva.js`) tampoco tiene campo de número de comensales.
- Conclusión: hoy es perfectamente posible que un grupo de 8 personas reserve una mesa VIP de capacidad 2 — el campo `capacidad` es, en la práctica, dato muerto que no se usa para ninguna validación ni en backend ni en frontend.

### 4. Menú / pedidos de comida
No existe absolutamente ningún concepto de menú, plato, o pedido. El precio facturado (`facturaController.js`) es siempre `mesa.precio_base` — un cargo fijo por "cubierto" según la zona (`VIP $6 / TERRAZA $5 / GENERAL $4`, `schema.sql:356-424`), multiplicado por el número de mesas en la cuenta. El sistema cubre exactamente **reserva de mesa → factura por ocupación**, sin ningún módulo de consumo real (comida, bebida, cocina, mesero tomando pedido). Es más un sistema de "gestión de aforo y cobro de cubierto" que un sistema de reserva-y-facturación de restaurante completo.

### 5. Roles reales
En el modelo de datos solo existe un rol implícito: **"cliente"**. `backend/models/mongo/Usuario.js` no tiene campo `role`; cualquier persona que se registra es indistinguible de un "mesero" o "administrador" a nivel de datos. La distinción "admin" es puramente operativa y frágil: es cualquiera que abra `frontend/dashboard/admin.html` y pegue **cualquier JWT válido** (el suyo propio incluso) en el campo de texto (`pendingReservas.js:157-163`) — y como ya se documentó en 1.6, ni siquiera hace falta un JWT válido para los endpoints de facturación. No hay "mesero" como concepto en absoluto (nadie más que el propio cliente interactúa con su mesa en el flujo actual).

### 6. Realismo del flujo de facturación
Parcialmente realista, con huecos:
- ✅ IVA del 15% aplicado consistentemente (coincide con el IVA vigente en Ecuador) y métodos de pago razonables (`efectivo`, `tarjeta`, `transferencia`, `schema.sql:197-205`).
- ✅ `pedirCuenta` (`facturaController.js:128-198`) soporta agrupar varias mesas en una sola cuenta, algo que sí ocurre en restaurantes reales (grupos grandes en mesas separadas).
- ❌ No hay propinas (`propina`) en ningún lado del modelo ni del flujo.
- ❌ La factura no numera de forma fiscal/secuencial verificable más allá del autoincremental de MySQL — no hay número de autorización, RUC del cliente, ni los campos que exigiría una factura electrónica real (aceptable para un proyecto académico, pero vale la pena que quede explícito que "factura" aquí es una simulación, no un documento fiscal válido).
- ❌ Como ya se documentó en el punto 1.6, el subtotal de la factura puede venir **directamente del cliente** (`facturaController.js:31`, `req.body.subtotal`) en el endpoint `POST /api/facturas`, lo cual rompe cualquier pretensión de realismo o integridad del cobro — en un restaurante real el monto lo determina siempre el sistema/mesero, nunca el cliente.
- ❌ El cobro es por "cubierto de mesa", no por consumo real (ver punto 4), así que no refleja cómo se factura en un restaurante real (donde el total depende de lo que cada comensal pidió).

---

## PARTE 3 — Recomendaciones priorizadas

### 🟢 Quick wins (poco tiempo, bajo riesgo)

1. **Aplicar `authMiddleware` a todas las rutas que faltan.**
   Archivos: `backend/routes/facturas.routes.js`, `backend/routes/mesas.routes.js`, `backend/routes/dashboard.routes.js`, `backend/routes/eventos.routes.js`.
   Por qué: hoy son de acceso completamente público, incluyendo endpoints que confirman pagos y generan facturas (1.6). Es el fix de mayor impacto por menor esfuerzo de toda la auditoría.

2. **Parametrizar las queries de fecha.**
   Archivos: `backend/controller/eventoController.js:6-10`, `backend/controller/dashboardController.js:6-24`.
   Por qué: cierra la inyección SQL confirmada en 1.2, sin cambiar el comportamiento (`WHERE DATE(fecha_evento) = ?` con `[dateParam]`).

3. **No confiar en `subtotal` enviado por el cliente.**
   Archivo: `backend/controller/facturaController.js:31`.
   Por qué: elimina la manipulación de precio descrita en 1.6/2.6; calcularlo siempre server-side desde `mesa.precio_base`.

4. **Validar tipos antes de construir filtros Mongo.**
   Archivo: `backend/controller/authController.js` (`register`, `login`, `recover`).
   Por qué: cierra el vector de inyección NoSQL de 1.3 con un simple `typeof correo === 'string'`.

5. **Validar formato de correo en el backend + escapar salida en el dashboard admin.**
   Archivos: `backend/controller/authController.js` (agregar regex de email), `frontend/dashboard/js/pendingReservas.js:75-98` (usar `textContent` en vez de interpolar `innerHTML`).
   Por qué: cierra el XSS almacenado confirmado en 1.4.

6. **Cambiar el `JWT_SECRET` de ejemplo por un placeholder no usable.**
   Archivo: `.env.example`.
   Por qué: hoy trae un valor real y débil (`23022003`) que alguien podría dejar tal cual en producción.

7. **Guardar reservas ya finalizadas/canceladas contra doble-finalización.**
   Archivo: `backend/controller/reservaController.js` (`finalizarReserva`, línea ~316).
   Por qué: consistencia con la guarda que ya existe en `confirmarPagoAdmin` (`facturaController.js:78`); evita eventos y broadcasts redundantes.

### 🟡 Mejoras estructurales (cambios de diseño, valen la pena)

1. **Introducir roles reales de usuario.**
   Archivos: `backend/models/mongo/Usuario.js` (agregar `role: {type: String, enum: ['cliente','mesero','admin'], default: 'cliente'}`), nuevo middleware `backend/middlewares/roleMiddleware.js` (`authorize('admin')`), aplicarlo en `reservas.routes.js` (rutas `/admin/*`) y en todas las rutas de `facturas.routes.js`.
   Por qué: hoy "ser admin" es literalmente "tener cualquier JWT válido" (o ni eso) — es el hallazgo estructural más importante de la Parte 2, punto 5, y de la Parte 1, punto 1.6.

2. **Rediseñar la sincronización dual Mongo/MySQL.**
   Archivos: `backend/controller/reservaController.js`, `backend/models/Reserva.js`, nuevo script `backend/scripts/reconciliar.js`.
   Opciones: (a) mover la escritura secundaria a un consumidor de RabbitMQ que ya se publica en cada operación (`reserva.creada`, `reserva.finalizada` — la infraestructura de eventos ya existe en `eventPublisher.js`), en vez de un `try/catch` síncrono dentro del controlador; y/o (b) agregar un job periódico que compare `reservas` (MySQL) contra la colección Mongo y repare diferencias (hoy no existe ningún mecanismo de este tipo, punto 2 de la Parte 1).

3. **Soportar reservas para fecha/hora futura, separado de "ocupar ahora".**
   Archivos: `database/schema.sql` (agregar `fecha_hora_reserva DATETIME` a `reservas`), `backend/models/mongo/Reserva.js` (mismo campo), `backend/controller/reservaController.js` (aceptar y validar el campo), `frontend/cliente/src/App.jsx` (selector de fecha/hora en el formulario de reserva, línea ~496-531).
   Por qué: es la brecha de negocio más importante de la Parte 2 — hoy el sistema no puede resolver "quiero mesa para el sábado a las 8pm", solo "quiero mesa ahora mismo".

4. **Validar capacidad de mesa vs. número de personas.**
   Archivos: `database/schema.sql` / `backend/models/mongo/Reserva.js` (agregar `numero_personas`), `backend/controller/reservaController.js` (`crearReserva`, comparar contra `mesa.capacidad` antes de aceptar), `frontend/cliente/src/App.jsx` (input de número de personas).
   Por qué: `mesas.capacidad` existe en el esquema desde el principio pero nunca se usa (Parte 2, punto 3) — es una validación de negocio básica que falta.

5. **Extraer lógica duplicada a servicios compartidos.**
   Archivos: nuevo `backend/services/reservaResolver.js` (helper `resolveReserva(id)` usado por `obtenerReservaPorId`, `actualizarReserva`, `eliminarReserva`, `finalizarReserva` en `reservaController.js`), nuevo `backend/services/facturacion.js` (constante `IVA` + función `calcularTotales(subtotal)` usada por las 3 funciones de `facturaController.js`).
   Por qué: reduce el código duplicado señalado en el punto 4 de la Parte 1 y hace más fácil corregir el cálculo de impuestos en un solo lugar si cambia la tasa.

### 🔵 Nice to have (mejoran experiencia, no urgentes)

1. **Suite de tests automatizados (Jest + Supertest).**
   Empezar por `backend/controller/reservaController.js` y `facturaController.js`: casos felices, casos de autorización (403/401), y sobre todo el caso "MySQL falla, Mongo no" simulando el error de `SqlReserva.create` para verificar qué le llega realmente al cliente en `GET /api/mesas` — hoy ese escenario (Parte 1, punto 5) no se prueba nunca.

2. **Distinguir "no-show" de "finalizada normal".**
   Archivo: `database/schema.sql` (agregar valor al enum o columna `motivo_finalizacion`), `backend/consumers/expiracionConsumer.js` (marcar explícitamente el motivo al expirar por TTL).
   Por qué: hoy el negocio no puede ni medir cuántas reservas terminan en no-show (Parte 2, punto 2).

3. **Agregar campo de propina (`propina`) a facturas.**
   Archivos: `database/schema.sql` (tabla `facturas`), `backend/controller/facturaController.js`, `frontend/cliente/src/App.jsx` (modal de checkout).

4. **Rate limiting en `/api/auth/login` y `/api/auth/register`.**
   Archivo: `backend/routes/auth.routes.js` (agregar `express-rate-limit`).
   Por qué: no hay ningún límite de intentos hoy; con roles y JWT como única barrera de acceso, vale la pena encarecer el fuerza-bruta de login.

5. **Módulo mínimo de menú/pedidos**, si el negocio realmente quiere facturar por consumo y no solo por cubierto de mesa (Parte 2, punto 4) — tablas `menu_items` y `pedido_detalle`, fuera del alcance de un quick fix pero a considerar si el producto evoluciona más allá de gestión de aforo.
