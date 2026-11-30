# Backend de comercio y reservas

## Conexion con el frontend

Este backend se comunica con `C:/Miproyect/frontend`. El navegador usa
`/api/session` para la sesion y `/api/backend/*` para las operaciones de negocio;
Astro reenvia esas peticiones a Nest con el JWT de una cookie HttpOnly.

Para iniciar los dos proyectos desde esta carpeta:

```powershell
npm.cmd run dev:full
```

El backend usa `http://localhost:3000` y el frontend `http://localhost:4321`.
Cada proyecto carga su propio `.env`. El frontend debe configurar
`API_URL=http://localhost:3000`; `PUBLIC_API_URL` apunta al mismo backend para
el chatbot. `CORS_ORIGINS` en este backend acepta una lista de origenes del
frontend separados por comas. `Ctrl+C` detiene ambos procesos.

Si cambia la ubicacion del frontend, configurar `FRONTEND_PROJECT_DIR` antes
de ejecutar el comando. Las instalaciones y los despliegues siguen siendo
independientes; no compartir `JWT_SECRET`, credenciales de BD ni claves privadas
con el frontend.

La prueba conjunta se ejecuta desde el frontend con `npm.cmd run test:integration`.
Compila este backend y levanta Astro y los controladores Nest en puertos temporales.
Comprueba sesion, catalogo, reservas, permisos, pedidos y contratos de pago mediante
HTTP. Utiliza persistencia y cargos simulados; no carga esta BD ni llama a Culqi.

En produccion, configurar `API_URL` en Vercel con la URL del backend Render
(sin el `/api` de Swagger), `PUBLIC_API_URL` con el origen publico del mismo backend
y `CORS_ORIGINS` en Render con el origen HTTPS del frontend.

Backend modular con NestJS, PostgreSQL y TypeORM. Incluye autenticaci?n JWT, cat?logo, promociones, ?rdenes, reservas, Culqi y administraci?n.

## Instalaci?n local

1. Instalar Node.js 22 o superior y PostgreSQL.
2. Ejecutar `npm ci`.
3. Copiar `.env.example` a `.env` y completar los valores. `JWT_SECRET` debe ser una cadena aleatoria de al menos 32 caracteres; no existe una clave de respaldo.
4. Crear una base vac?a y ejecutar `npm run migration:run`.
5. Opcional: configurar `SEED_ADMIN_EMAIL` y `SEED_ADMIN_PASSWORD` (m?nimo 12 caracteres) y ejecutar `npm run seed`. El seed crea una cuenta ADMIN por defecto; para el primer acceso de administracion global, configurar tambien `SEED_ADMIN_ROLE=superadmin` antes de ejecutarlo. Si el correo ya existe, el seed conserva su rol.
6. Ejecutar `npm run start:dev`. Swagger est? disponible en `/api`.

Las migraciones deben ejecutarse antes de arrancar la nueva versi?n tambi?n sobre bases existentes. La migraci?n de seguridad a?ade tablas de auditor?a/configuraci?n, intentos de pago y la columna de cargo de ?rdenes. No se han aplicado autom?ticamente sobre tu base. Mantener `TYPEORM_SYNC=false`; la aplicaci?n rechaza la sincronizaci?n autom?tica en producci?n.

## Integraciones

- Culqi: configurar `CULQI_SECRET_KEY`. Los cambios posteriores desde configuraci?n del superadministrador se leen desde la base en cada operaci?n.
- Chatbot: configurar `OPENROUTER_API_KEY` y `OPENROUTER_MODEL` con un identificador disponible en tu cuenta de OpenRouter.
- Correo: configurar `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` y `SMTP_FROM`. Si el servidor requiere autenticaci?n, completar `SMTP_USER` y `SMTP_PASSWORD`. Un error de correo se registra sin revertir un pago confirmado.
- Las claves guardadas en configuraci?n administrativa tienen prioridad sobre el entorno. No guardar credenciales de prueba compartidas en el c?digo.

## Comportamiento financiero

Las promociones se aplican al crear la reserva o la orden directa. Prioridad: producto, categor?a, general; en empates se usa el ID m?s antiguo. Los precios descontados se guardan como instant?nea.

Los precios del cat?logo se interpretan como precios **sin impuesto ni delivery**. El total se calcula con el subtotal descontado, `TAX_RATE` y `DELIVERY_FEE`; el m?nimo `MIN_ORDER_AMOUNT` se verifica sobre el subtotal descontado. Valores iniciales: 0.18, S/ 5 y S/ 10 respectivamente. Si tus precios ya incluyen IGV, configura `TAX_RATE=0` en el panel antes de habilitar ventas, para evitar sumarlo nuevamente.

