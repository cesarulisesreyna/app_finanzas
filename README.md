# Mis Finanzas

PWA privada de finanzas personales (español de México, MXN). Registra gastos en segundos y calcula tu **saldo real** y tu **disponible para gastar**. También administra deudas, pagos recurrentes y metas de ahorro, y funciona en iPhone y en computadora.

- **Frontend:** React 19 + Vite 8 + TypeScript + Tailwind 4 + componentes estilo shadcn/ui (Radix) + Lucide, React Router, React Hook Form + Zod y TanStack Query.
- **API:** Vercel Functions (`/api/*`) en TypeScript, con una sola función enrutadora y validación Zod en el servidor.
- **Identidad:** Clerk. La sesión se verifica en cada petición a la API.
- **Datos:** MongoDB Atlas, con el driver oficial `mongodb`. Es la única base de datos de negocio.
- **PWA:** vite-plugin-pwa. Solo se guardan en caché los recursos públicos estáticos, nunca `/api`.

---

## 1. Desarrollo local

Requisitos: Node ≥ 20.19 (probado con 22.19) y npm 10.

```bash
npm install
cp .env.example .env.local   # y completa las claves (ver §3 y §4)
npm run db:indexes           # crea colecciones e índices en Atlas (idempotente)
npm run dev                  # http://localhost:5173 → frontend + API juntos
```

`npm run dev` levanta Vite **y** atiende `/api/*` con el mismo handler que usa la función de Vercel (`server/app.ts`). Lo hace con un middleware de Vite (`vite.config.ts → devApi`), así que no necesitas `vercel dev`. Las variables sin prefijo `VITE_` solo se cargan en el proceso del servidor y nunca van al navegador.

### Entorno de pruebas sin servicios externos

```bash
npm run dev:e2e              # http://localhost:5174
```

Este comando levanta **MongoDB en memoria** (un replica set con transacciones) y una **autenticación falsa**: pulsas un botón para entrar como usuario de prueba y no necesitas claves. Así puedes probar la app completa sin Atlas ni Clerk. Este modo solo existe en `vite dev`:

- En el frontend se elimina del build de producción (`import.meta.env.DEV`).
- En el servidor solo lo activa el middleware de Vite cuando `E2E_FAKE_AUTH=1`.
- La función de Vercel (`api/router.ts`) nunca lo carga.

Los datos se borran al detener el proceso.

## 2. Pruebas y calidad

| Comando | Qué hace |
|---|---|
| `npm run typecheck` | Revisa los tipos en modo estricto (servidor y cliente). |
| `npm run lint` | Ejecuta ESLint. |
| `npm test` | Ejecuta Vitest: pruebas unitarias del dominio, de API contra un MongoDB real en memoria y de componentes con Testing Library. |
| `npm run test:e2e` | Ejecuta Playwright en iPhone 13 y escritorio. Levanta `dev:e2e` automáticamente. |
| `npm run build` | Revisa tipos y genera `dist/` (SPA + service worker). |
| `npm run verify:vercel` | Ejecuta `vercel build` y manda peticiones HTTP a la función **compilada**. Requiere `vercel link`. |
| `npm run verify:atlas` | Con el `MONGODB_URI` de `.env.local`, prueba contra Atlas las transacciones, la idempotencia y la concurrencia usando un usuario temporal, y después borra sus datos. |
| `npm run verify:scripts` | Ejecuta `db:indexes` y `db:seed-demo` contra un MongoDB en memoria. |

Instala el navegador de Playwright una sola vez con `npx playwright install chromium`. La primera ejecución de `npm test` descarga el binario de `mongod` para las pruebas (unos 100 MB).

**E2E con Clerk real:** define `E2E_BASE_URL` (tu URL de Vercel o `http://localhost:5173`) y también `E2E_CLERK_USER_USERNAME` / `E2E_CLERK_USER_PASSWORD`, que son los datos de un usuario de prueba de la instancia de *desarrollo* de Clerk. Después ejecuta `npx playwright test tests/e2e/clerk.spec.ts`.

## 3. MongoDB Atlas

