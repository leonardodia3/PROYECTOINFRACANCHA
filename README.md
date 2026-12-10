# Cancha Go

Plataforma web para reservar canchas deportivas en distintas ciudades del Perú, con horarios libres en tiempo real y notificaciones push. Arquitectura serverless en AWS, definida completa en Terraform.

![Arquitectura](docs/arquitectura.png)

Vistas de detalle: [general](docs/vista1_general.png) · [reservas y datos](docs/vista2_reservas_datos.png) · [notificaciones](docs/vista3_notificaciones.png) · [regiones y operación](docs/vista4_regiones_operacion.png)

## Tecnologías

| Parte | Tecnología |
|---|---|
| Frontend | HTML, CSS y JavaScript puro (sin frameworks). Firebase SDK solo para el push |
| Backend | AWS Lambda con Node.js 22 y AWS SDK v3 |
| Infraestructura | Terraform (>= 1.10), estado remoto en S3 con bloqueo |
| CI/CD | GitHub Actions con rol IAM vía OIDC |
| Pruebas | `node:test` (backend) y k6 (carga) |

## Estructura

```
backend/            Lambdas (un solo paquete, un handler por función) y pruebas
  lib/              código compartido: respuestas, grupos, horas de Perú, claves de DynamoDB
frontend/           páginas HTML, css/ y js/ (un archivo por página)
infra/              Terraform de todo el diagrama
  bootstrap/        bucket del estado de Terraform (us-east-2), se crea una sola vez
pruebas/carga.js    prueba de carga k6 (300 y 500 usuarios simultáneos)
.github/workflows/  despliegue.yml
docs/               diagramas
```

## Dónde está cada elemento del diagrama

| Elemento del diagrama | Implementación |
|---|---|
| App web HTML, CSS y JS (pantallas según grupo) | `frontend/*.html`, `frontend/js/ui.js` (menú por grupo) |
| Route 53 `cancha-go.pe` + ACM | `infra/waf_dominio.tf` (se activa con `dominio`) |
| AWS WAF asociado a CloudFront | `infra/waf_dominio.tf` (`aws_wafv2_web_acl`, `web_acl_id` en CloudFront) |
| CloudFront (web, `/fotos/*`, `/api/*` + cabecera secreta) | `infra/frontend.tf` |
| S3 privado frontend y S3 privado fotos (versionado, OAC) | `infra/frontend.tf` |
| Cognito con grupos cliente, dueno, admin | `infra/cognito.tf`, login PKCE en `frontend/js/auth.js` |
| Lambda post-registro (grupo cliente + perfil) | `backend/post-registro.mjs` |
| API Gateway HTTP, autorizador JWT, 100 req/s, `/health` sin JWT | `infra/api.tf`, rutas en `infra/locals.tf` |
| IAM: un rol por Lambda | `infra/lambdas.tf` (`local.politicas`) |
| Lambda Reservar / reprogramar / cancelar [cliente] | `backend/reservas.mjs` (transacción que falla si el slot existe) |
| Lambda Disponibilidad [todos] | `backend/disponibilidad.mjs` |
| Lambda Buscar canchas [todos] | `backend/buscar.mjs` |
| Lambda Perfil y favoritos [el propio] | `backend/perfil.mjs` |
| Lambda Panel del dueño [sus complejos] + URL prefirmada | `backend/dueno.mjs` |
| Lambda Administración [solo admin] | `backend/admin.mjs` |
| Verificación de grupo (403) | `backend/lib/comun.mjs` (`crearHandler`) |
| DynamoDB catálogo y reservas (PITR) | `infra/dynamodb.tf` |
| DynamoDB Streams → Lambda evento → aviso | `infra/avisos.tf`, `backend/evento-aviso.mjs` |
| EventBridge Scheduler (recordatorio 2 h antes) | `infra/avisos.tf`, creado por `backend/reservas.mjs` |
| SQS cola de avisos + DLQ (3 intentos) | `infra/avisos.tf` |
| Lambda envío de avisos → SNS push / SES | `backend/envio-avisos.mjs` |
| SNS push con Firebase Cloud Messaging | `infra/avisos.tf`, `frontend/js/push.js`, `frontend/firebase-messaging-sw.js` |
| AWS Backup diario 03:00, mensual, copia a us-east-2 | `infra/respaldos.tf` |
| Lambda exporta usuarios 03:30 | `backend/exporta-usuarios.mjs`, `infra/recuperacion.tf` |
| CloudWatch (5xx, 429, p95, errores, DLQ) | `infra/monitoreo.tf` |
| AWS Budgets 32 / 40 USD + SNS alertas | `infra/monitoreo.tf` |
| us-east-2: réplica de fotos, copia de usuarios | `infra/recuperacion.tf` |
| us-east-2: estado de Terraform + bloqueo | `infra/bootstrap/main.tf`, `infra/versiones.tf` |
| us-east-2: sonda `/api/health` cada minuto, alarma, SNS | `backend/sonda.mjs`, `infra/recuperacion.tf` |
| GitHub → GitHub Actions (OIDC) → Terraform | `.github/workflows/despliegue.yml`, `infra/github_oidc.tf` |

## Entorno local persistente

Con Python 3.10 o superior, ejecuta desde la raíz del proyecto:

```powershell
py -3 pruebas/local.py
```