Una orden de reserva conserva el total cotizado, sin aplicar el impuesto/delivery por segunda vez. Las reservas anteriores conservan sus totales existentes. La creaci?n de ?rdenes devuelve `totalAmount`: el frontend debe utilizar ese monto para el pago, en lugar de recalcularlo.

## Confirmaci?n y conciliaci?n de pagos

Antes de llamar a Culqi se registra un intento bajo bloqueo de la orden. Los intentos inciertos permanecen en `processing` y bloquean nuevos cobros y cambios financieros. Solo un rechazo definitivo permite otro intento.

Un proceso cada minuto intenta recuperar cargos usando su metadata y confirma orden/reserva en una transacci?n. Nunca interpreta la ausencia de un cargo como autorizaci?n para cobrar otra vez. La consulta a Culqi est? acotada a 20 p?ginas por intento; si no se puede resolver, se mantiene bloqueado para revisi?n operativa. No se garantiza disponibilidad de Culqi ni se reintenta autom?ticamente un cobro.

`GET /orders/:id/payment-status` permite al propietario consultar `orderStatus`, `paymentStatus` y `chargeId`. Un pago puede haberse cobrado aunque una respuesta HTTP sea de error: el frontend debe consultar este endpoint y no enviar otro token para repetirlo.

Integraci?n basada en la [documentaci?n oficial de cargos de Culqi](https://docs.culqi.com/es/documentacion/pagos-online/cargo-unico/cargos/) y su [referencia de API](https://apidocs.culqi.com/).

## Permisos y cambios de estado

- Roles y altas/cambios/bajas administrativas de usuarios: solo SUPERADMIN. ADMIN conserva consultas de usuarios; cada usuario puede editar su propio perfil.
- Administraci?n de reservas: ADMIN o SUPERADMIN.
- Consultas de ?rdenes: siempre restringidas al propietario, incluso al filtrar por reserva.
- La estrategia JWT consulta el estado y rol actuales del usuario en cada petici?n.
- Estado de ?rdenes: pendiente/fallida ? cancelada; pagada ? enviada ? entregada. Los pagos y reembolsos usan sus flujos espec?ficos.
- Reservas: pendiente ? aprobada/cancelada; aprobada ? cancelada; pagada ? completada. No se admite marcarla pagada manualmente.
- DELETE /reservations/:id archiva la reserva del listado administrativo mediante adminArchivedAt. Conserva su estado, el historial del cliente y las ordenes y pagos asociados. Para cancelar se utiliza PATCH con status.
- Los DTO de actualizaci?n de reserva y orden aceptan ?nicamente `status`. El perfil no permite editar roles ni fechas de aceptaci?n.
- Mantenimiento devuelve HTTP 503 para operaciones de negocio; autenticaci?n y rutas protegidas de superadministrador quedan disponibles para recuperaci?n.

## Chatbot

Admite 10 consultas por IP y minuto por proceso, mensajes de hasta 500 caracteres, tiempo m?ximo de solicitud al proveedor de 20 segundos y l?mite de 500 tokens de salida. El cat?logo enviado es una muestra de hasta 100 productos; el asistente informa que no puede confirmar los productos ausentes. En despliegues con varias r?plicas, aplicar tambi?n un l?mite compartido en el proxy o gateway. No confiar en cabeceras de IP enviadas directamente por el cliente.

## Validaci?n

- `npm run typecheck`: comprueba TypeScript incluyendo pruebas.
- `npm run build`: compila producci?n.
- `npm test -- --runInBand`: pruebas unitarias y regresiones.
- `npm run test:e2e -- --runInBand`: pruebas HTTP aisladas, sin base real ni cargos.
- `npm run lint:check`: an?lisis sin modificar archivos.
- `npm run lint`: an?lisis con correcciones autom?ticas.

Las pruebas HTTP a?slan persistencia e integraciones. Antes de desplegar, validar las migraciones en una base de pruebas PostgreSQL y el circuito Culqi en modo de prueba con credenciales propias.

## Producci?n

Ejecutar migraciones, `npm run build` y `npm run start:prod`. La salida de entrada es `dist/src/main.js`. TypeORM forma parte de las dependencias de ejecuci?n.


## Conexión con el frontend y cotización compartida

El frontend se encuentra en `C:/Miproyect/frontend`. Se conserva como repositorio independiente; Astro conecta mediante `API_URL` y su proxy `/api/backend`. Para iniciar ambos desde este repositorio: `npm run dev:full`. Si la ubicación cambia, configurar `FRONTEND_PROJECT_DIR`. Los procesos creados por ese comando se detienen juntos con Ctrl+C.

`CORS_ORIGINS` acepta los orígenes públicos del frontend separados por comas, sin rutas. No controla la autorización: las rutas privadas siguen exigiendo JWT y rol. Los valores privados de API se configuran en el servidor Astro, nunca en variables `PUBLIC_`.

`POST /products/quote` recibe `{ items: [{ productId, quantity }] }` y devuelve `currency`, `items` con precios del catálogo, `subtotal`, `tax`, `delivery`, `minimum`, `total` y `meetsMinimum`. Es una consulta sin escritura. La misma función `priceBasket` se usa al crear reservas y órdenes directas, manteniendo los bloqueos de productos durante la creación de órdenes. La cotización no reserva disponibilidad ni congela precios.

Desde el frontend, `npm run test:integration` compila este repositorio e inicia una API Nest y Astro aislados. La prueba usa controladores, validación y autenticación reales y el cálculo de cotización de esta versión; persistencia y pago se simulan. No carga `.env`, no ejecuta migraciones y no contacta Culqi. No sustituye una prueba de aceptación con PostgreSQL o la pasarela de pruebas.

Las validaciones del servidor comprueban fecha/hora de reservas, cantidades, promociones y filtros booleanos sin conversión implícita que transforme `false` en `true`. Las fechas de evento son días de calendario en Lima.


## Contacto público y rutas del frontend

`GET /settings/public` expone exclusivamente `phone`, `email` y `address`, leídos de `SUPPORT_PHONE`, `SUPPORT_EMAIL` y `SUPPORT_ADDRESS`. Ninguna credencial de integración se incluye. Las configuraciones guardadas en base tienen prioridad sobre el entorno. El endpoint de contacto sigue disponible por GET durante mantenimiento. Los valores iniciales nuevos no inventan un teléfono; verificar los valores de demostración que ya existan en la base.

El frontend incluye `npm run check:connections` para contrastar llamadas API con controladores Nest y enlaces con páginas Astro. No elimina ni considera huérfanas las rutas del backend destinadas a otros clientes; tampoco comprueba la disponibilidad de proveedores externos.

## Integracion y seguridad (30 de noviembre de 2026)

Los scripts detectan tanto las carpetas hermanas `frontend` y `backend` como
la estructura anterior anidada. Se conservan las variables `FRONTEND_PROJECT_DIR`
y `BACKEND_PROJECT_DIR` para ubicaciones personalizadas.

La aplicacion y el CLI de migraciones comparten `databaseOptions`: TLS remoto
con validacion del certificado y sincronizacion automatica desactivada en la nube.
Para una CA privada se admite `DB_SSL_CA`; nunca se desactiva su verificacion.

Login y registro limitan a 20 solicitudes por cuenta y minuto y a 300 solicitudes
por IP y minuto, por proceso. El chatbot conserva su limite de 10 por IP y minuto
mediante la misma utilidad. Las replicas requieren un limite compartido en el
proxy o gateway. No se confia en X-Forwarded-For enviado por el cliente.

ADMIN y SUPERADMIN pueden gestionar promociones y consultar el dashboard;
usuarios sin esos roles reciben 403. Roles, configuracion privada y operaciones
financieras mantienen sus restricciones de SUPERADMIN. El frontend conserva el
destino interno al iniciar sesion y valida tanto el origen como el rol antes de
redirigir. La cookie de sesion sigue siendo HttpOnly.

Se aplico `AdminArchiveReservations1793800000001` a la base Neon configurada.
Las tres migraciones quedaron registradas sin pendientes; los conteos de usuarios,
pedidos, reservas e intentos de pago y el total de pedidos permanecieron iguales.
Estas comprobaciones corresponden a la ejecucion, no al estado futuro de la BD.

La actualizacion de cualquier configuracion exige `superadminPassword`, incluso
si no es secreta. Las escrituras de configuracion, usuarios y finanzas de
SUPERADMIN tienen un limite adicional de 20 por identidad y minuto. El perfil
propio solo permite datos de contacto: el cambio de contrasena no se acepta
mediante `PATCH /users/profile`. JWT admite explicitamente HS256.
Swagger esta desactivado en produccion salvo `SWAGGER_ENABLED=true`.
