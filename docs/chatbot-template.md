# Plantilla configurable del chatbot

Proveedor, token, modelo y opciones se guardan en `system_configs`,
usando el almacenamiento de configuracion privada ya existente. Se leen de la BD
en cada consulta, en un solo SELECT. No hay modelo seleccionado ni token incluido
en la plantilla, ni fallback a credenciales IA de variables de entorno.

El estado inicial es desactivado (`enabled=false`), con proveedor `openrouter`,
modelo/token vacios, catalogo habilitado y
limite de respuesta de 500 tokens. La migracion y los reinicios agregan solo
claves faltantes: no reemplazan la configuracion que ya haya guardado el propietario.

Las claves heredadas `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `GEMINI_API_KEY` y
`CHATBOT_SYSTEM_PROMPT` se
conservan en la BD si existian, pero ya no se usan ni aparecen en la configuracion
generica. No se importan tokens de Render: el superadmin introduce expresamente
su token y modelo en el nuevo formulario. La plantilla queda desactivada hasta
que la configure y active.

## Instrucciones dentro del backend

La fuente de instrucciones es exclusivamente
`src/chatbot/prompts/system.prompt.ts`. Contiene una guia amplia del sitio:
catalogo y disponibilidad, cotizaciones y promociones, cuenta, perfil y
consentimientos, carrito y pedidos, reservas y sus estados, pagos y conciliacion,
cancelaciones y reembolsos, notificaciones, roles, contacto y limites del asistente.

Se envia como mensaje de sistema en cada consulta. Es contexto/instrucciones,
no un entrenamiento o fine-tuning del modelo, ni acceso a la base privada.
El chatbot orienta; no ejecuta pedidos, pagos, cancelaciones ni reembolsos.

El servidor agrega los contactos publicos configurados (`SUPPORT_PHONE`,
`SUPPORT_EMAIL`, `SUPPORT_ADDRESS`), sin inventar datos vacios, y el catalogo si
esta habilitado. No agrega datos personales, historial de reservas, credenciales
ni configuraciones privadas al contexto del modelo.

### Recomendaciones basadas en el catalogo

La guia incluye orientacion para recomendar segun gustos, presupuesto total o
por persona, invitados y tipo de ocasion. Pide como maximo dos aclaraciones a
la vez y sugiere opciones reales explicando sus criterios, sin inventar combos,
ventas, valoraciones, rendimientos por persona o servicios para eventos.
Las recomendaciones y calculos de precio base son orientativos; el total y las
condiciones aplicables se confirman en la cotizacion del sitio.

El contexto de productos incluye ID publico, nombre, categoria, descripcion
recortada a 300 caracteres, precio base y disponibilidad. Se priorizan coincidencias
de palabras con la consulta y, en empates, productos disponibles. Eso no significa
popularidad ni es una busqueda semantica de todo el inventario: se trabaja con
la muestra de hasta 100 productos del servicio existente.

El JSON del catalogo tiene un presupuesto de 16000 caracteres. Si se omiten
productos por el muestreo o por ese presupuesto, se marca la seleccion como
parcial. Cada descripcion recortada lleva `descriptionTruncated=true`; la ausencia
de una caracteristica no permite descartarla. Solo se envian campos publicos
explicitos y no se añaden consultas al proveedor IA para clasificar cada producto.

Los consejos sobre cantidades no asumen que una unidad equivale a una persona.
Las preferencias alimentarias se contrastan solo con informacion explicita y no
se garantizan ingredientes ni ausencia de alergenos. El bot sigue sin ejecutar
compras, reservas, pagos o cambios en la cuenta, ni conserva conversaciones.

El superadmin no puede cambiar estas instrucciones desde el formulario ni desde
las rutas genericas de configuracion. `systemPrompt` se rechaza con `400` como
campo no permitido, incluso si contiene texto valido. La antigua fila de BD se
conserva para no borrar cambios previos, pero no se lee ni se devuelve.
Para actualizar las instrucciones se modifica el archivo del backend y se
despliega una nueva version; no hace falta una nueva migracion para este cambio.

## Proveedores y alcance

- `openrouter`: `https://openrouter.ai/api/v1`.
- `openai`: `https://api.openai.com/v1`.
- `gemini`: `https://generativelanguage.googleapis.com/v1beta/openai/`.

