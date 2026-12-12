# Auditoría de Cancha Go — 12 de diciembre de 2026

Estado: **despliegue parcial bloqueado por verificación de cuenta en CloudFront**. El propietario autorizó bootstrap y producción con sus costos; AWS Support ya recibió la solicitud de verificación. Los reportes privados completos están en `reports/` y las capturas en `evidencias/`.

## Hallazgos y correcciones

| Hallazgo | Corrección o estado |
|---|---|
| Tres copias con raíces y esquemas diferentes | Se eligió el repositorio integrado `cancha-go-github`; se conservaron las otras copias e historial |
| GitHub Actions aplicaba Terraform automáticamente | Se retiró el workflow de despliegue; CI no usa AWS y CD corresponde a Jenkins |
| No existían Jenkins, Grafana ni Checkov en los archivos disponibles | Se implementaron Docker, inicialización segura, dashboard, IAM de lectura y escaneo reproducible |
| Node 24 y Terraform 1.9.8 en el sistema | Se verificó Node 22 y Terraform 1.10.5 con instalaciones locales aisladas |
| Sesiones AWS inválidas/expiradas | Se verificó `cancha-go`; no se utilizó default para las operaciones del proyecto |
| Fechas imposibles, horas vacías y cuerpos JSON no válidos | Validaciones y pruebas de regresión |
| Reprogramación concurrente o al mismo horario | Condiciones de versión, lectura consistente y operación sin cambios cuando corresponde |
| Penalizaciones podían perder actualizaciones | Inasistencia, perfil y auditoría se confirman atómicamente con condición sobre el perfil |
| Reserva podía fallar después de guardarse por Scheduler | Recordatorios movidos a Streams, con reintentos, nombre por horario y DLQ |
| Recordatorio antiguo después de reprogramar | El envío valida fecha/hora contra la reserva actual |
| Firebase era obligatorio aunque la documentación lo llamaba opcional | Variables opcionales coherentes, recurso condicional y frontend compatible |
| Rol de GitHub con AdministratorAccess | Retirado; Actions no despliega |
| Almacenamiento y logs incompletos | KMS regional, cifrado de colas, logs S3/CloudFront/WAF, versionado y limpieza |
| Datos y diagramas desalineados | Nuevo diagrama, matriz de servicios y flujos detallados |
| Lockfiles Windows no verificaban paquetes Linux | Checksums oficiales de Windows y Linux obtenidos; CI posterior exitoso |
| Cuota Lambda de 10 por región incompatible con reservas fijas | Concurrencia compartida en la demo y bloqueo del apply si la reserva no cabe en la cuota |
| Filtros de Checkov en Windows incluían copias temporales | Wrapper que escanea todas las fuentes publicables y conserva hashes y códigos de salida |

## Pruebas y CI verificadas

Pasaron 33 pruebas Node.js 22 y 19 Python del prototipo. Las pruebas HTTP locales son 2; se añadieron y aprobaron 3 pruebas de aislamiento de credenciales para la propuesta de Grafana. No equivalen a pruebas de integración de la aplicación desplegada. El frontend y las tres raíces Terraform validan; las advertencias de atributos obsoletos del proveedor permanecen visibles.