1. En <https://cloud.mongodb.com> crea un proyecto y un clúster. El nivel gratuito **M0** es suficiente para uso personal. Elige una región cercana a la de tus funciones de Vercel (por ejemplo AWS `us-east-1`, igual que Vercel `iad1`).
2. Ve a **Database Access → Add New Database User**. Crea un usuario exclusivo (p. ej. `mis-finanzas-app`) con autenticación por contraseña y el rol **`readWrite` solo sobre la base `mis_finanzas`** (*Specific Privileges*). No uses `atlasAdmin`.
3. **Network Access.** Las funciones de Vercel no tienen una IP de salida fija. Opciones realistas:
   - **M0/M2/M5 y plan Hobby/Pro de Vercel:** hay que permitir `0.0.0.0/0`. Eso **no es seguro por sí mismo**. Lo que protege la base es:
     - una contraseña larga y aleatoria;
     - un usuario con permiso mínimo (`readWrite` en una sola base);
     - TLS obligatorio (Atlas no acepta conexiones sin cifrar);
     - que la cadena de conexión solo exista en variables de servidor.

     **Riesgo que queda:** cualquiera en Internet puede intentar autenticarse contra el clúster. Si se filtra la contraseña, podrían leer o modificar la base `mis_finanzas`. Rota la contraseña si sospechas una fuga.
   - **Para cerrar la red:** Vercel **Secure Compute** (Enterprise) da IPs fijas que puedes poner en la lista de acceso. Los clústeres dedicados (M10+) permiten *Private Endpoints* o *VPC peering*.
4. En **Connect → Drivers** copia la cadena `mongodb+srv://…`. Guárdala en `MONGODB_URI` (en `.env.local` y en Vercel) y pon `MONGODB_DB_NAME=mis_finanzas`.
5. Ejecuta `npm run db:indexes`. El script crea las 8 colecciones y los 16 índices, y avisa si el servidor no admite transacciones.
6. **Respaldos:** el nivel M0 **no incluye copias de seguridad automáticas**. Recomendaciones:
   - Descarga el respaldo JSON cada semana o cada mes desde **Ajustes → Respaldo JSON**. Contiene todos tus datos (formato v1.0).
   - Opcionalmente, usa `mongodump --uri "$MONGODB_URI" --db mis_finanzas --out respaldo-AAAA-MM-DD` desde tu computadora. Tu IP debe estar permitida.
   - Si subes a M10+, activa *Cloud Backup* con restauración a un punto en el tiempo.
   - La restauración automática desde el JSON está fuera del MVP. Para restaurar se usa `mongorestore` con un volcado de `mongodump`.

## 4. Clerk (autenticación)

1. En <https://dashboard.clerk.com> crea una aplicación y activa **Email** con **contraseña** (o con código por correo, si prefieres).
2. En **API Keys** copia:
   - la *Publishable key* → `VITE_CLERK_PUBLISHABLE_KEY` (es pública; va en el bundle);
   - la *Secret key* → `CLERK_SECRET_KEY` (**solo servidor**; nunca con prefijo `VITE_`).
3. **Dominios:** la instancia de *Development* ya acepta `localhost`. Para producción crea la instancia **Production**, agrega tu dominio de Vercel (o uno propio) y configura los registros DNS que Clerk te indique.
4. **Uso personal (restringir registros):** en **Configure → Restrictions** activa el modo **Restricted** (solo por invitación) o un **Allowlist** con tu correo. Crea primero tu propio usuario y luego restringe.
5. **Recuperar contraseña:** está incluido en el componente `<SignIn />` de Clerk («¿Olvidaste tu contraseña?»). No hace falta código adicional.
6. `CLERK_AUTHORIZED_PARTIES` es opcional. Es una lista separada por comas de los orígenes permitidos para el claim `azp`, por ejemplo `https://mis-finanzas.vercel.app,http://localhost:5173`. Si la omites, solo se acepta el **mismo origen** que atiende la API, que es lo correcto cuando el frontend y la API comparten dominio. Si usas URLs de *preview* de Vercel con otro dominio, agrégalas aquí o déjala vacía.

La API recibe el token de sesión en `Authorization: Bearer`. En el servidor, `verifyToken` de `@clerk/backend` valida la firma (JWKS), la expiración y `nbf`, y el claim `azp`. El `ownerId` sale **solo** del claim `sub` verificado.

## 5. Vercel (despliegue)

1. Sube el repositorio a GitHub:

   ```bash
   git add -A
   git commit -m "Mis Finanzas MVP"
   git remote add origin <url>
   git push -u origin main
   ```