El superadmin introduce el ID exacto de un modelo conversacional disponible para
su cuenta. No se selecciona automaticamente un modelo gratuito ni se promete
compatibilidad con modelos de decisiones, embeddings, imagenes o con cualquier
modelo que no admita Chat Completions. Las URLs son fijas en el backend; no se
acepta una baseURL arbitraria desde el cliente.

La llamada usa el SDK OpenAI ya instalado y la compatibilidad Chat Completions de
cada proveedor. Para OpenAI se envia `max_completion_tokens`; para OpenRouter y
Gemini, `max_tokens`. No se fuerza `reasoning_effort`, temperatura u otras opciones
que puedan resultar incompatibles con el modelo elegido. En OpenRouter, la politica
consulta metadatos publicos de modelos y solicita razonamiento desactivado cuando
es opcional. Si es obligatorio, usa el esfuerzo minimo anunciado cuando exista;
no manda una opcion de desactivacion incompatible. Los fragmentos de razonamiento
no se envian al cliente. El timeout de generacion es de 20 segundos y no se
reintenta automaticamente una consulta al proveedor.

Referencias oficiales de compatibilidad:
[OpenRouter](https://openrouter.ai/docs/api_reference/overview),
[OpenAI](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create),
[Gemini](https://aistudio.google.com/docs/openai).

## API administrativa

### GET /superadmin/config/chatbot

Requiere JWT valido y rol actual `SUPERADMIN`. Devuelve `200`:

```json
{
  "enabled": false,
  "provider": "openrouter",
  "model": "",
  "includeCatalog": true,
  "maxTokens": 500,
  "hasApiKey": false,
  "configured": false,
  "available": false
}
```

No contiene `apiKey`, ni una parte ni una mascara del token. El frontend debe
mostrar `hasApiKey` como indicador, manteniendo vacio el campo de reemplazo.
`configured` comprueba estructura/completitud, no la validez remota del token,
saldo, permisos del modelo o disponibilidad del proveedor.
`available = enabled && configured`.

### PATCH /superadmin/config/chatbot

Requiere JWT, rol `SUPERADMIN` y confirmacion de su contrasena actual. El guard
existente limita las modificaciones administrativas a 20 por usuario/minuto.
La actualizacion es parcial; todos los campos salvo `superadminPassword` son
opcionales. Enviar al menos una modificacion.

Ejemplo de configuracion y activacion:

```json
{
  "superadminPassword": "CONTRASENA_ACTUAL_DEL_SUPERADMIN",
  "enabled": true,
  "provider": "openrouter",
  "apiKey": "TOKEN_NUEVO_DEL_PROVEEDOR",
  "model": "ID_EXACTO_DEL_MODELO_CONVERSACIONAL",
  "includeCatalog": true,
  "maxTokens": 500
}
```

El modelo del ejemplo es un marcador; sustituirlo por un ID real.

- `enabled`, `includeCatalog`, `removeApiKey`: booleanos reales; no strings ni null.
- `provider`: `openrouter`, `openai` o `gemini`.
- `apiKey`: solo al reemplazar, de 10 a 512 caracteres ASCII alfanumericos,
  punto, guion o guion bajo. No enviar vacio, null, espacios o mascaras.
- `model`: string de hasta 200 caracteres. Admite letras/numeros y `._:/@+-`.
  Se recortan espacios exteriores. Puede estar vacio al guardar un borrador
  desactivado; no permite activar sin modelo.
- `maxTokens`: entero JSON de 64 a 4096; no enviar como string.
- `superadminPassword`: string requerido, maximo 128 caracteres.
- Campos adicionales como `systemPrompt`, `baseURL`, `userId`, `hasApiKey` o `configured` se rechazan.

Si se omite `apiKey`, se conserva el token. Si se cambia de proveedor existiendo
un token, se exige uno nuevo o `removeApiKey=true`, para evitar enviar el token
del proveedor anterior a otro destino. El formulario tambien debe pedir el
modelo correspondiente al nuevo proveedor.

Para desactivar conservando el token:

```json
{ "superadminPassword": "CONTRASENA_ACTUAL", "enabled": false }
```

Para eliminarlo explicitamente:

```json
{
  "superadminPassword": "CONTRASENA_ACTUAL",
  "enabled": false,
  "removeApiKey": true
}
```

No se puede eliminar y reemplazar la clave en la misma peticion ni activar sin
una configuracion completa. Vaciar el token no reactiva una credencial de Render.
Una vez guardado, el formulario debe limpiar token nuevo y contrasena de confirmacion.

Respuesta `200`: `{ "success": true, "config": {...} }`, con el mismo objeto seguro
del GET. No devuelve el token. Las modificaciones usan una transaccion y un bloqueo
de configuracion para que actualizaciones parciales concurrentes no se sobrescriban
con valores anteriores. Los fallos de persistencia se convierten a un error generico,
sin exponer parametros SQL. La auditoria registra campos modificados y metadatos,
no el token ni la contrasena de confirmacion.

Errores: `400` por datos invalidos, activacion incompleta o conflictos de token;
`401` por sesion invalida; `403` por rol o contrasena de confirmacion incorrectos;
`429` con `Retry-After` por limite administrativo; `503` si no se puede guardar.
Se mantiene el formato de errores Nest (`message`, `statusCode`, `error`).

Las rutas genericas `GET/PATCH /superadmin/config/:key` rechazan las claves
canonica/heredadas de IA con `400`, indicando usar el endpoint especifico. El
listado generico tampoco las incluye. Esto evita saltarse la validacion conjunta
o que un formulario antiguo reenvie una clave enmascarada.

## Chat publico

### GET /chatbot/status

Respuesta `200`: `{ "available": false }` o `{ "available": true }`. No necesita
JWT ni expone proveedor, modelo, instrucciones o token. Usarlo para ocultar o
deshabilitar el widget cuando la plantilla no este habilitada/configurada.
Si falla la consulta, no asumir disponibilidad ni entrar en un bucle de reintentos.

### POST /chatbot/ask

Conserva el contrato existente: `{ "message": "Consulta del visitante" }`.
El mensaje es un string no vacio de hasta 500 caracteres. Devuelve `201` con
`{ "reply": "Respuesta del asistente" }`. Esta ruta conserva JSON y no guarda historial:
cada peticion contiene una consulta independiente, como antes.

Si `includeCatalog=true`, se agrega contexto de hasta 100 productos con nombre,
precio en PEN y disponibilidad, con salvaguardas para catalogos parciales. No se
envian datos privados de usuarios, reservas o pagos. Con `includeCatalog=false`
no se consulta ni se envia el catalogo. La guia del sitio y los contactos publicos
siguen disponibles en ambos modos.

Se conserva la firma HMAC del proxy Astro y el rate limit existente (10 consultas
por visitante/minuto firmado, o por IP directa). No cambiar el contrato de firma.
`403` por firma invalida, `429` por limite y `503` si esta desactivado/incompleto,
si el proveedor falla o no devuelve texto. Si el proveedor limita consultas,
se devuelve `429` con `code=AI_PROVIDER_RATE_LIMIT`, no un falso `503` generico.
No se exponen errores privados del proveedor
ni credenciales. El guard global puede devolver `503` durante mantenimiento.

Cuando se habilita el catalogo tambien se agrega una lista acotada de hasta 30
promociones activas, obtenidas de `PromotionsService.findActive`, con vigencia,
tipo y valor de descuento, alcance y cantidad minima. Se identifica si la lista
es parcial. Una lista completa vacia permite informar que no figuran promociones
activas en esa consulta. Nunca se incluyen notas internas ni datos financieros.

### POST /chatbot/ask/stream

Mismo cuerpo `{ "message": "Consulta" }`, validacion, firma del proxy y rate limit.
Devuelve `200` con `Content-Type: text/event-stream; charset=utf-8`,
`Cache-Control: no-store, no-transform` y `X-Accel-Buffering: no`.

Eventos SSE, cada uno terminado por una linea en blanco:

```text
event: delta
data: {"text":"Hola "}

event: delta
data: {"text":"¿en qué puedo ayudarte?"}

event: done
data: {}

```

Solo se transmiten fragmentos de texto visible, nunca los campos de razonamiento.
El frontend concatena `text` en una misma burbuja y finaliza al recibir `done`.
Si ocurre un fallo despues del primer fragmento se emite `event: error` con un
JSON de error seguro (`statusCode`, `code`, `message`, `error`) y se cierra sin
`done`. Conservar la respuesta parcial identificandola como incompleta.

Si el proveedor falla antes de empezar a responder, se conserva un error HTTP
JSON normal (por ejemplo, `429` por cuota); no se devuelve un stream vacio exitoso.
El backend cancela la consulta cuando se desconecta el cliente y respeta la
contrapresion del transporte. No hay reintento automatico ni otro cobro por la
misma solicitud a causa de una reconexion.

El proxy Astro debe transmitir `upstream.body` directamente, preservar los headers
de streaming y propagar la cancelacion. No consumir `.json()` ni `.text()` para
una respuesta SSE exitosa: eso almacenaria toda la respuesta antes de mostrarla.
En el navegador usar `fetch` POST con `ReadableStream`, `TextDecoder` en modo
stream y un parser SSE que conserve fragmentos incompletos entre lecturas.
Un chunk de red no equivale necesariamente a un evento completo; puede haber
varios eventos juntos, JSON dividido o caracteres UTF-8 divididos. EventSource
nativo no sirve directamente para este POST con cuerpo.

Streaming reduce la espera para ver los primeros caracteres; no elimina cuotas
del proveedor ni el tiempo de razonamiento obligatorio de un modelo. Para menor
latencia seleccionar desde el superadmin un modelo conversacional que permita
desactivar razonamiento. Los cambios de modelo o token siguen siendo explicitos
del propietario; el backend no los sustituye automaticamente.

## Render, despliegue y configuracion local

### Variables necesarias en cada servicio

En Vercel, para el entorno **Production** del frontend:

```dotenv
API_URL=https://tesisbackend-btei.onrender.com
CHATBOT_PROXY_SECRET=SECRETO_PRIVADO_COMPARTIDO_DE_AL_MENOS_32_CARACTERES
```

En Render, para el backend:

```dotenv
CHATBOT_PROXY_SECRET=EL_MISMO_SECRETO_PRIVADO_QUE_EN_VERCEL
CORS_ORIGINS=https://tesis-frontend-gilt.vercel.app
```

Conservar en Render las variables existentes de JWT, PostgreSQL y otras
integraciones. `PUBLIC_API_URL` es opcional para compatibilidad/recursos, pero si
se usa debe apuntar al mismo backend. No usar localhost en el despliegue.
No renombrar la clave compartida a `PUBLIC_CHATBOT_PROXY_SECRET`.

Si ya existe una clave valida en Render, copiar exactamente ese valor a Vercel.
Si no existe en ninguno, generar una sola vez y guardar el resultado en ambos:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Hacer un nuevo despliegue del frontend despues de cambiar variables en Vercel.
En Render guardar y desplegar para aplicar cambios de entorno. Modificar `.env`
local no modifica las variables de ninguno de esos servicios.

### Diagnostico por capas

`GET /superadmin/config/chatbot/diagnostics` requiere JWT y SUPERADMIN. Devuelve
`config` (sin token), `checks`, `issues`, `providerConnectionTested=false` y
`frontendEnvironmentVerified=false`. Comprueba presencia/formato de la configuracion
en la BD de ese entorno y la clave compartida del backend. No hace inferencias
pagadas ni afirma comprobar variables del servidor Astro.

Los errores de consulta/stream incluyen codigos seguros para distinguir
`AI_DISABLED`, `AI_NOT_CONFIGURED`, `AI_PROVIDER_AUTH`, `AI_MODEL_UNAVAILABLE`,
`AI_PROVIDER_RATE_LIMIT`, `AI_TIMEOUT`, `AI_EMPTY_RESPONSE` y `AI_UNAVAILABLE`.
Se registran solo esos codigos en logs, sin errores privados del proveedor.

Si `chatbot/status` funciona pero Astro devuelve `502` incluso con un cuerpo
invalido para `chatbot/ask`, comprobar primero `CHATBOT_PROXY_SECRET` en Vercel:
la firma se prepara antes de llamar al backend. Una firma recibida pero invalida
produce `403` en Nest. Una configuracion de IA incorrecta, cuota agotada o modelo
sin respuesta solo se pueden comprobar despues de superar ese paso.

Si Render reconoce `/chatbot/ask/stream` pero el proxy Astro devuelve `404`, el
frontend debe habilitar esa ruta en `proxy-policy.ts`, firmarla tambien en el
proxy y consumir SSE en el cliente. El backend no debe desactivar las firmas
para compensar un proxy sin configurar.

Despues de desplegar este backend puedes retirar de Render:

- `OPENROUTER_API_KEY`.
- `OPENROUTER_MODEL`.
- `GEMINI_API_KEY`.
- `OPENAI_API_KEY`, si se agrego para este chatbot.
- Cualquier `CHATBOT_API_KEY` o `CHATBOT_MODEL` que se haya definido como variable
  de entorno: la nueva plantilla solo usa la BD.

Conservar **`CHATBOT_PROXY_SECRET`**: no es el token del proveedor; firma la
identidad del visitante entre el servidor Astro y el backend. Debe seguir siendo
el mismo secreto privado en ambos servicios y tener al menos 32 caracteres.
No eliminar `JWT_SECRET`, las variables de PostgreSQL, CORS ni las de Culqi/correo.
No crear variables `PUBLIC_*` con tokens de proveedores IA.

Los ajustes son por base de datos: configurar el superadmin local no configura
automaticamente produccion. Guardar el token/modelo en el panel de cada entorno.
El cambio inicial deja el chatbot fuera de servicio hasta esa configuracion.

La migracion `1796750000000-ChatbotTemplate` agrega las siete claves canonicas sin
sobrescribir valores existentes, importar tokens del entorno o borrar claves
heredadas. El arranque tambien agrega valores faltantes para instalaciones con
una tabla de configuraciones ya poblada. No requiere tablas nuevas.
Su `down` desactiva la plantilla y conserva los valores del propietario.
La migracion original tambien contenia la antigua clave de instrucciones: no
se reescribe una migracion ya aplicada. Esa fila es ahora heredada e ignorada;
las seis claves activas actuales no contienen instrucciones.

En una base con historial conciliado, ejecutar `npm run migration:run` antes del
despliegue (o la CLI con `dist/typeorm.config.js` para el build compilado).
No ejecutar una migracion inicial sobre tablas heredadas ya existentes sin
conciliar antes ese historial.

Pruebas habituales: `npm run test`, `npm run test:e2e`, `npm run typecheck`,
`npm run lint:check`, `npm run build`. La prueba optativa de persistencia real usa:

```powershell
$env:RUN_POSTGRES_CHATBOT_TESTS='true'
npm.cmd run test:e2e -- --runInBand chatbot-config-postgres.e2e-spec.ts
Remove-Item Env:RUN_POSTGRES_CHATBOT_TESTS
```

Solo acepta PostgreSQL local. Usa transacciones y revierte los fixtures; requiere
las migraciones previas y los roles inicializados. No hace llamadas a proveedores
reales. La compatibilidad de las solicitudes se verifica mediante mocks del SDK;
el token/modelo real debe corresponder a la cuenta del proveedor elegida.
