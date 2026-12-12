# Operación local y verificación de servicios

## Jenkins

Desde la raíz del repositorio, ejecuta `python scripts/preparar-servicios-locales.py` y `docker compose -f jenkins/compose.yml up -d --build`. Abre http://127.0.0.1:8080/ con `admin`; la contraseña está en `jenkins/secrets/admin_password`, que nunca se publica.

El proyecto `cancha-go` descubre ramas del repositorio oficial. Una construcción normal valida sin tocar AWS. Para desplegar, usa el trabajo de `main`, proporciona `TF_STATE_BUCKET` y solicita explícitamente `BOOTSTRAP` y/o `DESPLEGAR`. Las aprobaciones se encuentran en el pipeline; nunca se sustituyen por `-auto-approve` sin plan revisado.

La credencial de archivo `cancha-go-aws` contiene un perfil privado `cancha-go` con `credential_process`. Un segundo alias interno obtiene la sesión del mismo login, sin consultar `default`. La caché de renovación está en una carpeta privada dedicada. La sesión de login se renueva con `aws login --profile cancha-go` al finalizar su duración máxima; prepara de nuevo los archivos privados y actualiza la credencial de Jenkins. No pegues tokens en el log ni en el chat.

`cancha-go-tfvars` contiene el archivo privado de variables. Los reportes se conservan como JUnit. Los planes binarios se eliminan después del pipeline y no se archivan como artefactos públicos.

## Grafana

Ejecuta `docker compose -f monitoreo/compose.yml up -d`. Abre http://127.0.0.1:3000/ con `admin`; la contraseña está en `monitoreo/secrets/admin_password`. El dashboard `Cancha Go — CloudWatch` tiene 29 paneles y utiliza la fuente `CloudWatch`.

Después de crear el rol de lectura aprobado:

```powershell
python scripts/configurar-grafana-aws.py --rol-arn ARN_DEL_ROL_DE_LECTURA
```

Root no puede asumir roles. Si la sesión actual es root, revisa [la propuesta mínima preparada](propuesta-acceso-grafana.md), desactivada por defecto.

El comando asume ese rol mediante `cancha-go` y guarda solo las credenciales temporales resultantes en el archivo privado de Grafana. Renovar esta sesión no otorga permisos de escritura. Completa las variables `api_id` y `distribucion_id` con `terraform output grafana_contexto`. Reinicia Grafana si el SDK mantiene en caché la sesión anterior.

Comprueba `/api/datasources/uid/cloudwatch/health` mediante una sesión autenticada y compara las dimensiones con `aws cloudwatch list-metrics --profile cancha-go`. Una conexión guardada no acredita acceso: debe devolver salud correcta y consultar métricas reales.

Un panel sin datos puede significar que no hubo errores, que la métrica aún no existe, que la región/dimensión es incorrecta o que faltan permisos. No se rellena con ceros ni números inventados. Las métricas de costos requieren habilitación de billing metrics y pueden no existir en una cuenta nueva.

## Firebase y SES

Firebase es opcional. Crea una aplicación web y configura sus valores públicos y VAPID en `firebase_web`. Guarda el JSON de la cuenta de servicio exclusivamente en el archivo privado de Terraform o en la credencial de archivo de Jenkins. El push se prueba de extremo a extremo: permiso del navegador, token registrado, endpoint SNS y recepción real.

Sin Firebase no se crea la plataforma SNS FCM. SES conserva los avisos por correo, pero el remitente debe confirmar la verificación que AWS envía a su dirección. En sandbox solo puede enviarse a destinatarios verificados. El registro en cola, la aceptación de `SendEmail` y la recepción del correo son evidencias diferentes.

## Respaldos y restauración

Revisa los jobs y recovery points en las dos regiones. La prueba de restauración requiere autorización para crear una tabla de prueba y retirarla posteriormente. Documenta duración, número de registros, claves y consistencia; no declares RPO/RTO a partir de la mera configuración.

No borres buckets, tablas, User Pools, volúmenes de Jenkins/Grafana ni estados para resolver un error. Si falla una ejecución, conserva el reporte y corrige la causa antes de repetirla.

## Despliegue parcial y reanudación

El 12 de diciembre de 2026 el bootstrap terminó, pero CloudFront rechazó crear la distribución porque AWS exige verificar la cuenta. El propietario ya solicitó esa verificación a Support. No se cambia el origen público ni se retira CloudFront para eludir ese bloqueo.

El estado remoto conserva los recursos parciales. Al recibir confirmación de AWS, se vuelve a generar el plan por Jenkins en main, usando el mismo bucket y las variables privadas; nunca se vuelve a ejecutar desde estado vacío. Se contrastan las creaciones pendientes y cualquier cambio o destrucción antes de aprobar.

Los alcances `solo-grafana` y `solo-presupuesto` son recuperaciones excepcionales del despliegue parcial con targets explícitos. Mantienen CI, validaciones y aprobación manual; omiten frontend y humo porque no son despliegues de aplicación. Para el presupuesto se usa correo directo, sin depender de la distribución o la clave de producción. La ejecución ordinaria sigue usando `ALCANCE=aplicacion` y un plan completo.

La validación usa `TF_DATA_DIR` independiente en `.terraform-validacion/` por raíz. Así un workspace que ya desplegó puede volver a validar sin cargar su configuración S3 ni pedir credenciales. El directorio `.terraform/` del despliegue y el estado remoto se conservan; los lockfiles y checksums siguen siendo obligatorios.