2. En Vercel usa **Add New → Project** e importa el repositorio. `vercel.json` ya fija estos valores:
   - Framework: **Vite**
   - Install: `npm install`
   - Build: `npm run build`
   - Output: `dist`
3. En **Settings → Environment Variables** (Production y Preview) agrega:
   - `VITE_CLERK_PUBLISHABLE_KEY`
   - `CLERK_SECRET_KEY`
   - `MONGODB_URI`
   - `MONGODB_DB_NAME=mis_finanzas`
   - opcionalmente `CLERK_AUTHORIZED_PARTIES`
4. Despliega. Verificaciones:
   - `https://<tu-app>/api/health` → `{"status":"ok","service":"mis-finanzas"}`
   - `https://<tu-app>/api/dashboard` sin sesión → **401**
   - Abrir o recargar `https://<tu-app>/pagos?tab=deudas` muestra la app, no un 404.
5. Registra el dominio de producción en Clerk (§4.3).

**Enrutamiento** (`vercel.json`):
- `/api/:path*` se reescribe a `/api/router?__path=:path*`, una sola función. Así no se alcanza el límite de funciones del plan Hobby y se mantiene el contrato público `/api/...`.
- Las demás rutas que no sean `api/`, `assets/` ni `icons/` van a `/index.html`.
- Los archivos estáticos existentes se sirven antes que cualquier reescritura.

Esto se comprobó con `vercel build` local y la función compilada.

## 6. Instalar en iPhone

Abre la URL en **Safari**, toca **Compartir** y luego **Agregar a pantalla de inicio**. La app se abre en modo *standalone*. Cuando se publica una versión nueva aparece el aviso «Hay una nueva versión disponible → Actualizar». La versión nueva se activa solo cuando aceptas, así que la pantalla no queda en blanco.

Instalada en la pantalla de inicio, iOS conserva mejor los datos guardados. En Safari sin instalar, iOS puede borrarlos si no abres el sitio en varios días.

### Uso sin conexión

Se activa por defecto y se puede apagar por dispositivo en **Ajustes → Uso sin conexión**.

- **Ver datos.** Lo último que cargaste se guarda en el dispositivo (IndexedDB), separado por usuario: saldo, movimientos, pagos, deudas, metas, cuentas y categorías. Sin internet, la app abre con esos datos y muestra «Sin conexión. Datos guardados del …». Al abrir la app con internet, las cuentas, categorías, metas, deudas y pagos recurrentes se descargan de inmediato, aunque no visites esas pantallas.
- **Registrar ingresos y gastos.** Se guardan en una cola del dispositivo con su `idempotencyKey` y se envían solos al reconectar: al abrir la app, al volver la conexión y cada 30 s mientras queden pendientes. Si la red se corta a mitad del envío, el reintento usa la misma clave y el servidor devuelve el movimiento original, así que no hay duplicados. Mientras tanto, Inicio ya los incluye en el saldo («Incluye N movimientos por sincronizar») y Movimientos los muestra en «Por sincronizar». Si el servidor rechaza uno (por ejemplo, porque la categoría se archivó), queda como «No se guardó» con opciones **Reintentar** o **Descartar**.
- **Lo que requiere internet:** abonos a deudas, pagos de vencimientos, transferencias y reservas de ahorro. El servidor los valida con transacciones (sobrepagos, saldo reservado) y no se pueden garantizar sin conexión.
- **Arranque sin internet.** Clerk necesita conexión. La app entra en modo sin conexión con los datos guardados si se cumplen tres condiciones: el navegador reporta que no hay red, o Clerk no carga en 6 s; este dispositivo tuvo una sesión; y el modo está activo. Sin sesión previa muestra «Sin conexión. Para entrar necesitas internet». Cuando vuelve la conexión, Clerk confirma la sesión. Si la sesión ya no es válida, se borran los datos guardados, pero la cola de pendientes se conserva hasta que ese mismo usuario vuelva a entrar.
- **Privacidad.** Solo se guarda en `localStorage` el id y el nombre del usuario, nunca tokens. Los datos financieros quedan en IndexedDB de este dispositivo; protégelo con bloqueo de pantalla. Se borran al cerrar sesión (si quedan pendientes sin enviar, se pide confirmación) o al desactivar el modo.

---

## 7. Reglas de negocio

