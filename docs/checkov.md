# Análisis estático y excepciones

Ejecuta `python scripts/verificar-checkov.py` desde un entorno con `requirements-security.txt`. El wrapper reúne todos los archivos registrados y nuevos no ignorados, conserva sus hashes y ejecuta Terraform, Dockerfile, GitHub Actions y análisis de secretos. No incluye dependencias, estados, planes, capturas, material de referencia ni credenciales locales ignoradas por Git.

La copia limpia evita un fallo de filtros de rutas de Checkov en Windows y evita contar dos veces el código que también está en un plan privado. No omite archivos de infraestructura publicables. El proceso falla ante controles fallidos, errores de parseo o excepciones del analizador, aunque exista un reporte parcial con cero controles fallidos.

Los resultados de cada ejecución quedan en `reports/checkov-run-*/`, con JSON, JUnit y stderr. `reports/checkov-resumen.json` contiene la lista y hashes de los archivos analizados. GitHub Actions y Jenkins usan el mismo wrapper. Los resultados iniciales, las correcciones y los resultados finales se distinguen en el informe.

## Qué no significa una excepción

Un control exceptuado no está implementado ni validado como aprobado. Las excepciones son específicas de recursos, visibles en código y sujetas a revisión. No hay `skip-check` global, `soft-fail` ni exclusión de pruebas para presentar una ejecución exitosa.

Las funciones síncronas no usan la DLQ de invocación asíncrona. Streams/SQS usan sus mecanismos de redrive. Las tareas de Scheduler que invocan Lambda sí cuentan con DLQ para los fallos posteriores a la aceptación. No hay funciones en VPC porque no acceden a redes privadas. Los ZIP no se firman con AWS Signer: CI, revisión de SHA y hash del paquete reducen riesgo, pero no equivalen a firma de artefactos.

La cuenta auditada tiene una cuota Lambda de 10 por región. La demostración usa concurrencia compartida porque las reservas fijas no caben; el pipeline comprueba la cuota antes de aplicar. El control CKV_AWS_115 queda exceptuado por ese límite verificado, no se presenta como un límite por función implementado.