Abre http://127.0.0.1:8001/ y elige **Crear cuenta**. El registro exige nombre, correo, contraseña y confirmación. La contraseña requiere al menos 8 caracteres, una minúscula y un número, como en la política de Cognito del repositorio. Para ver el código de correo, abre otra terminal en la raíz y ejecuta:

```powershell
py -3 pruebas/local.py --ver-correos usuario@ejemplo.com
```

Usa el correo con el que te registraste. Tras verificar el código podrás entrar con tu contraseña. El canal de correo local captura los mensajes en SQLite.

Para habilitar la administración, crea una cuenta administrativa local desde PowerShell. El comando pide la contraseña de forma interactiva:

```powershell
py -3 pruebas/local.py --crear-admin admin@ejemplo.com
```

El catálogo empieza vacío. Registra un complejo con una cuenta de cliente, aprueba la solicitud con el administrador y agrega canchas desde el panel del dueño. A partir de ahí puedes probar reservas, cambios, cierres, fotos, favoritos, reportes y auditoría. **Mi perfil** muestra los avisos locales que habría generado una reserva.

La base `.cancha-go/estado.sqlite3` conserva cuentas, fotos y reservas entre reinicios. Al reiniciar tendrás que iniciar sesión de nuevo. Puedes usar `--db ruta.sqlite3` para trabajar con una base separada. Las contraseñas se almacenan como hashes y la base local está excluida de Git.

El frontend activa la autenticación local solo con el `config.js` que genera el servidor de localhost. En AWS, Terraform genera su propia configuración y Cognito gestiona el inicio de sesión y el correo de verificación. La base local no forma parte del despliegue. Para comprobar el backend de AWS con los mocks del repositorio, ejecuta `npm.cmd test` dentro de `backend`.

## Despliegue

### 1. Requisitos
- Cuenta de AWS, AWS CLI configurada, Terraform 1.10 o superior, Node.js 22.
- Un proyecto de Firebase (gratuito) con una app web:
  - **Configuración web** (apiKey, authDomain, projectId, messagingSenderId, appId).
  - **Cloud Messaging → Certificados push web**: generar el par de claves y copiar la clave pública (vapidKey).
  - **Cuentas de servicio → Generar nueva clave privada**: el JSON es la credencial de SNS para FCM.

### 2. Bucket del estado (una sola vez)
```bash
cd infra/bootstrap
terraform init && terraform apply
# anotar la salida bucket_estado
```

### 3. Primer despliegue desde tu computadora
El rol de GitHub Actions se crea en este paso, por eso el primero es local.
```bash
cd backend && npm ci --omit=dev && cd ..
cd infra
cp terraform.tfvars.example terraform.tfvars   # completar los valores
terraform init -backend-config="bucket=<bucket_estado>"
terraform apply
aws s3 sync ../frontend "s3://$(terraform output -raw bucket_web)" --exclude "config.js" --exclude "config.ejemplo.js"
```
Después:
- Confirmar las suscripciones de SNS que llegan al `email_alertas` (us-east-1 y us-east-2).
- Verificar el correo de `ses_remitente` y pedir a AWS salir del modo sandbox de SES.
- El administrador recibe una contraseña temporal en `admin_email`.
- Con dominio propio: registrar en NIC.pe los servidores DNS de la salida `nameservers_route53`.

### 4. GitHub Actions
En el repositorio, **Settings → Secrets and variables → Actions**:

| Tipo | Nombre | Valor |
|---|---|---|
| Secret | `AWS_ROLE_ARN` | salida `rol_github_actions_arn` |
| Secret | `FIREBASE_WEB_JSON` | `{"apiKey":"…","authDomain":"…","projectId":"…","messagingSenderId":"…","appId":"…","vapidKey":"…"}` |
| Secret | `FCM_SERVICE_ACCOUNT_JSON` | contenido del JSON de la cuenta de servicio |
| Variable | `TF_STATE_BUCKET` | salida `bucket_estado` del paso 2 |
| Variable | `EMAIL_ALERTAS`, `ADMIN_EMAIL`, `SES_REMITENTE` | correos |
| Variable | `DOMINIO` | `cancha-go.pe` o vacío |

Desde ahí, cada pull request ejecuta pruebas y `terraform plan`, y cada push a `main` aplica los cambios y publica el frontend.

## Pruebas
```bash
cd backend && npm ci && npm test                         # pruebas unitarias
k6 run -e URL=https://<url_app> -e CIUDAD=trujillo pruebas/carga.js   # carga: 300 y 500 usuarios
```

## Reglas de negocio implementadas
- Un horario no se puede reservar dos veces: la transacción de DynamoDB falla si el slot ya existe (respuesta 409).
- Cancelar o reprogramar sin penalidad hasta 2 horas antes; el recordatorio llega 2 horas antes.
- Con 2 inasistencias en 30 días, el cliente no puede reservar durante 15 días.
- Las reservas presenciales del dueño bloquean el horario igual que las web.
- El pago se hace en el complejo; la plataforma no cobra.

## Costo estimado
Unos 30 USD al mes con la carga declarada (5,000 registrados, 2,000 activos, pico de 300 simultáneos). AWS Budgets avisa a los 32 y 40 USD. Detalle en el informe del proyecto.

## Eliminar todo
Las tablas, el User Pool y el bucket del estado tienen protección contra borrado. Para destruir: desactivar `deletion_protection_enabled` y `deletion_protection`, aplicar, y luego `terraform destroy`.
