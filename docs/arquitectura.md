# Arquitectura y correspondencia con el código

El diagrama general actual es `arquitectura-actual.svg`. Las imágenes heredadas del repositorio describen versiones anteriores; no deben utilizarse como evidencia del CD actual. El estado desplegado se verifica por separado.

| Servicio o flujo | Archivo de implementación | Verificación necesaria |
|---|---|---|
| CloudFront + OAC y orígenes S3/API | `infra/frontend.tf` | HTTPS, objetos privados y rutas reales |
| WAF asociado a CloudFront | `infra/waf_dominio.tf` | Asociación de ACL, métricas y logs |
| Route 53, ACM y DNSSEC opcionales | `infra/waf_dominio.tf`, `infra/dns_seguro.tf` | Solo se crean con dominio; requieren delegación DNS y DS en el registrador |
| Cognito: cliente, dueno, admin | `infra/cognito.tf`, `backend/post-registro.mjs` | Sesión real, JWT y autorización por grupo |
| HTTP API y JWT | `infra/api.tf`, `infra/locals.tf` | 5 rutas públicas y 29 privadas |
| Reglas y propietario de datos | `backend/lib/comun.mjs`, `backend/reservas.mjs`, `backend/dueno.mjs`, `backend/admin.mjs` | 401/403/409 y acceso a objetos ajenos |
| IAM por función | `infra/lambdas.tf` | Políticas del rol y errores de permisos en ejecución |
| Cifrado KMS por región | `infra/cifrado.tf`, `infra/almacenamiento_seguro.tf` | Acceso de CloudFront, Lambda, S3, logs y Backup |
| Catálogo y reservas | `infra/dynamodb.tf` | Transacciones, slots e índices |
| Streams y recordatorios | `backend/evento-aviso.mjs`, `backend/lib/recordatorios.mjs`, `infra/avisos.tf` | Reintentos, idempotencia por horario y DLQ |
| Envío de avisos | `backend/envio-avisos.mjs`, `infra/avisos.tf` | SES verificado o SNS/FCM con credencial externa |
| Copias y recuperación | `infra/respaldos.tf`, `infra/recuperacion.tf` | Jobs, recovery points y restauración controlada |
| Logs de acceso | `infra/logs_acceso.tf`, `infra/logs_s3.tf`, `infra/modulos/logs-s3/` | Entrega de logs y retención |
| CloudWatch y X-Ray | `infra/monitoreo.tf`, `backend/lib/metricas.mjs`, `infra/lambdas.tf` | Métricas de operaciones y trazas reales |
| Grafana | `infra/grafana.tf`, `monitoreo/` | Rol de consulta, datasource y dimensiones correctas |
| GitHub Actions | `.github/workflows/pruebas.yml` | Ejecución real en push y PR, sin apply |
| Jenkins | `Jenkinsfile`, `jenkins/` | Etapas, aprobaciones y SHA validado por CI |
| Estado remoto | `infra/bootstrap/main.tf` | Bucket cifrado, versionado, logs y bloqueo de S3 |

WAF es una asociación de seguridad de CloudFront. Route 53 resuelve DNS y ACM suministra certificados; ninguno es un salto intermedio del flujo HTTP. `us-east-2` conserva copias y ejecuta la sonda; no ofrece failover de la web ni restauración automática de Cognito.

Los cuatro módulos DynamoDB de `infra/terraform/` y los handlers Python son el prototipo histórico. La aplicación completa se aprovisiona exclusivamente desde `infra/`; desplegar ambos diseños produciría dos esquemas distintos, no una ampliación del actual.
