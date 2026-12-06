# Notificaciones por cuenta

El modulo Nest `NotificationsModule` proporciona una API REST para la campanita.
Los avisos se guardan en PostgreSQL: sobreviven a logout, reinicios y cambios de
dispositivo. El destinatario siempre sale de `req.user.id`, despues de validar
JWT, revocacion y cuenta activa con la estrategia existente. No hay endpoint de
creacion arbitraria ni dependencia de localStorage, cookies de notificaciones o
memoria del proceso. El frontend no se modifica con esta implementacion.

## Perfil y bienvenida

Campos requeridos: `name`, `email`, `phone`, `address`. Cada valor debe contener
al menos un caracter que no sea espacio; SQL y TypeScript usan las mismas reglas
de espacios de `String.trim()`. Los DTO existentes siguen validando los formatos
de los campos cuando se escriben. Consentimientos, imagen, rol y datos de pago
no intervienen en la completitud del perfil.

`POST /auth/login` y `GET /auth/profile` incluyen dentro de `user`:

```json
{
  "profileComplete": false,
  "missingProfileFields": ["phone", "address"]
}
```

`PATCH /users/profile` conserva su respuesta de usuario en la raiz y agrega los
mismos dos campos, con los valores posteriores a guardar. Si el perfil esta
completo devuelve `true` y `[]`. No modifica las aceptaciones legales.

Una cuenta nueva recibe un `welcome` al insertarse en `users`. La clave
`welcome:<userId>` impide duplicados. Login y consultas de perfil no generan
bienvenidas. No se crean bienvenidas retroactivas al migrar.

Cada cuenta incompleta tiene como maximo un `profile_incomplete`, con clave
`profile:<userId>`. Su `data.missingProfileFields` se actualiza al cambiar el
perfil, sin duplicar ni desmarcar la lectura en cada edicion. Al completar todos
los campos se asignan `resolvedAt` y, si faltaba, `readAt`: el recordatorio deja
de aparecer en el listado y en el contador. Marcarlo como leido por si solo no
completa el perfil. Si vuelve a faltar un campo, se reactiva la misma fila con
`resolvedAt=null`, `readAt=null` y la fecha original de creacion. La desactivacion
o baja logica resuelve el recordatorio; la reactivacion lo recalcula.

La migracion inicial crea recordatorios para cuentas activas existentes con perfil
incompleto, sin conceder consentimientos ni actualizar sus datos.

## Persistencia y transacciones

Entidad: `notifications`.

- `id`: UUID v4 generado en la base.
- `userId`: entero con FK a `users`, borrado fisico en cascada.
- `type`: `welcome`, `profile_incomplete`, `reservation_created` o
  `reservation_status_changed`.
- `title`, `message`: texto preparado por el servidor, sin HTML ni datos privados.
- `createdAt`: timestamptz con precision de milisegundos.
- `readAt`: fecha nullable. Una segunda lectura conserva la primera fecha.
- `resolvedAt`: fecha nullable usada para resolver recordatorios de perfil.
- `reservationId`: entero nullable, FK a `reservations`, `ON DELETE SET NULL`.
- `data`: objeto JSON con nombres de campos faltantes o estados anterior/nuevo.
- `eventKey`: clave unica interna, excluida de las respuestas.

Indices: clave unica de evento; `(userId, createdAt, id)` para avisos activos;
indice parcial por usuario con `readAt IS NULL AND resolvedAt IS NULL` para
contadores; indice parcial por reserva para las referencias opcionales.

No habia un bus de eventos durable en este backend. Se usan triggers PostgreSQL
en las escrituras confirmadas, dentro de la misma transaccion de negocio. Si no
se puede insertar un aviso, se revierte tambien el cambio correspondiente. Un
rollback elimina ambos. No hay una segunda escritura posterior al commit que
pueda perderse al caer el proceso. Esto tambien cubre escrituras de TypeORM con
`save`, `update` y SQL, sin duplicar integraciones en cada servicio.

La columna interna `reservations.notificationRevision` se incrementa solo cuando
cambia realmente el estado. El evento usa `reservation:<id>:<revision>`. Una
actualizacion con el mismo estado no cambia la revision ni inserta otro aviso.
La revision no se selecciona por defecto ni se serializa en la API de reservas.
No se generan eventos retrospectivos de reservas durante la migracion.

