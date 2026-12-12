# Auditoría de Cancha Go — 12 de diciembre de 2026

Este informe documenta la preparación del proyecto. Los reportes operativos finales y las capturas privadas se guardan en `reports/` y `evidencias/`; no se declara terminado un despliegue a partir de este documento.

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

## Pruebas y verificaciones

Se ejecutaron 33 pruebas Node.js 22, 19 pruebas Python del prototipo y 2 pruebas HTTP del entorno SQLite. Pasaron. Se revisó la sintaxis JavaScript y las referencias HTML. Las tres raíces Terraform validan localmente; el proveedor AWS emite advertencias de atributos obsoletos, que no se ocultan.

El primer CI de la rama pasó pruebas y seguridad, pero falló en Terraform por checksums de Linux. Se conserva la ejecución fallida: [GitHub Actions](https://github.com/leonardodia3/PROYECTOINFRACANCHA/actions/runs/48948535595). El pipeline de Jenkins detuvo las etapas siguientes ante el fallo. Las ejecuciones exitosas posteriores deben acreditarse con sus enlaces y reportes, sin borrar estos resultados.

CI posterior a la corrección: [ejecución exitosa 48968788310](https://github.com/leonardodia3/PROYECTOINFRACANCHA/actions/runs/48968788310), commit `7f40252`. Los cambios posteriores requieren su propia ejecución.

Jenkins y Grafana arrancaron en Docker y sus contenedores respondieron saludables. El Jenkinsfile fue validado con el endpoint real del plugin declarativo. Grafana cargó su dashboard de 29 paneles; la conexión de CloudWatch requiere desplegar y asumir el rol de lectura.

Checkov conserva controles aprobados, fallidos, exceptuados y errores de parseo por framework. Los conteos definitivos se toman del reporte de la ejecución correspondiente; no se mezclan resultados que analizaron fuentes distintas o copias duplicadas. [Justificaciones por recurso](checkov.md).

## Git y archivos

Repositorio: [leonardodia3/PROYECTOINFRACANCHA](https://github.com/leonardodia3/PROYECTOINFRACANCHA). [PR de la auditoría](https://github.com/leonardodia3/PROYECTOINFRACANCHA/pull/1). No se creó otro repositorio, no se usó force push y no se reescribieron mensajes del historial existente.

Commits realizados hasta esta revisión:

```text
2a5a86d fix(auth): aceptar grupos de Cognito serializados como JSON
8218543 fix(reservas): comprobar la cancha dentro de la transacción
d3eb17c fix(fotos): firmar el tipo de archivo sin checksum vacío
45af3dc fix(admin): reconciliar aprobaciones interrumpidas por Cognito
0dab806 ci(jenkins): separar etapas y reintentar descargas transitorias
41e61df fix(infra): ordenar permisos y evitar el ciclo de Cognito
7f40252 fix(aws): adaptar la concurrencia a las cuotas de la cuenta
1cc0f28 fix(terraform): verificar proveedores para Windows y Linux
21b43e6 chore(git): conservar las validaciones previas de main
d591f8e ci(pipeline): separar validación y despliegue con aprobación
677b63e feat(monitoreo): configurar Grafana con consultas de solo lectura
90ce3d2 fix(infra): proteger datos y preparar notificaciones opcionales
1e71560 build(node): fijar la ejecución del backend en Node 22
3b1820e fix(reservas): asegurar concurrencia y reintentos de avisos
5ae1e86 Valida Terraform en GitHub Actions
565d7c5 Configura pruebas automáticas en GitHub Actions
```

Los cambios comprenden backend y pruebas, restricciones de ejecución, Terraform, CI, Jenkins, Grafana, scripts y documentación. Los nuevos commits mantienen alcance coherente y descripción en español. Las variables privadas, estados, planes, dependencias, referencias y evidencias están excluidos de Git.

## AWS, costos y evidencias

El inventario paginado con `cancha-go` no encontró recursos identificados como Cancha Go en las regiones elegidas. Se encontró un bucket ajeno al proyecto y se conservó. El inventario privado incluye la cantidad total consultada por servicio y las limitaciones del filtrado por nombre.

Se generaron planes iniciales sin aplicar, con estado local vacío, porque todavía no existe el backend remoto. El plan actualizado propone crear 12 recursos de bootstrap y 253 de producción, sin destrucciones. Sus conteos se conservan en `reports/plan-aws/*-resumen.json`. Un cambio posterior del código exige volver a planificar. Jenkins debe generar su propio plan con backend remoto después del bootstrap aprobado.

La URL de la aplicación de AWS permanece pendiente de despliegue autorizado. No se verificaron aún Cognito, datos de DynamoDB, SNS/SES/FCM, respaldos reales ni rendimiento de carga en AWS. [Costos y supuestos](costos.md).

Se capturaron nueve pantallas locales de registro, búsqueda, disponibilidad, reserva, cambio, cancelación, dueño, administración y salud; el manifiesto no registró errores JavaScript. [Organización de evidencias](evidencias.md).

## Pendientes antes de declarar completo el objetivo

Obtener Jenkins exitoso y repetir CI para el último commit, revisar el plan final y autorizar bootstrap/producción por separado. Después se debe comprobar la URL real, los tres roles, las transacciones y avisos, el rol de Grafana, las métricas y los respaldos. SES y Firebase se acreditan solo si su configuración externa está activa. La carga de 300/500 usuarios y cualquier destrucción necesitan autorización independiente.

No se han elaborado diapositivas ni se han inventado métricas, porcentajes de disponibilidad, resultados o capturas de AWS.
