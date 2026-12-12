# Evidencias y estructura del PDF

El PDF de referencia tiene 33 páginas y ejemplos de otro proyecto. Se usa su estructura de ocho secciones, sin copiar tecnologías, métricas o capturas de ese proyecto. No se han creado diapositivas.

Las capturas y reportes completos se conservan localmente en `evidencias/` y `reports/`, ambos ignorados por Git. No se publican automáticamente credenciales, datos de cuenta, planes, estados o imágenes de consolas con información sensible.

| Carpeta | Contenido que debe acreditar |
|---|---|
| `01_planteamiento_problema` | Búsqueda y funcionalidades que contextualizan la solución |
| `02_diagrama_solucion` | Diagramas exportados y correspondencia con Terraform |
| `03_herramientas_iac` | Herramientas y configuraciones utilizadas realmente |
| `04_funcionamiento_tecnico` | Aplicación, roles, API y servicios desplegados verificados |
| `05_versionado_git` | Repositorio, commits, PR y CI reales |
| `06_checkov` | Configuración, resultados y ejecución de seguridad |
| `07_grafana` | Datasource, dashboard y métricas reales |
| `08_pruebas_unitarias` | Código, ejecución y reportes de pruebas |

## Capturas locales realizadas

| Archivo | Alcance |
|---|---|
| `01_planteamiento_problema/local_busqueda_canchas.png` | Frontend local sobre SQLite temporal; 2026-12-12T06:32:19.294164+00:00 |
| `04_funcionamiento_tecnico/local_registro_formulario.png` | Frontend local sobre SQLite temporal; 2026-12-12T06:32:19.459032+00:00 |
| `04_funcionamiento_tecnico/local_cliente_disponibilidad.png` | Frontend local sobre SQLite temporal; 2026-12-12T06:32:20.993774+00:00 |
| `04_funcionamiento_tecnico/local_reserva_confirmada.png` | Frontend local sobre SQLite temporal; 2026-12-12T06:32:22.481433+00:00 |
| `04_funcionamiento_tecnico/local_reserva_reprogramada.png` | Frontend local sobre SQLite temporal; 2026-12-12T06:32:22.684085+00:00 |
| `04_funcionamiento_tecnico/local_reserva_cancelada.png` | Frontend local sobre SQLite temporal; 2026-12-12T06:32:22.889124+00:00 |
| `04_funcionamiento_tecnico/local_panel_dueno.png` | Frontend local sobre SQLite temporal; 2026-12-12T06:32:24.058749+00:00 |
| `04_funcionamiento_tecnico/local_panel_administrador.png` | Frontend local sobre SQLite temporal; 2026-12-12T06:32:25.321058+00:00 |
| `04_funcionamiento_tecnico/local_endpoint_health.png` | Frontend local sobre SQLite temporal; 2026-12-12T06:32:25.457404+00:00 |

Son capturas directas de Microsoft Edge a 1920 × 1080, con datos controlados de prueba. `manifest-local.json` conserva URL, fecha, peticiones HTTP y errores JavaScript. No son una simulación de la consola AWS ni evidencia de despliegue. Las notificaciones del emulador son locales y no prueban SNS, FCM o SES.

Las capturas de GitHub, Jenkins, Grafana y AWS deben corresponder a sus ejecuciones reales y se incorporan al índice privado final al completarse. Una pantalla de Grafana sin datos o una etapa omitida de Jenkins no se presenta como funcionamiento verificado.

Las capturas pendientes por falta de autorización o acceso se identifican en el informe final, con el comando o pantalla exactos para obtenerlas. No se fabrica una captura de VS Code, una terminal o una consola AWS mediante HTML o una imagen generada.
