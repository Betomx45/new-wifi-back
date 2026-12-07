# New WiFi API

Las cuentas, sesiones y clientes se guardan en SQLite. El servidor no crea datos de ejemplo. Hay consultas iniciales de clientes de UISP CRM; Omada, UISP Network y Clip aún no están integrados. No se realizan cambios de red ni cobros.

## Acceso

Consulta el README para crear el primer administrador. Salvo `GET /api`, `GET /api/status` y `POST /api/auth/login`, las rutas requieren una cookie de sesión. Las solicitudes que modifican datos requieren el encabezado `Origin` configurado en `FRONTEND_ORIGIN`.

```
POST /api/auth/login       { "username": "...", "password": "...", "remember": false }
POST /api/auth/logout
GET  /api/auth/me
PUT  /api/auth/profile     { "name": "...", "email": "...", "phone": "...", "address": "..." }
PUT  /api/auth/password    { "current": "...", "next": "..." }
GET  /api/auth/users       (administrador)
POST /api/auth/users       (administrador; { "username": "...", "password": "...", "role": "customer", "customerId": "..." }
                            o { "username": "...", "password": "...", "role": "admin", "name": "...", "email": "..." })
PUT  /api/auth/users/:id   (administrador; username, password opcional y, para administradores, name y email)
DELETE /api/auth/users/:id (administrador)
```

## Clientes

```
GET    /api/customers       (administrador)
POST   /api/customers       (administrador; { "name": "...", "email": "...", "phone": "...", "address": "...", "staticIp": "192.0.2.10" })
GET    /api/customers/:id   (administrador o cliente propietario)
PUT    /api/customers/:id   (administrador; nombre, correo, teléfono, dirección e IP estática)
DELETE /api/customers/:id   (administrador)
```

`staticIp` es opcional, solo acepta IPv4 y puede limpiarse con una cadena vacía. Se guarda en el perfil local y debe ser única para permitir el control de servicio Omada.

## Control de acceso Omada

Las siguientes rutas requieren una sesión de administrador. Los cambios se aplican exclusivamente a la entrada IPv4 del cliente en Authentication-Free Client; no cambian la configuración global del portal ni otras políticas.

```
GET  /api/access-control/customers/:customerId/status
GET  /api/access-control/customers/status (administrador; estado de todas las cuentas locales)
POST /api/access-control/customers/:customerId/suspend
POST /api/access-control/customers/:customerId/reactivate
GET  /api/access-control/customers/subscribers
POST /api/access-control/customers/subscribers/:subscriberId/ips/:ip/suspend
POST /api/access-control/customers/subscribers/:subscriberId/ips/:ip/reactivate
```

La tabla de **Suspensiones** toma suscriptores de UISP Network (`GET /sites`): cruza `ucrm.client` con `description.ipAddresses` y compara cada IPv4 exacta con las políticas IP de Authentication-Free Client de Omada. No usa el estado administrativo de UISP para decidir si el servicio está activo. Se omiten clientes archivados o prospectos, IPs inválidas, asociaciones ambiguas y entradas sin un suscriptor verificable; etiquetas de repetidor/Starlink también se excluyen. La tabla muestra una fila por IP asociada.

Las operaciones de suscriptor vuelven a consultar UISP antes de modificar Omada para confirmar que esa IP sigue asociada de forma única al suscriptor. Sus estados y locks se guardan aparte de las cuentas locales; la bitácora usa la misma tabla de auditoría.

El estado reporta `desiredStatus` (`ACTIVE` o `SUSPENDED`), `actualStatus` (`ACTIVE`, `SUSPENDED`, `UNKNOWN` o `ERROR`) y `operationSource` (`MANUAL` en esta entrega). Suspender elimina la entrada IPv4, vuelve a leer la configuración para verificar su ausencia e intenta desconectar la sesión activa si Omada permite identificarla por IP y MAC. Reactivar agrega la entrada y vuelve a leer la configuración para verificar su presencia. La operación no se confirma como exitosa si Omada no confirma el cambio; si falla solo la desconexión de sesión, se informa como advertencia y el resultado de lista sigue verificado.

Los intentos quedan registrados en SQLite con cliente, IP, sitio, administrador, acción, hora, estado anterior/posterior, resultado de control y error. Se rechazan solicitudes simultáneas para el mismo cliente o IP. La actualización o eliminación del cliente también queda bloqueada durante la operación.

Para habilitarlo, configurar en el backend `OMADA_ENABLED=true`, `OMADA_BASE_URL`, `OMADA_ID`, `OMADA_SITE_ID`, `OMADA_CLIENT_ID` y `OMADA_CLIENT_SECRET`. Se reutilizan las credenciales Client OAuth de la integración Omada y el encabezado `Authorization: AccessToken=<accessToken>`; las credenciales permanecen en el servidor y no se exponen a Angular. La aplicación Client debe tener permisos de lectura y modificación de Access Control. Se usan los métodos documentados por Omada Controller 6.3: `GET` y `PATCH /openapi/v1/{omadacId}/sites/{siteId}/setting/access-control`; el `PATCH` conserva la configuración y las políticas de preautenticación existentes y modifica solo `freeAuthClientPolicies`. La desconexión es una llamada complementaria y no cambia la configuración global del portal.

Si `freeAuthClientEnable` está deshabilitado, las operaciones fallan explícitamente sin habilitarlo. El estado real se presenta como `UNKNOWN` mientras la función global esté deshabilitada. No se han ejecutado cambios contra el controlador real; la verificación de comportamiento del portal cautivo y recuperación de Internet requiere una prueba manual con un cliente autorizado.

La ruta heredada `PUT /api/customers/:id/service-status` sigue respondiendo 503 y no sustituye a estos endpoints.

Al modificar el nombre o correo de un cliente, también se actualiza su usuario asociado. Para eliminar un cliente, primero hay que eliminar su usuario de acceso; eliminar un usuario revoca todas sus sesiones. Un administrador no puede eliminar su propia cuenta ni restablecer su propia contraseña desde la gestión de usuarios; debe cambiarla desde su perfil. El rol y el cliente asociados a una cuenta existente no se pueden modificar.

## Integraciones pendientes

Las rutas `/api/subscriptions`, `/api/consumption`, `/api/devices` y `/api/payments`, incluidas sus subrutas, devuelven 503 para sesiones autenticadas. No deben utilizarse para simular operaciones, ni para procesar tarjetas.

Las rutas de consulta de UISP CRM y su configuración se documentan en [ISP-INTEGRATIONS.md](docs/ISP-INTEGRATIONS.md). No sincronizan ni modifican los clientes locales.