## Operaciones revisadas y cubiertas

- `ReservationsService.createReservation`: insert con `pending_review`, tipo
  `reservation_created`, estado anterior `null`.
- `ReservationsService.update`: aprobacion, cancelacion y finalizacion; incluye
  la ruta de compatibilidad `approveReservation`, que delega en `update`.
- `PaymentService.finalize`: `fully_paid`, despues de confirmar el cargo; lo usan
  tanto el pago directo como la recuperacion de pagos por conciliacion.
- `SuperadminFinanceService.forceCancelOrder`: `cancelled` cuando actualiza la
  reserva asociada.
- `SuperadminFinanceService.processCulqiRefund`: `cancelled` con reembolso total;
  un reembolso parcial no cambia la reserva y no genera aviso de estado.

Los estados existentes son `pending_review`, `approved`, `fully_paid`, `completed`
y `cancelled`. Los avisos solo contienen `previousStatus`, `newStatus` y el ID de
reserva, sin cargo, token, identificadores de reembolso o respuestas de Culqi.

`OrdersService` consulta la reserva al crear un pedido, pero no cambia su estado.
Los fallos o reintentos de pago que no confirman un cambio no notifican. Repetir
una conciliacion ya confirmada tampoco agrega un evento. El archivado de
`ReservationsService.remove` solo modifica `adminArchivedAt`, por lo que no
notifica cancelacion. El DTO administrativo permite cambiar estado; no existen
avisos inventados de cambio de fecha, hora o direccion.

Las modificaciones de perfil desde `UsersService`, el administrador especializado,
signup y el seed pasan por el mismo trigger de usuarios. Los servicios existentes
conservan sus reglas, bloqueos y transacciones.

## API para Astro

Todas las rutas necesitan `Authorization: Bearer <JWT>`. Astro debe conservar
el JWT en su cookie HttpOnly y reenviarlo desde su proxy. No exponerlo al codigo
del navegador. La API solo entrega notificaciones del usuario autenticado.

### GET /notifications?limit=20&cursor=...

Parametros de query permitidos:

- `limit`: entero decimal de 1 a 100; predeterminado 20.
- `cursor`: cadena opaca, opcional, de hasta 512 caracteres. Omitirlo en la
  primera peticion; usar exactamente el `nextCursor` recibido para continuar.

Respuesta `200`:

```json
{
  "items": [
    {
      "id": "a468ba2c-c773-4577-96bd-8bd0efba89a0",
      "type": "reservation_status_changed",
      "title": "Reserva aprobada",
      "message": "Tu reserva fue aprobada. Ya puedes realizar el pago.",
      "createdAt": "2026-12-06T15:00:00.123Z",
      "readAt": null,
      "resolvedAt": null,
      "reservationId": 66,
      "data": { "previousStatus": "pending_review", "newStatus": "approved" }
    }
  ],
  "unreadCount": 3,
  "hasMore": true,
  "nextCursor": "CADENA_OPACA_DEVUELTA_POR_EL_SERVIDOR"
}
```

Tipos: `items` es un array; `unreadCount` es entero no negativo; `hasMore` es
booleano; `nextCursor` es string o `null`. Los campos de fecha son ISO 8601 en
UTC; `readAt` y `resolvedAt` son null hasta su evento correspondiente. Los avisos
sin reserva tienen `reservationId=null`. La bienvenida usa `data={}`; el
recordatorio usa `data={"missingProfileFields":["phone","address"]}`.

Se ordena por `createdAt DESC, id DESC`. La precision de milisegundos y el ID
desempatan fechas iguales. La siguiente pagina usa una frontera exclusiva, sin
offset: no repite ni salta avisos antiguos cuando llegan otros mas recientes.
El cursor esta ligado a la cuenta y validado; no sirve como autorizacion ni
permite elegir destinatario. Se puede cambiar el limite entre paginas.

`unreadCount` cuenta todos los avisos activos no leidos de la cuenta, no solo la
pagina. Contador y pagina se leen en una transaccion de snapshot consistente.
Si no hay avisos: `items=[]`, `unreadCount=0`, `hasMore=false`, `nextCursor=null`.
Los recordatorios resueltos no se listan. Cada pagina es una nueva consulta:
pueden desaparecer avisos resueltos entre peticiones. Los eventos nuevos se
recuperan refrescando la primera pagina; no se intercalan delante del cursor.