- **Importes:** enteros en **centavos MXN**. El texto se convierte con `parseAmountToCents` usando cadenas, sin flotantes. Límite por operación: **$100,000,000.00** (10¹⁰ centavos). Las sumas se validan contra desbordamiento (`addCents`, límite 10¹⁵).
- **Libro mayor** (`ledger_events`): es la única fuente de verdad del dinero y de las reservas. Cada operación es **un solo documento**, así que una transferencia lleva el origen y el destino juntos. Tipos: `income`, `expense`, `transfer`, `debt_payment`, `savings_reserve`, `savings_release`.
- **Saldo de cuenta** = saldo inicial + efecto neto de los eventos activos. No existe un campo de saldo editable.
- **Deuda:** saldo pendiente = pendiente al darla de alta − abonos activos. Dar de alta una deuda **no** resta dinero de ninguna cuenta. Un abono resta de la cuenta una sola vez y **no cuenta como gasto de consumo**. No se permiten sobrepagos. La deuda se marca como liquidada cuando el pendiente llega a 0. El interés es solo un dato descriptivo.
- **Concurrencia de abonos:** el abono se hace en una transacción MongoDB que primero incrementa `debts.lockVersion`. Si llegan dos abonos a la vez, ambos intentan escribir el mismo documento: MongoDB detecta el conflicto y `withTransaction` reintenta el segundo, que ya ve el primero. La prueba `abonos concurrentes…` lanza 5 abonos simultáneos de 40% y verifica que solo pasan 2. Las reservas de ahorro usan el mismo mecanismo, bloqueando la cuenta.
- **Idempotencia:** cada formulario genera una `idempotencyKey` al abrirse y la reutiliza en reintentos. Hay un índice único `{ownerId, idempotencyKey}`. Repetir la misma operación devuelve el evento original (200). Reutilizar la clave con otros datos devuelve 409.
- **Recurrencias:** los vencimientos se generan de forma determinista y **no** crean gastos por anticipado. Cada ocurrencia se identifica con `ruleId:dueDate`. Un índice único **parcial** `{ownerId, recurringOccurrenceKey}` con filtro `status: 'active'` impide dos pagos activos de la misma ocurrencia. Si anulas un pago, la ocurrencia vuelve a pendiente. En las reglas mensuales, los días 29, 30 y 31 se ajustan al último día del mes sin cambiar el día configurado (31 → 28 feb → 31 mar). Una cuota vinculada a una deuda se registra como `debt_payment`.
- **Estados:** `pagado` si existe un evento activo, `omitido` si hay una excepción, y `vencido` o `pendiente` según la fecha de hoy en la zona del usuario.
- **Disponible** = saldo real total − ahorro reservado − compromisos pendientes/vencidos del horizonte.
  - El horizonte va desde hoy − 31 días (vencidos sin pagar) hasta el día anterior al **siguiente cobro configurado**.
  - Los compromisos con importe estimado **se incluyen** (criterio conservador) y se muestran aparte.
  - Los pagados ya están en el saldo y los omitidos no se reservan, así que nada se descuenta dos veces.
  - Para reservar las cuotas de una deuda, créale un compromiso recurrente vinculado. El formulario de deuda puede hacerlo por ti.
  - Si el resultado es negativo, se muestra en negativo con una advertencia.
- **Sueldo:** en la configuración (o en Ajustes) indicas cada cuándo y cuánto te pagan (neto), y cuánto tienes hoy ("tengo todo mi pago" o "tengo otra cantidad"). La tarjeta *Tu sueldo* de Inicio muestra el próximo cobro y el **gasto diario sugerido** = disponible ÷ días hasta el próximo cobro.
- **Sueldo automático** (activado por defecto; se apaga en Ajustes). Cada día de cobro **posterior** al alta, o a la activación, el servidor crea un ingreso «Sueldo (automático)» en la cuenta predeterminada, con la fecha de ese cobro. Detalles:
  - Se ejecuta de forma perezosa al consultar datos, así que no necesita cron. Si pasan varios cobros sin abrir la app, se pone al corriente con uno por fecha (máximo 60).
  - Es idempotente: la clave `autosalary-AAAA-MM-DD` tiene índice único, así que no hay duplicados aunque haya peticiones simultáneas.
  - Si registraste a mano un sueldo en ese periodo, se respeta y no se crea el automático.
  - Si te pagaron distinto, edita el monto. Si no te pagaron, **anula** el ingreso: la clave queda ocupada y no se vuelve a crear.
  - El cobro del periodo en que te registras no se suma, porque ya está en tu saldo inicial.
  - Con el automático apagado, Inicio muestra «¿Ya te pagaron? → Registrar sueldo» y pide confirmación.
