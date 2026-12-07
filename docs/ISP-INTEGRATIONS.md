# Integraciones ISP: implementación parcial

Esta versión permite consultar clientes de UISP CRM y dispositivos de UISP Network. También incluye un cliente de solo lectura para dispositivos y clientes de Omada, pendiente de validación contra el controlador real y su certificado. No hay sincronización, homologación, consumo mensual, facturas ni pagos; no está lista para producción.

## Requisitos y configuración

NestJS 11 requiere Node.js 20 o superior. La aplicación usa SQLite mediante `better-sqlite3`; no se han creado tablas ni migraciones para las integraciones. El backend carga `.env` desde su directorio de trabajo. Copia `.env.example` a `.env` y establece:

```
UISP_CRM_ENABLED=true
UISP_CRM_BASE_URL=https://tu-servidor/crm/api/v1.0
UISP_CRM_API_KEY=tu-clave-de-solo-lectura
UISP_CRM_TIMEOUT=15000
UISP_CRM_CA_FILE=
```

La URL debe usar HTTPS y coincidir con un nombre o dirección IP incluido en el certificado del servidor. La CA opcional es la ruta a un archivo PEM confiable obtenido por un canal seguro; se añade a las CA del sistema. Confiar en una CA privada no corrige un certificado emitido para otro nombre. La validación TLS no se deshabilita. La clave permanece en el backend. No guardes `.env` en el repositorio. Genera una clave de lectura en UISP CRM, en la sección de claves de aplicación de seguridad.

Para conectar por IP a un UISP con certificado autofirmado cuyo SAN es `localhost`, se puede configurar `UISP_CRM_CA_FILE` con ese certificado público obtenido por un canal seguro y `UISP_CRM_TLS_SERVER_NAME=localhost`. En este modo se confía únicamente en el certificado o CA del archivo, y TLS sigue verificando la cadena y el nombre configurado. No usar certificados descargados sin verificar independientemente su identidad. Cuando el certificado cambie o caduque, debe verificarse y actualizarse el archivo. Esta opción no cambia el hostname de UISP ni la conexión de sus dispositivos.

Para Network configura `UISP_NETWORK_ENABLED`, `UISP_NETWORK_BASE_URL`, `UISP_NETWORK_API_TOKEN` y `UISP_NETWORK_TIMEOUT`. Se pueden configurar `UISP_NETWORK_CA_FILE` y `UISP_NETWORK_TLS_SERVER_NAME`. Si no se indican y Network y CRM tienen exactamente el mismo origen HTTPS, se reutiliza la configuración TLS de CRM; no se reutiliza para otros servidores. La consulta de dispositivos se verificó contra la instalación real.

Para Omada configura `OMADA_ENABLED`, `OMADA_BASE_URL` (origen HTTPS), `OMADA_ID`, `OMADA_SITE_ID`, `OMADA_CLIENT_ID`, `OMADA_CLIENT_SECRET` y `OMADA_TIMEOUT`. Para un certificado privado, `OMADA_CA_FILE` es la ruta al certificado público o CA obtenido por un canal seguro y `OMADA_TLS_SERVER_NAME` debe coincidir con su SAN. Si se configura el nombre TLS, solo se confía en el archivo indicado. En el controlador inspeccionado el SAN era `Omada`; no se ha verificado su huella mediante un canal independiente y no se ha probado la autenticación real. Sin un certificado confiable y coincidente la conexión falla explícitamente; nunca se desactiva la verificación.

Si el controlador escucha localmente en el puerto correspondiente, desde su servidor puede obtenerse el certificado público con `openssl s_client -connect 127.0.0.1:PUERTO -servername Omada -showcerts </dev/null 2>/dev/null | openssl x509 -out ~/omada-origin.pem`. Verifica su huella SHA-256 en el servidor con `openssl x509 -in ~/omada-origin.pem -noout -fingerprint -sha256`, copia el archivo por SSH al equipo del backend y comprueba que la huella coincida. Configura la ruta absoluta en `OMADA_CA_FILE` y `OMADA_TLS_SERVER_NAME=Omada`; no copies ni compartas ninguna clave privada. Si el proxy o puerto local son distintos, confirma primero la topología y el certificado servido.

Reinicia el backend desde este directorio. La aplicación arranca con CRM deshabilitado o con credenciales incompletas; `GET /api/integrations/status` indica `disabled`, `misconfigured` o `configured`. `configured` solo verifica la configuración básica, no prueba la conexión ni garantiza compatibilidad.

## Endpoints internos

Solo los administradores autenticados pueden acceder. El panel de administración consulta y muestra estos datos de UISP en modo de solo lectura, con paginación y detalle. La búsqueda se limita a la página visible. Las cuentas locales no se sincronizan ni se modifican automáticamente.

