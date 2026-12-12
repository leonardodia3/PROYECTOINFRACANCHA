# Propuesta de acceso mínimo para Grafana

**Preparada para revisión; desactivada y sin aplicar.** El perfil actual `cancha-go` corresponde a root y AWS rechazó `AssumeRole` desde esa identidad. El rol existente ya permite consultar métricas y deniega escrituras en la simulación de IAM; falta una identidad que pueda asumirlo.

## Cambio propuesto

Activar `grafana_crear_usuario_local = true` crea dos recursos Terraform: `aws_iam_user.grafana_origen` y `aws_iam_access_key.grafana_origen`. El usuario técnico no tiene contraseña de consola, políticas de administración ni permisos directos de CloudWatch. Se modifica la confianza del rol de lectura existente para aceptar exclusivamente el ARN de ese usuario, con condición `aws:PrincipalArn` idéntica.

La confianza directa en un usuario de la misma cuenta permite asumir el rol sin una política adicional adjunta al usuario: [documentación de AssumeRole](https://docs.aws.amazon.com/STS/latest/APIReference/API_AssumeRole.html). El rol conserva su política de lectura; la propuesta no lo convierte en un rol de despliegue. El usuario IAM preexistente `leonardo` no se modifica.

## Manejo de credenciales y riesgo residual

La clave de origen es de larga duración: debe almacenarse únicamente en un archivo privado del host, restringido al usuario local, y en el estado remoto cifrado. No se entrega directamente al contenedor Grafana. El helper crea un perfil aislado llamado `cancha-go`, obtiene una sesión STS de una hora, elimina su configuración temporal y guarda solo esa sesión en `monitoreo/secrets/aws-credentials`.

El output `grafana_credenciales_origen` es sensible. No debe imprimirse en terminales grabadas, logs de Jenkins, capturas, GitHub ni chat. La extracción después de un apply autorizado debe escribirlo directamente en `monitoreo/secrets/credenciales-origen.json`. El archivo está ignorado por Git y fuera del montaje de credenciales de Grafana.

```powershell
python scripts/configurar-grafana-aws.py --rol-arn ARN_DEL_ROL --archivo-origen monitoreo/secrets/credenciales-origen.json
```

La clave de origen exige rotación y revocación controladas; la sesión STS expira en una hora. No hay rotación automática implementada. Si se dispone posteriormente de IAM Identity Center o de una sesión IAM válida, se prefiere ese acceso temporal y se revisa la retirada del usuario técnico, sin destruirlo automáticamente.

## Plan de revisión

El plan privado `reports/plan-grafana-propuesta/resumen.json`, consultado contra el estado remoto tras el fallo de CloudFront, propone 149 creaciones y 3 actualizaciones, sin destrucciones. De las creaciones, 147 pertenecen al despliegue ya autorizado que quedó pendiente y **2 pertenecen a esta propuesta**. Las actualizaciones corresponden al rol de Grafana y a las preferencias regionales de AWS Backup; el proveedor vuelve a mostrar estas últimas porque AWS devuelve preferencias adicionales a DynamoDB. Esas diferencias están visibles y no se ocultan.

IAM y STS no añaden una cuota mensual por estos dos recursos; las consultas de CloudWatch siguen sujetas a consumo. No se sustituye la base estimada ni se promete un gasto total. La propuesta requiere aprobación antes de activar la variable privada y ejecutar un nuevo plan por Jenkins. El plan privado no debe aplicarse directamente: Jenkins genera y revisa el suyo.

## Verificación prevista

Tres pruebas comprueban que root no reemplaza la sesión existente, que las credenciales administrativas del entorno no se heredan como origen y que solo STS llega al archivo de Grafana. Una vez autorizado y aplicado, deben probarse `AssumeRole`, la salud del datasource, las lecturas reales y la denegación de escrituras. Las métricas de la aplicación seguirán pendientes hasta completar CloudFront y el despliegue.

## Ejecución aislada preparada en Jenkins

`ALCANCE = solo-grafana` y `DESPLEGAR = true` generan un plan dirigido exclusivamente al usuario técnico, su clave y el rol/adjunto de lectura existente. Es una recuperación excepcional del despliegue parcial; conserva las validaciones, la comprobación de CI en main y el input manual. Las etapas de frontend, invalidación y humo se omiten explícitamente. No se presenta ese trabajo como despliegue completo.

Antes de ejecutarlo se requiere aprobar los dos recursos nuevos y el cambio de confianza. Solo entonces se activa `grafana_crear_usuario_local = true` en las variables privadas y en la credencial de archivo de Jenkins. Ese valor debe conservarse para que un plan futuro no proponga retirar la identidad. Después se vuelve al alcance `aplicacion` y se revisa un plan completo; no se emplean targets como procedimiento ordinario.