- **Periodos:** semanal, cada 14 días (contados desde una fecha ancla), quincenal por **dos días fijos** (≠ 14 días) y mensual. El cobro previsto nunca se suma al saldo hasta que registras el ingreso.
- **Fechas:** las fechas financieras se guardan como `YYYY-MM-DD` en la zona del usuario (por defecto `America/Monterrey`). Los instantes de auditoría (`createdAt`, `voidedAt`) se guardan en UTC. Cambiar la zona horaria no mueve eventos históricos.
- **Anulación:** es lógica (`status: 'voided'`, `voidedAt`, motivo y quién anuló), idempotente y condicional sobre `status: 'active'`. Solo los ingresos y gastos ordinarios (sin vínculos) se editan directamente. Los movimientos vinculados se corrigen anulándolos y volviendo a registrarlos.
- **Cuentas:** se archivan, nunca se borran, y solo con saldo 0 y sin reservas. Las tarjetas de crédito se registran como **deudas**.
- **Reservas:** no mueven dinero real. Solo puedes reservar hasta el saldo de la cuenta que no esté reservado. Un gasto posterior sí puede dejar el disponible en negativo, porque es un hecho real.

## 8. Contrato de API

Todas las rutas son JSON, excepto las de exportación. Todas exigen `Authorization: Bearer <token de Clerk>`, salvo `/api/health`. Los cuerpos son `application/json` de hasta 32 KB y se validan con esquemas Zod **estrictos**: se rechaza cualquier campo desconocido, incluido `ownerId`.

| Método y ruta | Descripción |
|---|---|
| `GET /api/health` | Estado no sensible. |
| `GET/PUT /api/profile` | `GET` → `{profile \| null}`. El primer `PUT` es la configuración inicial: crea el perfil, las categorías y la cuenta principal en una transacción. Los siguientes editan preferencias. |
| `GET/POST /api/accounts`, `PATCH /api/accounts/:id` | `?includeArchived=1`. `PATCH` acepta `{name, isDefault: true, archived}`. |
| `GET/POST /api/categories`, `PATCH /api/categories/:id` | `GET` devuelve `{items, recentIds}`. |
| `GET /api/transactions` | Filtros: `from`, `to`, `accountId`, `categoryId`, `kind=a,b`, `q` (texto en la nota), `status=active\|all`, `debtId`, `goalId`. Paginación con `limit` (1–100, por defecto 30) y `cursor`. Responde `{items, nextCursor}`. |
| `POST /api/transactions` | Ingreso o gasto ordinario con `idempotencyKey`. Responde 201, o 200 si es un reintento (`replayed: true`). |
| `PATCH /api/transactions/:id` | Edita un movimiento ordinario. Si está vinculado, responde 409 `LINKED_EVENT`. |
| `POST /api/transactions/:id/void` | Anulación lógica `{reason?}`. |
| `POST /api/transfers` | Transferencia en un solo evento. |
| `GET/POST /api/debts`, `GET/PATCH /api/debts/:id` | El detalle incluye `payments`. `POST` acepta `recurring` opcional. |
| `POST /api/debts/:id/payments` | Abono transaccional e idempotente. Si excede el pendiente responde 422 `OVERPAYMENT`. |
| `GET/POST /api/recurring`, `PATCH /api/recurring/:id` | Reglas. `archived: true` desactiva la regla. |
| `GET /api/recurring/occurrences?from&to` | Vencimientos con su estado. Rango máximo: 400 días. |
| `POST /api/recurring/:id/pay` | `{dueDate, amountCents?, accountId?, effectiveDate?, idempotencyKey}`. Si ya está pagada responde 409 `OCCURRENCE_ALREADY_PAID`. |
| `POST /api/recurring/:id/skip` | `{dueDate, undo?}`. No crea movimientos. |
| `GET/POST /api/savings/goals`, `PATCH /api/savings/goals/:id` | Metas. |
| `POST /api/savings/goals/:id/reserve` \| `/release` | `{amountCents, accountId, idempotencyKey}`. |
| `GET /api/dashboard` | `?period=current\|previous\|month\|custom&from&to[&horizonTo]`. |
| `GET /api/reports` | Mismos parámetros de periodo. |
| `GET /api/export/csv` | Mismos filtros que el historial, hasta 20,000 filas. UTF-8 con BOM, fechas ISO y celdas `= + - @` neutralizadas. |
| `GET /api/export/json` | Respaldo completo `formatVersion: "1.0"` (importes en centavos). No incluye credenciales ni `ownerId`. |