### GET /notifications/unread-count

Sin parametros de query ni cuerpo. Respuesta `200`:

```json
{ "unreadCount": 3 }
```

### PATCH /notifications/:id/read

`id` debe ser UUID v4. Sin query; cuerpo vacio o `{}`. Devuelve `200` con
`{"notification": {...}}`, usando el mismo objeto de notificacion del listado y
`readAt` asignado. Repetir la peticion conserva la primera fecha y devuelve el
mismo aviso. Un ID ajeno y uno inexistente devuelven ambos `404`.

### PATCH /notifications/read-all

Sin query; cuerpo vacio o `{}`. Respuesta `200`:

```json
{ "updatedCount": 3 }
```

Solo modifica avisos activos no leidos de la cuenta autenticada. Una repeticion
sin avisos nuevos devuelve `updatedCount=0`. Los eventos que lleguen despues de
la actualizacion pueden seguir no leidos: volver a consultar el contador en
lugar de asumir cero en el frontend.

### Errores

- `400`: UUID, limite o cursor invalido, cursor de otra cuenta, o campos no
  permitidos como `userId` en query/cuerpo. Usa el formato Nest existente:
  `{"statusCode":400,"message":"Cursor de notificaciones invalido","error":"Bad Request"}`.
  Los errores de DTO devuelven un array de mensajes en `message`.
- `401`: JWT ausente, invalido, vencido, revocado o cuenta inactiva/eliminada.
- `404`: aviso inexistente o ajeno al marcar lectura; tambien para
  `POST /notifications`, que no esta implementado.
- `503`: el guard global existente puede bloquear estas rutas durante
  mantenimiento. Los errores de infraestructura conservan el manejo Nest.

## Despliegue y pruebas

Aplicar `1796660000000-Notifications` antes de habilitar esta version del backend.
En una base con historial correcto, usar el comando normal `npm run migration:run`
o la CLI compilada: `node node_modules/typeorm/cli.js migration:run -d dist/typeorm.config.js`.
Se requiere PostgreSQL con `gen_random_uuid()` y permisos para crear tablas,
indices, funciones y triggers en el esquema `public`, usado por el proyecto.
Mantener `TYPEORM_SYNC=false`: la sincronizacion de entidades no instala triggers.
Una base heredada creada con synchronize necesita conciliar su historial antes de
ejecutar la migracion inicial sobre sus tablas existentes.

La migracion es reversible: `down` elimina exclusivamente las estructuras de
notificaciones y su revision interna. No altera estados, perfiles ni consentimientos.
Revertirla elimina los avisos; respaldar segun el procedimiento del entorno.

Pruebas habituales: `npm run test`, `npm run test:e2e`, `npm run typecheck`,
`npm run lint:check`, `npm run build`.

Prueba completa optativa contra PostgreSQL local:

```powershell
$env:RUN_POSTGRES_NOTIFICATIONS_TESTS='true'
npm.cmd run test:e2e -- --runInBand notifications-postgres.e2e-spec.ts
Remove-Item Env:RUN_POSTGRES_NOTIFICATIONS_TESTS
```

Requiere las migraciones anteriores y los roles inicializados. Si falta la nueva
migracion, la instala solo dentro de la transaccion de prueba. Usa controllers,
JWT/revocacion, servicios y PostgreSQL reales. Simula unicamente Culqi, correo y
el destino de auditoria financiera; no realiza cargos ni envia mensajes. Todos
los fixtures se revierten al terminar. Las secuencias de IDs pueden avanzar,
como ocurre en PostgreSQL con cualquier insert revertido.

Cubre bienvenida unica, cuentas previas, consistencia de perfil, resolucion y
reactivacion, persistencia entre sesiones, lectura idempotente, aislamiento,
paginacion con empates/llegadas nuevas, creacion con cotizacion, cambios
administrativos, pago, reintento y conciliacion, finanzas, archivado, rollback
transaccional y reversibilidad de la migracion. No requiere tocar el frontend.
