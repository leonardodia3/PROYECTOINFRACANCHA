# Cancha Go

Cancha Go permite buscar canchas deportivas, consultar horarios y gestionar reservas en Perú. El pago se realiza en el complejo. El proyecto del curso de Infraestructura como Código de UPAO usa HTML, CSS y JavaScript, Lambdas de Node.js 22 y Terraform.

La reserva por llamadas o mensajes exige coordinar disponibilidad y favorece cruces de horario. Aquí cada horario se ocupa mediante una transacción: una segunda reserva del mismo slot obtiene 409. Esta es la problemática que aborda el software; no se atribuyen entrevistas ni cifras de uso que no se hayan obtenido.

**Estado al 12/12/2026:** bootstrap completado por Jenkins; producción parcial y detenida por verificación de cuenta exigida por CloudFront. AWS Support ya fue contactado. Todavía no existe una URL de aplicación verificable. [Estado y evidencias](docs/informe-auditoria.md) · [Propuesta de acceso mínimo para Grafana, sin aplicar](docs/propuesta-acceso-grafana.md) · [GitHub Actions](https://github.com/leonardodia3/PROYECTOINFRACANCHA/actions).

![Arquitectura definida en Terraform](docs/arquitectura-actual.svg)

## Arquitectura y herramientas

| Componente | Implementación |
|---|---|
| Web sin framework | `frontend/`, S3 privado y CloudFront con OAC |
| Autenticación | Cognito, autorización con código y PKCE, grupos `cliente`, `dueno`, `admin` |
| API | HTTP API Gateway, JWT en rutas privadas y verificación de origen en Lambda |
| Negocio | 6 Lambdas de API, Node.js 22 y AWS SDK v3 |
| Datos | 2 tablas DynamoDB de producción; transacciones, PITR y claves KMS |
| Avisos | DynamoDB Streams → Lambda → SQS → Lambda → SES o SNS/FCM |
| Recordatorios | Streams crea horarios idempotentes en EventBridge Scheduler; 2 horas antes |
| Recuperación | AWS Backup y S3 en `us-east-2`; no es una segunda aplicación activa |
| Seguridad | WAF asociado a CloudFront, IAM por función, buckets privados, cifrado y logs |
| CI | GitHub Actions: pruebas, frontend, Checkov, fmt y validate; sin credenciales AWS |
| CD | Jenkins local en Docker: plan, aprobación de bootstrap, aprobación de producción y humo |
| Observabilidad | CloudWatch, X-Ray y Grafana local con rol STS de solo lectura |

[Correspondencia entre arquitectura y código](docs/arquitectura.md) · [Flujos detallados](docs/flujos.md) · [Excepciones de Checkov](docs/checkov.md)

## Objetivos y alcance

Automatizar la infraestructura, conservar el historial de cambios, impedir reservas incompatibles y comprobar autenticación, permisos y avisos con pruebas reproducibles. Las cifras de 5.000 registrados, 2.000 activos, 300 simultáneos y margen de diseño de 500 son **supuestos de diseño**. No representan capacidad medida, disponibilidad demostrada ni usuarios reales. La cuenta auditada permite 10 Lambdas simultáneas por región: la demostración usa concurrencia compartida (`reservar_concurrencia = false`). Antes de autorizar una carga grande se debe revisar esta cuota y determinar si necesita ampliarse según el resultado medido.

El dominio propio, ACM, Route 53, DNSSEC y Firebase son opcionales. Con `dominio = ""` se usa la URL de CloudFront. Sin Firebase se conserva SES como canal de correo, sujeto a verificación y a las restricciones de su sandbox.

## Estructura y raíz correcta

Ejecuta los comandos desde la carpeta que contiene este README, `backend/`, `infra/` y `.git/`. En el entorno auditado esa carpeta es `cancha-go-github`, dentro de la carpeta de trabajo que agrupa otras copias. Las otras copias se conservaron.

```text
backend/                 Lambdas Node.js y pruebas node:test
frontend/                Web HTML/CSS/JS y autenticación PKCE
infra/                   Única raíz Terraform para la aplicación completa
  bootstrap/             Estado remoto y su bucket de logs; aprobación independiente
  modulos/logs-s3/        Destinos privados de logs de S3
  terraform/             Prototipo histórico de staging; no desplegar junto con producción
Jenkinsfile              Pipeline de CD y validación
jenkins/                 Imagen, Compose e inicialización segura de Jenkins
monitoreo/               Grafana, datasource y dashboard de CloudWatch
pruebas/                 Emulador local SQLite, pruebas HTTP y escenario k6
scripts/                 Validadores, evidencias y preparación local
.github/workflows/       CI en push, PR y ejecución manual
reports/                 Resultados privados, ignorados por Git
evidencias/              Capturas privadas organizadas por el PDF, ignoradas por Git
referencias/             Material de consulta privado, ignorado por Git
```

El backend Python de `backend/functions/` y las cuatro tablas del módulo histórico pertenecen al prototipo anterior. Sus pruebas se conservan. No son las funciones ni el esquema de datos que utiliza la aplicación serverless actual.

## Requisitos e instalación

Windows con PowerShell, Git, Node.js **22**, npm, Python 3.12/3.13, AWS CLI v2 con `aws login`, Terraform >= 1.10 y Docker Desktop con motor Linux funcional. k6 y Playwright se usan para las verificaciones complementarias.

```powershell
node --version
terraform version
docker info
aws login --profile cancha-go
aws sts get-caller-identity --profile cancha-go
npm.cmd ci --prefix backend
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements-security.txt
.venv\Scripts\python.exe scripts/validar-local.py
```

`validar-local.py` necesita que las tres raíces Terraform estén inicializadas. Inicializarlas con `terraform -chdir=RUTA init -backend=false -input=false -lockfile=readonly` no crea recursos AWS. Las raíces son `infra`, `infra/bootstrap` e `infra/terraform/environments/staging`.

La sesión usa exclusivamente el perfil `cancha-go`. El `default` no se utiliza. Jenkins dispone de un perfil privado que delega la renovación a AWS CLI con `credential_process`; la sesión completa de login tiene una duración limitada y debe renovarse con `aws login` cuando termine.

## Ejecutar el entorno local

```powershell
python pruebas/local.py
```

Abre http://127.0.0.1:8001/. Crea una cuenta, consulta su código local con `python pruebas/local.py --ver-correos CORREO` y confirma el correo. Para crear el administrador local, usa `python pruebas/local.py --crear-admin CORREO`; solicita la contraseña en la terminal.

La base `.cancha-go/estado.sqlite3` es persistente y privada. El emulador usa SQLite y correo capturado localmente; no sustituye la prueba de Cognito, DynamoDB, SNS ni SES.

Para capturas reproducibles del frontend con una base temporal:

```powershell
.venv\Scripts\python.exe -m pip install -r requirements-evidencias.txt
.venv\Scripts\python.exe scripts/capturar-evidencias-locales.py
```

Requiere Microsoft Edge instalado. Las cuentas son de prueba, la contraseña es aleatoria y la base temporal se elimina al terminar. [Índice y límites de las evidencias](docs/evidencias.md).

## Configuración privada

Copia `infra/terraform.tfvars.example` a `infra/terraform.tfvars` y completa los correos. No lo añadas a Git. Para esta demostración se usa CloudFront sin dominio y Firebase desactivado:

```hcl
dominio                  = ""
firebase_web             = null
fcm_service_account_json = ""
```

Si se activa Firebase, hay que configurar **ambas** variables. `firebase_web` contiene la configuración pública web y la clave VAPID; `fcm_service_account_json` contiene una cuenta de servicio privada. Nunca guardes esta última en el frontend, Git o capturas.

## Jenkins y despliegue

```powershell
python scripts/preparar-servicios-locales.py
docker compose -f jenkins/compose.yml up -d --build
```

Jenkins escucha solo en http://127.0.0.1:8080/. El usuario inicial es `admin`; su contraseña aleatoria está en el archivo privado `jenkins/secrets/admin_password`. La inicialización configura seguridad, credenciales de archivo y un proyecto multibranch que lee el repositorio oficial. No monta el socket de Docker ni habilita registro de usuarios.

Los parámetros `DESPLEGAR` y `BOOTSTRAP` valen `false` por defecto. El CD solo puede ejecutarse en `main`, sobre el mismo SHA cuyo CI haya aprobado y siempre que main no haya avanzado. El pipeline se detiene cuando fallan pruebas, Checkov, fmt, validate o la comprobación de CI.

1. Revisar inventario, costos y plan de bootstrap. Su aprobación es independiente de la aplicación.
2. Crear el backend remoto **solo después de autorizarlo** y conservar el nombre del bucket.
3. Jenkins inicializa el backend remoto con bloqueo S3, genera un nuevo plan y solicita la aprobación de producción.
4. Aplica exactamente ese plan, publica el frontend, espera la invalidación de CloudFront y comprueba `/api/health`.

Las credenciales y los planes no se publican como artefactos. Jenkins conserva los reportes JUnit y la respuesta de salud. El bloqueo remoto y `disableConcurrentBuilds()` impiden escrituras simultáneas desde el trabajo de producción. GitHub Actions no tiene un workflow que haga apply.

`scripts/preparar-plan-local.py` permite revisar el primer aprovisionamiento con estado vacío sin crear el bucket de estado. Guarda los planes en `reports/plan-aws/`. **Esos planes son de revisión y no se aplican:** Jenkins debe generar otros usando el backend remoto aprobado.

## Reglas de negocio y pruebas

Cliente: registro y sesión, catálogo, disponibilidad, reservas propias, cambios, cancelaciones, historial, favoritos y perfil. Dueño: sus complejos, canchas, fotos, horarios, reservas presenciales, inasistencias y reportes. Administrador: solicitudes, usuarios, bloqueos, reportes y auditoría. Un administrador necesita también el grupo `dueno` para actuar como dueño; el backend no le concede ese rol automáticamente.

- El slot se ocupa con condición y transacción de DynamoDB; un conflicto responde 409.
- Cancelar o reprogramar requiere que falten **más de 2 horas** para el inicio.
- Dos inasistencias en 30 días producen un bloqueo de reservas de 15 días. Registro, penalización y auditoría se actualizan atómicamente.
- La transacción de reserva comprueba también que no se haya aplicado un bloqueo concurrente.
- Streams programa recordatorios después del commit. Un fallo de Scheduler no convierte una reserva confirmada en un falso error de la API.
- Un recordatorio de una fecha/hora antigua no envía avisos después de una reprogramación.

```powershell
npm.cmd test --prefix backend
python -m unittest discover -s tests -v
python -m unittest discover -s pruebas -v
.venv\Scripts\python.exe scripts/verificar-checkov.py
terraform -chdir=infra fmt -check -recursive
```

Checkov analiza una copia de todos los archivos de Git y los nuevos no ignorados. Se excluyen únicamente los artefactos y secretos privados mediante `.gitignore`; no se omiten familias de controles. Sus hashes y los resultados quedan en `reports/checkov-resumen.json`. El wrapper devuelve error ante fallos de controles, errores de parseo o errores internos del analizador.

k6 conserva las etapas de 300 y 500 usuarios. Solo se ejecuta después de revisar el costo y autorizar la carga; requiere `CARGA_AUTORIZADA=SI`. El ritmo de diseño es una petición cada 6 segundos por usuario. Los umbrales del script son objetivos y solo se presentan como resultados cuando se haya ejecutado la prueba.

## Observabilidad y recuperación

```powershell
docker compose -f monitoreo/compose.yml up -d
```

Grafana escucha en http://127.0.0.1:3000/. Su contraseña está en `monitoreo/secrets/admin_password`. El dashboard usa métricas AWS y EMF de operaciones reales, sin series fabricadas. La credencial es una sesión STS del rol de consulta, no la sesión administrativa de Jenkins. [Configuración y verificación](docs/operacion.md).

Las métricas de negocio son eventos procesados al menos una vez; un reintento de Streams puede repetir un conteo. No reemplazan la conciliación de reservas de DynamoDB. Un panel vacío no significa disponibilidad del 100 % ni ausencia de errores.

PITR está activo en las tablas. AWS Backup programa copias diarias a las 03:00 de Lima, retención de 35 días y copia a `us-east-2`; la mensual del día 1 se programa a las 04:00, con retención de 365 días. El export de usuarios se ejecuta a las 03:30. La restauración es una prueba separada: configurar respaldos no demuestra que una restauración haya sido exitosa. El export de Cognito no contiene contraseñas y no restituye los mismos identificadores de usuario de manera automática.

## Costos, seguridad y límites

[Estimación reproducible y supuestos](docs/costos.md). CloudFront y WAF usan pago por uso; Terraform no contrata un plan fijo Pro. Budgets avisa al 80 % y 100 % del presupuesto configurado, pero **no corta el gasto**. Jenkins y Grafana se ejecutan en el equipo local.

Se aplican cifrado regional, mínimo privilegio por función, cuentas de servicio privadas, logs de acceso y restricciones por propietario. Las excepciones de Checkov no equivalen a controles implementados: por ejemplo, este proyecto no firma ZIP con AWS Signer y no sitúa las funciones en una VPC. Esos riesgos y motivos están documentados.

Sin dominio propio se utiliza la política de TLS del certificado predeterminado de CloudFront; con un dominio se configura `TLSv1.2_2021`. No se afirma que la modalidad de demostración imponga un mínimo personalizado de TLS.

No hay restauración regional automática de toda la aplicación, pago en línea ni evidencia de 500 usuarios concurrentes hasta ejecutar la prueba autorizada. SES requiere verificar el remitente y, en sandbox, también el destinatario. Firebase necesita una configuración externa válida para probar push real.

No ejecutes `terraform destroy`, quites protecciones contra borrado ni borres volúmenes de Docker sin revisar qué contienen y obtener autorización. El historial remoto se conserva y los nuevos cambios usan Conventional Commits con descripción en español.