Los logs se conservan por 30 días, sin un requisito de retención anual para el curso. El sitio no filtra países y la recuperación no es un origen web activo. En políticas KMS, `Resource = "*"` designa la clave que contiene la política, no todas las claves: [documentación de AWS](https://docs.aws.amazon.com/kms/latest/developerguide/key-policy-overview.html).

La entrega de logs de CloudFront usa el modelo estándar v2 de CloudWatch Logs; no `logging_config` heredado a S3. Las cabeceras se aplican con la política administrada de AWS. Se documentan los casos que el analizador no resuelve como asociaciones, en lugar de fingir recursos adicionales.

## Registro extraído del código

Un comentario puede expandirse a varias instancias de un `for_each` o a varios módulos. Por eso el número de filas siguientes puede diferir del total de controles exceptuados de una ejecución.

| Archivo y línea | Recurso | Control | Justificación literal del código |
|---|---|---|---|
| `infra/api.tf:27` | `aws_apigatewayv2_route.publicas` | `CKV_AWS_309` | Solo catálogo, disponibilidad y salud son públicos; no devuelven datos personales y pasan por CloudFront/WAF. |
| `infra/api.tf:44` | `aws_cloudwatch_log_group.api` | `CKV_AWS_338` | Retención diagnóstica de 30 días para minimizar datos personales; este curso no exige archivo de logs por un año. |
| `infra/bootstrap/main.tf:24` | `aws_s3_bucket.estado` | `CKV2_AWS_62` | No existen consumidores de eventos de objetos en el diseño; las notificaciones de negocio proceden de DynamoDB Streams. |
| `infra/bootstrap/main.tf:25` | `aws_s3_bucket.estado` | `CKV_AWS_144` | Estado remoto versionado en la región de recuperación; replicar también archivos de bloqueo no constituye una estrategia segura de failover del backend. |
| `infra/cifrado.tf:3` | `aws_iam_policy_document.clave_produccion` | `CKV_AWS_109` | Política de recurso KMS; Resource * designa únicamente la clave que contiene la política. |
| `infra/cifrado.tf:4` | `aws_iam_policy_document.clave_produccion` | `CKV_AWS_111` | Administración limitada a la cuenta; servicios sujetos a condiciones de cuenta, contexto o distribución. |
| `infra/cifrado.tf:5` | `aws_iam_policy_document.clave_produccion` | `CKV_AWS_356` | AWS KMS requiere Resource * en políticas de clave; no concede acceso a otras claves. |
| `infra/cifrado.tf:70` | `aws_iam_policy_document.clave_recuperacion` | `CKV_AWS_109` | Política de recurso KMS; Resource * designa únicamente la clave que contiene la política. |
| `infra/cifrado.tf:71` | `aws_iam_policy_document.clave_recuperacion` | `CKV_AWS_111` | Administración limitada a la cuenta; servicios sujetos a condiciones de cuenta, contexto o distribución. |
| `infra/cifrado.tf:72` | `aws_iam_policy_document.clave_recuperacion` | `CKV_AWS_356` | AWS KMS requiere Resource * en políticas de clave; no concede acceso a otras claves. |
| `infra/dns_seguro.tf:3` | `aws_iam_policy_document.dnssec` | `CKV_AWS_109` | Política de recurso KMS; Resource * significa solo la clave que contiene esta política, no todas las claves. |
| `infra/dns_seguro.tf:4` | `aws_iam_policy_document.dnssec` | `CKV_AWS_111` | La administración delegada queda limitada al root de esta cuenta y las firmas al servicio DNSSEC de su zona. |
| `infra/dns_seguro.tf:5` | `aws_iam_policy_document.dnssec` | `CKV_AWS_356` | En una política de clave KMS el recurso * representa esa misma clave. |
| `infra/dns_seguro.tf:51` | `aws_kms_key.dnssec` | `CKV_AWS_7` | AWS KMS no admite rotación automática de claves asimétricas ECC_NIST_P256 usadas por Route 53 DNSSEC. |
| `infra/dns_seguro.tf:70` | `aws_cloudwatch_log_group.dns` | `CKV_AWS_338` | Retención diagnóstica de 30 días para minimizar datos personales; este curso no exige archivo de logs por un año. |
| `infra/frontend.tf:4` | `aws_s3_bucket.web` | `CKV2_AWS_62` | No existen consumidores de eventos de objetos en el diseño; las notificaciones de negocio proceden de DynamoDB Streams. |
| `infra/frontend.tf:5` | `aws_s3_bucket.web` | `CKV_AWS_144` | Frontend reproducible desde Git y Jenkins; la recuperación consiste en volver a publicar, no en mantener otro sitio activo. |
| `infra/frontend.tf:10` | `aws_s3_bucket.fotos` | `CKV2_AWS_62` | No existen consumidores de eventos de objetos en el diseño; las notificaciones de negocio proceden de DynamoDB Streams. |
| `infra/frontend.tf:98` | `aws_cloudfront_distribution.web` | `CKV_AWS_86` | Los logs estándar v2 se configuran con aws_cloudwatch_log_delivery.cloudfront; logging_config corresponde a la entrega S3 heredada. |
| `infra/frontend.tf:99` | `aws_cloudfront_distribution.web` | `CKV_AWS_310` | us-east-2 es recuperación por respaldo, no un origen web activo; failover de escrituras API no es seguro ni parte del diseño. |
| `infra/frontend.tf:100` | `aws_cloudfront_distribution.web` | `CKV_AWS_374` | El catálogo es público y admite clientes que viajan; WAF controla abuso sin bloquear países completos. |
| `infra/frontend.tf:101` | `aws_cloudfront_distribution.web` | `CKV_AWS_174` | Sin dominio propio AWS fija la política del certificado CloudFront; con dominio se exige TLSv1.2_2021. La limitación de la demo se documenta. |
| `infra/frontend.tf:102` | `aws_cloudfront_distribution.web` | `CKV2_AWS_32` | Los tres behaviors usan la política administrada SecurityHeadersPolicy; el analizador no resuelve el ID administrado. |
| `infra/frontend.tf:103` | `aws_cloudfront_distribution.web` | `CKV2_AWS_47` | La ACL asociada incluye explícitamente AWSManagedRulesKnownBadInputsRuleSet; el analizador no conecta web_acl_id condicional con count. |
| `infra/lambdas.tf:111` | `aws_cloudwatch_log_group.lambda` | `CKV_AWS_338` | Retención diagnóstica de 30 días para minimizar datos personales; este curso no exige archivo de logs por un año. |
| `infra/lambdas.tf:120` | `aws_lambda_function.api` | `CKV_AWS_115` | Cuenta de demostración con cuota regional verificada de 10; se usa concurrencia compartida. reservar_concurrencia solo se activa tras ampliar la cuota y validar el mínimo sin reserva. |
| `infra/lambdas.tf:121` | `aws_lambda_function.api` | `CKV_AWS_116` | Invocaciones síncronas de API/Cognito: los errores se devuelven al llamante; una DLQ de Lambda solo cubre invocación asíncrona. |
| `infra/lambdas.tf:122` | `aws_lambda_function.api` | `CKV_AWS_117` | Solo usa endpoints públicos de AWS con TLS e IAM; no hay recursos privados ni conectividad interna que requiera VPC o NAT. |
| `infra/lambdas.tf:123` | `aws_lambda_function.api` | `CKV_AWS_272` | ZIP reproducible desde SHA revisado, source_code_hash y CI antes de aprobación manual; AWS Signer queda fuera del alcance académico y se documenta el riesgo de no firmar artefactos. |
| `infra/lambdas.tf:148` | `aws_lambda_function.post_registro` | `CKV_AWS_115` | Cuenta de demostración con cuota regional verificada de 10; se usa concurrencia compartida. reservar_concurrencia solo se activa tras ampliar la cuota y validar el mínimo sin reserva. |
| `infra/lambdas.tf:149` | `aws_lambda_function.post_registro` | `CKV_AWS_116` | Invocaciones síncronas de API/Cognito: los errores se devuelven al llamante; una DLQ de Lambda solo cubre invocación asíncrona. |
| `infra/lambdas.tf:150` | `aws_lambda_function.post_registro` | `CKV_AWS_117` | Solo usa endpoints públicos de AWS con TLS e IAM; no hay recursos privados ni conectividad interna que requiera VPC o NAT. |
| `infra/lambdas.tf:151` | `aws_lambda_function.post_registro` | `CKV_AWS_272` | ZIP reproducible desde SHA revisado, source_code_hash y CI antes de aprobación manual; AWS Signer queda fuera del alcance académico y se documenta el riesgo de no firmar artefactos. |
| `infra/lambdas.tf:171` | `aws_lambda_function.evento_aviso` | `CKV_AWS_115` | Cuenta de demostración con cuota regional verificada de 10; se usa concurrencia compartida. reservar_concurrencia solo se activa tras ampliar la cuota y validar el mínimo sin reserva. |
| `infra/lambdas.tf:172` | `aws_lambda_function.evento_aviso` | `CKV_AWS_116` | Streams tiene destination_config.on_failure en aws_sqs_queue.streams_dlq; una DLQ de Lambda no controla este event source mapping. |
| `infra/lambdas.tf:173` | `aws_lambda_function.evento_aviso` | `CKV_AWS_117` | Solo usa endpoints públicos de AWS con TLS e IAM; no hay recursos privados ni conectividad interna que requiera VPC o NAT. |
| `infra/lambdas.tf:174` | `aws_lambda_function.evento_aviso` | `CKV_AWS_272` | ZIP reproducible desde SHA revisado, source_code_hash y CI antes de aprobación manual; AWS Signer queda fuera del alcance académico y se documenta el riesgo de no firmar artefactos. |
| `infra/lambdas.tf:201` | `aws_lambda_function.envio_avisos` | `CKV_AWS_115` | Cuenta de demostración con cuota regional verificada de 10; se usa concurrencia compartida. reservar_concurrencia solo se activa tras ampliar la cuota y validar el mínimo sin reserva. |
| `infra/lambdas.tf:202` | `aws_lambda_function.envio_avisos` | `CKV_AWS_116` | SQS usa redrive_policy a avisos_dlq y ReportBatchItemFailures; no invocación asíncrona de Lambda. |
| `infra/lambdas.tf:203` | `aws_lambda_function.envio_avisos` | `CKV_AWS_117` | Solo usa endpoints públicos de AWS con TLS e IAM; no hay recursos privados ni conectividad interna que requiera VPC o NAT. |
| `infra/lambdas.tf:204` | `aws_lambda_function.envio_avisos` | `CKV_AWS_272` | ZIP reproducible desde SHA revisado, source_code_hash y CI antes de aprobación manual; AWS Signer queda fuera del alcance académico y se documenta el riesgo de no firmar artefactos. |
| `infra/lambdas.tf:224` | `aws_lambda_function.exporta_usuarios` | `CKV_AWS_115` | Cuenta de demostración con cuota regional verificada de 10; se usa concurrencia compartida. reservar_concurrencia solo se activa tras ampliar la cuota y validar el mínimo sin reserva. |
| `infra/lambdas.tf:226` | `aws_lambda_function.exporta_usuarios` | `CKV_AWS_117` | Solo usa endpoints públicos de AWS con TLS e IAM; no hay recursos privados ni conectividad interna que requiera VPC o NAT. |
| `infra/lambdas.tf:227` | `aws_lambda_function.exporta_usuarios` | `CKV_AWS_272` | ZIP reproducible desde SHA revisado, source_code_hash y CI antes de aprobación manual; AWS Signer queda fuera del alcance académico y se documenta el riesgo de no firmar artefactos. |
| `infra/logs_acceso.tf:2` | `aws_cloudwatch_log_group.cloudfront` | `CKV_AWS_338` | Retención diagnóstica de 30 días para minimizar datos personales; este curso no exige archivo de logs por un año. |
| `infra/logs_acceso.tf:25` | `aws_cloudwatch_log_group.waf` | `CKV_AWS_338` | Retención diagnóstica de 30 días para minimizar datos personales; este curso no exige archivo de logs por un año. |
| `infra/modulos/logs-s3/main.tf:9` | `aws_s3_bucket.logs` | `CKV_AWS_18` | Destino de logs; registrar sus propios accesos produciría un ciclo de logs. |
| `infra/modulos/logs-s3/main.tf:10` | `aws_s3_bucket.logs` | `CKV_AWS_144` | Logs diagnósticos regionales; la recuperación de datos de negocio se protege por AWS Backup y replicación de fotos. |
| `infra/modulos/logs-s3/main.tf:11` | `aws_s3_bucket.logs` | `CKV2_AWS_62` | Este bucket recibe logs de acceso y no tiene consumidores de eventos S3. |
| `infra/modulos/logs-s3/main.tf:12` | `aws_s3_bucket.logs` | `CKV_AWS_145` | SSE-S3 explícito para el destino de entrega de logs; bucket privado con política de servicio y retención limitada. |
| `infra/recuperacion.tf:7` | `aws_s3_bucket.fotos_replica` | `CKV2_AWS_62` | No existen consumidores de eventos de objetos en el diseño; las notificaciones de negocio proceden de DynamoDB Streams. |
| `infra/recuperacion.tf:80` | `aws_s3_bucket.copia_usuarios` | `CKV2_AWS_62` | No existen consumidores de eventos de objetos en el diseño; las notificaciones de negocio proceden de DynamoDB Streams. |
| `infra/recuperacion.tf:81` | `aws_s3_bucket.copia_usuarios` | `CKV_AWS_144` | Copia de Cognito ya almacenada en la región de recuperación; no requiere una tercera copia automática. |
| `infra/recuperacion.tf:176` | `aws_cloudwatch_log_group.sonda` | `CKV_AWS_338` | Retención diagnóstica de 30 días para minimizar datos personales; este curso no exige archivo de logs por un año. |
| `infra/recuperacion.tf:184` | `aws_lambda_function.sonda` | `CKV_AWS_115` | Cuenta de demostración con cuota regional verificada de 10; se usa concurrencia compartida. reservar_concurrencia solo se activa tras ampliar la cuota y validar el mínimo sin reserva. |
| `infra/recuperacion.tf:186` | `aws_lambda_function.sonda` | `CKV_AWS_117` | Solo usa endpoints públicos de AWS con TLS e IAM; no hay recursos privados ni conectividad interna que requiera VPC o NAT. |
| `infra/recuperacion.tf:187` | `aws_lambda_function.sonda` | `CKV_AWS_272` | ZIP reproducible desde SHA revisado, source_code_hash y CI antes de aprobación manual; AWS Signer queda fuera del alcance académico y se documenta el riesgo de no firmar artefactos. |
| `infra/terraform/modules/dynamodb/auditoria.tf:3` | `aws_dynamodb_table.auditoria` | `CKV_AWS_119` | Prototipo histórico de staging sin datos reales; usa SSE administrado por AWS. Producción usa CMK en infra/dynamodb.tf. |
| `infra/terraform/modules/dynamodb/canchas.tf:3` | `aws_dynamodb_table.canchas` | `CKV_AWS_119` | Prototipo histórico de staging sin datos reales; usa SSE administrado por AWS. Producción usa CMK en infra/dynamodb.tf. |
| `infra/terraform/modules/dynamodb/establecimientos.tf:3` | `aws_dynamodb_table.establecimientos` | `CKV_AWS_119` | Prototipo histórico de staging sin datos reales; usa SSE administrado por AWS. Producción usa CMK en infra/dynamodb.tf. |
| `infra/terraform/modules/dynamodb/main.tf:3` | `aws_dynamodb_table.reservas` | `CKV_AWS_119` | Prototipo histórico de staging sin datos reales; usa SSE administrado por AWS. Producción usa CMK en infra/dynamodb.tf. |