En **Clientes UISP**, un administrador puede preparar una vista previa de todos los clientes de CRM y confirmar la creación de cuentas locales. Se incluye a clientes activos e inactivos no archivados; se omiten los registros archivados, con estado de archivo desconocido, datos inválidos o posibles duplicados. El correo es opcional para clientes y puede agregarse después; no se inventan direcciones. Cada cuenta se vincula mediante el ID de CRM y utiliza el nombre `uisp-ID`. El proceso solo escribe en SQLite, nunca en CRM.

La confirmación crea el lote de forma transaccional y muestra contraseñas aleatorias individuales una sola vez. Guarda las credenciales de forma segura antes de salir y compártelas individualmente. Si la respuesta se interrumpe o se pierden las contraseñas, revisa **Usuarios** y establece otras; no se pueden recuperar. Si los datos cambian, prepara una nueva vista previa. El administrador puede revisar y eliminar individualmente las cuentas de prueba desde **Usuarios**; no se eliminan automáticamente.

El menú administrativo abre vistas separadas para CRM, UISP Network, Omada, cuentas locales y usuarios. Cada vista de integración consulta únicamente su propia fuente; los detalles se abren en un panel lateral. El resumen consulta Network y Omada por separado y permite actualizar manualmente. Cuenta únicamente los estados Network `active` y `disconnected` conocidos; los totales de Omada se muestran solo si el controlador los proporciona. Los estados de Omada se muestran tal como se reciben hasta validar su significado.

La velocidad y el consumo acumulado se indican como no disponibles en el resumen: las integraciones actuales no entregan un volumen acumulado con periodo comprobado ni una velocidad total verificada. No se suman capacidades de dispositivos para representar el tráfico total.

En el detalle de Network, la capacidad se presenta en Mbps/Gbps interpretando los valores como bits por segundo, y la utilización como porcentaje interpretándola como fracción. Esta interpretación coincide con los clientes comunitarios [LibreQoS](https://github.com/LibreQoE/LibreQoS/blob/265d26c2d29f287da64ef08e318254006f40c7af/src/rust/uisp_integration/src/uisp_types/uisp_device.rs) e [InsightAgent](https://github.com/insightfinder/InsightAgent/blob/b84589f4595283be6ca5e8ee079450b482af2ed2/uisp-agent/transform_metrics.py), pero debe confirmarse contra la versión de UISP instalada. La capacidad no equivale al tráfico real y la utilización no es consumo acumulado.

- `GET /api/integrations/status`: estado de configuración y funciones no implementadas.
- `GET /api/integrations/uisp/crm/clients?limit=100&offset=0`: consulta una página (límite entre 1 y 1000). Devuelve la lista recibida del CRM.
- `GET /api/integrations/uisp/crm/clients/:id`: consulta un cliente por ID numérico y devuelve el objeto recibido del CRM.
- `GET /api/integrations/uisp/network/devices`: dispositivos y métricas seleccionadas de Network.
- `GET /api/integrations/omada/devices?page=1&pageSize=25`: dispositivos del sitio configurado.
- `GET /api/integrations/omada/clients?page=1&pageSize=25`: consulta de clientes conectados del sitio configurado.

Todas las rutas internas son GET. UISP usa GET; Omada usa POST exclusivamente para autenticación y para la consulta de clientes de Open API v2, y GET para dispositivos. No se incluyen operaciones de modificación externa ni se siguen redirecciones. Las credenciales y los cuerpos de error externos no se devuelven ni se registran. Las respuestas inesperadas y fallos de conexión se informan como errores; el servicio deshabilitado responde 503.

## Validación de conexión

1. Confirma la versión y los permisos de la clave de solo lectura en la instalación UISP.
2. Configura la URL, clave y, si corresponde, CA privada. No compartas la clave.
3. Inicia el backend, entra como administrador y comprueba el estado. Después consulta la primera página y un ID existente usando las rutas anteriores.
4. Comprueba los campos, la paginación y los permisos frente a la documentación de tu instalación antes de usar datos reales. Valida Omada con una aplicación de permisos de lectura, un certificado confiable y el sitio correcto.

La consulta de clientes y el encabezado están documentados por [Ubiquiti](https://help.uisp.com/hc/en-us/articles/22590956856087-UISP-CRM-API-Usage). El esquema exacto de UISP 3.1.73 y el endpoint individual deben validarse contra la instalación; el catálogo de la documentación estable enlazado por Ubiquiti no estuvo accesible durante este desarrollo. El Swagger de UISP Network está disponible en `https://hostname/api-docs/`, según la misma documentación.

## Trabajo pendiente

- Validar la autenticación, las consultas y los campos de Omada Controller 6.3.0.111 contra el controlador real y su Open API; el certificado actualmente no es confiable.
- Validar los contratos de UISP CRM 3.1.73 y añadir servicios, facturas y pagos de consulta.
- Diseñar migraciones, sincronización paginada, protección ante ejecución simultánea, registros, homologación verificable y telemetría con fuente y periodo.
- Validar conexiones reales, seguridad, permisos, rendimiento y recuperación ante fallas antes de producción. No se debe inferir consumo mensual a partir de tasas instantáneas ni asociar clientes únicamente por nombre.