CI de main que autorizó el despliegue: [48972442477](https://github.com/leonardodia3/PROYECTOINFRACANCHA/actions/runs/48972442477), commit `b945a61`. También pasaron el [push de la rama](https://github.com/leonardodia3/PROYECTOINFRACANCHA/actions/runs/48971579813) y su [PR](https://github.com/leonardodia3/PROYECTOINFRACANCHA/actions/runs/48971583840). Se conserva la [primera ejecución fallida](https://github.com/leonardodia3/PROYECTOINFRACANCHA/actions/runs/48948535595), corregida con checksums oficiales Linux/Windows. Las ejecuciones de la propuesta posterior se verifican por separado en Actions.

Checkov 3.4.14 de la versión desplegada: Terraform 567 aprobados, 0 fallidos, 89 exceptuados; Dockerfile 103 aprobados y GitHub Actions 72 aprobados, sin errores de parseo. La propuesta IAM añadió dos recursos analizados: la validación local posterior pasó con 568 aprobados Terraform y las mismas 89 excepciones. Cada reporte conserva sus fuentes y hashes; no se mezclan conteos. [Justificaciones](checkov.md).

## Git y Jenkins

Se utilizó únicamente [el repositorio oficial](https://github.com/leonardodia3/PROYECTOINFRACANCHA). El [PR #1](https://github.com/leonardodia3/PROYECTOINFRACANCHA/pull/1) se integró preservando historial y commits Conventional Commits en español, sin force push. Raíz local: `cancha-go-github`; se conservaron las otras copias.

Resultados reales en Jenkins local, proyecto `cancha-go`:

| Trabajo | Resultado y alcance |
|---|---|
| Rama auditoría, build 1 | Falló al descargar un proveedor; detuvo etapas posteriores |
| Rama auditoría, build 2 | SUCCESS: pruebas, Checkov, init, fmt y validate; sin despliegue |
| main, build 1 | SUCCESS: validación del commit integrado; sin despliegue |
| main, build 2 | SUCCESS: bootstrap, plan contrastado y autorización expresa; 12 creaciones |
| main, build 3 | FAILURE: apply parcial; CloudFront devuelve 403 por verificación de cuenta; frontend y humo omitidos |

Jenkins responde en `http://127.0.0.1:8080/`. Credenciales, estados y planes no se publican ni se archivan como artefactos públicos. Los JSON/JUnit de pruebas y Checkov conservan resultados reales.

## Estado AWS

El inventario previo encontró un bucket ajeno al proyecto, que se conservó. Después del apply, el estado remoto registra **106 instancias Terraform de producción**, incluidas `random_id` y `random_password`; no representan 106 servicios independientes. El bootstrap tiene 12 instancias adicionales. El respaldo privado del estado y el resumen por tipo están en `reports/`.

Se crearon, entre otros, los buckets privados, roles y adjuntos IAM, WAF todavía sin distribución asociada, HTTP API todavía sin rutas operativas, la clave regional de recuperación, una bóveda, colas y la identidad SES. Aún faltan CloudFront y sus dependientes, incluidas las tablas y funciones de la aplicación. No se afirma que Cognito, las reservas, los respaldos o las alarmas de aplicación estén operativos.

SES devuelve `VerifiedForSendingStatus=true` y `VerificationStatus=SUCCESS`. Esto acredita el remitente, no el envío ni la recepción de avisos. Firebase permanece sin configurar.

CloudFront exige contactar a AWS Support para verificar la cuenta. La solicitud ya está pendiente. Se conservan el error y su Request ID en el reporte privado; no se repite apply hasta que AWS lo habilite. [Reanudación](operacion.md).

## Grafana y propuesta de acceso

Grafana local está saludable en `http://127.0.0.1:3000/`, con 29 paneles. La simulación IAM permite leer métricas y deniega publicar métricas, escribir S3, borrar DynamoDB o terminar EC2. Sin embargo, AWS rechazó asumir el rol desde la sesión root actual: **la conexión con CloudWatch no está verificada** y no hay métricas de aplicación acreditadas.

El usuario pidió preparar un acceso mínimo para revisión. La [propuesta](propuesta-acceso-grafana.md) está desactivada: su plan aislado crea un usuario técnico sin consola y una clave de origen, y actualiza la confianza del rol existente. No se han creado esos dos recursos ni entregado claves a Grafana. Solo las sesiones STS de una hora llegarían al contenedor.

## Costos y evidencias

Los componentes parciales ya pueden generar cargos. El presupuesto de 40 USD quedó inicialmente pendiente por una dependencia de SNS/KMS/CloudFront; se preparó su correo directo y el alcance aislado de Jenkins para recuperarlo. No se presenta como activo hasta verificar su creación. [Costos y supuestos](costos.md). Budget es una alerta, no un límite de gasto.

Se guardaron nueve pantallas funcionales locales, el diagrama en alta resolución y capturas reales de repositorio, PR, CI, Jenkins, reportes de pruebas y Grafana. El índice privado distingue el entorno y el estado de cada evidencia. [Organización](evidencias.md). Las pantallas locales no acreditan una aplicación AWS. No se simularon consolas ni se rellenaron métricas sin datos.

## Pendientes

Esperar la habilitación de CloudFront por AWS Support, revisar por separado la propuesta de identidad Grafana, completar el apply y publicar mediante Jenkins. Luego comprobar URL y salud, registro/login y tres roles, transacciones, avisos, métricas y respaldos reales. La carga de 300/500 usuarios y las destrucciones conservan su autorización independiente. No se han elaborado diapositivas.