**Errores:** `{ "error": { "code", "message", "details?" } }`

| Código HTTP | Significado |
|---|---|
| 400 | `VALIDATION_ERROR` |
| 401 | `UNAUTHENTICATED` |
| 404 | `NOT_FOUND`: el recurso no existe o es de otro usuario (no se distingue) |
| 405 | Método no permitido |
| 409 | Conflicto o idempotencia |
| 413 | `PAYLOAD_TOO_LARGE` |
| 422 | Regla de negocio, o `PROFILE_REQUIRED` |
| 503 | Base de datos no disponible |
| 500 | Error interno |

## 9. Seguridad y privacidad

- Los secretos (`CLERK_SECRET_KEY`, `MONGODB_URI`) solo existen en el servidor. El build se revisó y `dist/` no contiene ninguno.
- Todas las consultas filtran por el `ownerId` de la sesión. Los filtros se construyen campo por campo, nunca con el JSON del cliente, y el texto de búsqueda se escapa. Hay pruebas que verifican el aislamiento entre dos usuarios que conocen los IDs del otro.
- No se usan cookies para la API: el token va en el encabezado Bearer, así que no aplica CSRF. No hay CORS porque todo es del mismo origen.
- Encabezados: `nosniff`, `X-Frame-Options: DENY`, HSTS, `Referrer-Policy` y `Permissions-Policy`. Las respuestas de `/api` llevan `Cache-Control: no-store`.
- El service worker solo guarda en caché HTML, JS, CSS, íconos y el manifest. `/api` está en la lista de exclusión de `navigateFallback` y no hay reglas de caché en tiempo de ejecución. Los datos para usar sin conexión **no** pasan por el service worker: los guarda la app en IndexedDB, por usuario (ver §6).
- Al cerrar sesión o cambiar de usuario se vacía la caché en memoria de TanStack Query y la del dispositivo. Hay una prueba E2E para esto.
- **Cambio respecto al SRS original:** a petición del dueño, la app guarda datos financieros en el dispositivo y permite capturar ingresos y gastos sin conexión. Se puede desactivar por dispositivo en Ajustes.
- Los logs del servidor solo registran el tipo de error. No registran tokens, cuerpos, cadenas de conexión ni importes.
- **No hay cifrado de extremo a extremo:** los datos viajan con TLS y se almacenan con las protecciones de Atlas.
- No se definió una CSP estricta porque Clerk carga su interfaz desde su propio dominio. Si agregas una, incluye los dominios de Clerk (`*.clerk.accounts.dev` y tu dominio de Clerk en producción).

## 10. Estructura

```text
api/router.ts                 Función única de Vercel (adaptador Node → Request)
server/app.ts                 Tabla de rutas de la API
server/http/                  Enrutador, errores y adaptador Node
server/auth.ts                Verificación de sesión con Clerk
server/db.ts                  MongoClient cacheado y transacciones
server/indexes.ts             Colecciones e índices (npm run db:indexes)
server/routes/                Handlers por recurso
server/services/              Libro mayor, saldos, vencimientos, dashboard, reportes, exportación
server/validation/            Filtros del historial
shared/                       Dominio común a cliente y servidor: dinero, fechas, recurrencias, periodos, Zod
src/app/                      Proveedores, rutas, layout y tema
src/features/                 Pantallas: dashboard, movimientos, pagos, deudas, ahorro, cuentas, reportes, ajustes
src/components/               UI (shadcn/Radix) y componentes comunes
scripts/                      Índices, datos demo, íconos, entorno E2E y verificaciones
tests/                        unit/, api/, component/, e2e/
```

Datos de demostración **ficticios** para un usuario real de Clerk: `npm run db:seed-demo -- user_XXXXXXXX`.
