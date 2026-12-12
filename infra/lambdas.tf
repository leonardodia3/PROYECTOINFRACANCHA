# Todas las Lambdas en us-east-1 comparten un solo paquete (backend/) con handlers distintos.
# Antes de plan/apply se ejecuta: cd backend && npm ci --omit=dev
data "archive_file" "backend" {
  type        = "zip"
  source_dir  = "${path.module}/../backend"
  output_path = "${path.module}/.build/backend.zip"
  excludes    = ["test", "package-lock.json"]
}

locals {
  env_tablas = {
    PROYECTO       = var.proyecto
    TABLA_CATALOGO = aws_dynamodb_table.catalogo.name
    TABLA_RESERVAS = aws_dynamodb_table.reservas.name
  }

  env_api_extra = {
    buscar         = {}
    disponibilidad = {}
    reservas       = {}
    perfil         = { SNS_PLATAFORMA_ARN = local.habilitar_push ? aws_sns_platform_application.fcm[0].arn : "" }
    dueno          = { BUCKET_FOTOS = aws_s3_bucket.fotos.bucket }
    admin          = { USER_POOL_ID = aws_cognito_user_pool.usuarios.id }
  }

  todas_las_lambdas = concat(keys(local.lambdas_api), ["post_registro", "evento_aviso", "envio_avisos", "exporta_usuarios"])
}

# ---------------------------------------------------------------- IAM: un rol por Lambda (mínimo privilegio)
data "aws_iam_policy_document" "confianza_lambda" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "lambda" {
  for_each           = toset(local.todas_las_lambdas)
  name               = "${var.proyecto}-${replace(each.key, "_", "-")}"
  assume_role_policy = data.aws_iam_policy_document.confianza_lambda.json
}

resource "aws_iam_role_policy_attachment" "logs" {
  for_each   = aws_iam_role.lambda
  role       = each.value.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

locals {
  politicas = {
    buscar = [
      { Effect = "Allow", Action = ["dynamodb:GetItem", "dynamodb:Query"], Resource = local.tablas_arn.catalogo },
    ]
    disponibilidad = [
      { Effect = "Allow", Action = ["dynamodb:GetItem"], Resource = local.tablas_arn.catalogo },
      { Effect = "Allow", Action = ["dynamodb:Query"], Resource = local.tablas_arn.reservas },
    ]
    reservas = [
      { Effect = "Allow", Action = ["dynamodb:GetItem", "dynamodb:ConditionCheckItem"], Resource = local.tablas_arn.catalogo },
      { Effect = "Allow", Action = ["dynamodb:GetItem", "dynamodb:Query", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:ConditionCheckItem"], Resource = local.tablas_arn.reservas },
    ]
    perfil = concat([
      { Effect = "Allow", Action = ["dynamodb:GetItem", "dynamodb:Query", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem"], Resource = local.tablas_arn.reservas },
      ], local.habilitar_push ? [
      { Effect = "Allow", Action = ["sns:CreatePlatformEndpoint"], Resource = aws_sns_platform_application.fcm[0].arn },
      { Effect = "Allow", Action = ["sns:DeleteEndpoint", "sns:SetEndpointAttributes"], Resource = "arn:aws:sns:us-east-1:${local.cuenta}:endpoint/GCM/${aws_sns_platform_application.fcm[0].name}/*" },
    ] : [])
    dueno = [
      { Effect = "Allow", Action = ["dynamodb:GetItem", "dynamodb:Query", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:ConditionCheckItem"], Resource = local.tablas_arn.catalogo },
      { Effect = "Allow", Action = ["dynamodb:GetItem", "dynamodb:Query", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:ConditionCheckItem"], Resource = local.tablas_arn.reservas },
      { Effect = "Allow", Action = ["s3:PutObject"], Resource = "${aws_s3_bucket.fotos.arn}/fotos/*" },
    ]
    admin = [
      { Effect = "Allow", Action = ["dynamodb:GetItem", "dynamodb:Query", "dynamodb:PutItem", "dynamodb:UpdateItem"], Resource = local.tablas_arn.catalogo },
      { Effect = "Allow", Action = ["dynamodb:Query", "dynamodb:PutItem"], Resource = local.tablas_arn.reservas },
      { Effect = "Allow", Action = ["cognito-idp:AdminAddUserToGroup", "cognito-idp:ListUsers", "cognito-idp:AdminDisableUser", "cognito-idp:AdminEnableUser"], Resource = aws_cognito_user_pool.usuarios.arn },
    ]
    evento_aviso = [
      { Effect = "Allow", Action = ["scheduler:CreateSchedule", "scheduler:DeleteSchedule"], Resource = "arn:aws:scheduler:us-east-1:${local.cuenta}:schedule/${aws_scheduler_schedule_group.recordatorios.name}/*" },
      { Effect = "Allow", Action = ["iam:PassRole"], Resource = aws_iam_role.scheduler_recordatorios.arn },
      { Effect = "Allow", Action = ["dynamodb:GetItem"], Resource = local.tablas_arn.reservas },
      { Effect = "Allow", Action = ["sqs:SendMessage"], Resource = aws_sqs_queue.streams_dlq.arn },
      { Effect = "Allow", Action = ["dynamodb:DescribeStream", "dynamodb:GetRecords", "dynamodb:GetShardIterator", "dynamodb:ListStreams"], Resource = aws_dynamodb_table.reservas.stream_arn },
      { Effect = "Allow", Action = ["sqs:SendMessage"], Resource = aws_sqs_queue.avisos.arn },
    ]
    envio_avisos = concat([
      { Effect = "Allow", Action = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"], Resource = aws_sqs_queue.avisos.arn },
      { Effect = "Allow", Action = ["dynamodb:GetItem", "dynamodb:UpdateItem"], Resource = local.tablas_arn.reservas },
      { Effect = "Allow", Action = ["ses:SendEmail"], Resource = aws_sesv2_email_identity.remitente.arn },
    ], local.habilitar_push ? [{ Effect = "Allow", Action = ["sns:Publish"], Resource = "arn:aws:sns:us-east-1:${local.cuenta}:endpoint/GCM/${aws_sns_platform_application.fcm[0].name}/*" }] : [])
    exporta_usuarios = [
      { Effect = "Allow", Action = ["sqs:SendMessage"], Resource = aws_sqs_queue.scheduler_dlq.arn },
      { Effect = "Allow", Action = ["cognito-idp:ListUsersInGroup"], Resource = aws_cognito_user_pool.usuarios.arn },
      { Effect = "Allow", Action = ["s3:PutObject"], Resource = "${aws_s3_bucket.copia_usuarios.arn}/usuarios/*" },
    ]
  }
}

resource "aws_iam_role_policy" "lambda" {
  for_each = local.politicas
  name     = "permisos-minimos"
  role     = aws_iam_role.lambda[each.key].id
  policy   = jsonencode({ Version = "2012-10-17", Statement = each.value })
}

# ---------------------------------------------------------------- logs (retención 30 días)
resource "aws_cloudwatch_log_group" "lambda" {
  #checkov:skip=CKV_AWS_338:Retención diagnóstica de 30 días para minimizar datos personales; este curso no exige archivo de logs por un año.
  for_each          = toset(local.todas_las_lambdas)
  name              = "/aws/lambda/${var.proyecto}-${replace(each.key, "_", "-")}"
  kms_key_id        = aws_kms_key.produccion.arn
  retention_in_days = 30
}

# ---------------------------------------------------------------- Lambdas de negocio (API)
resource "aws_lambda_function" "api" {
  #checkov:skip=CKV_AWS_115:Cuenta de demostración con cuota regional verificada de 10; se usa concurrencia compartida. reservar_concurrencia solo se activa tras ampliar la cuota y validar el mínimo sin reserva.
  #checkov:skip=CKV_AWS_116:Invocaciones síncronas de API/Cognito: los errores se devuelven al llamante; una DLQ de Lambda solo cubre invocación asíncrona.
  #checkov:skip=CKV_AWS_117:Solo usa endpoints públicos de AWS con TLS e IAM; no hay recursos privados ni conectividad interna que requiera VPC o NAT.
  #checkov:skip=CKV_AWS_272:ZIP reproducible desde SHA revisado, source_code_hash y CI antes de aprobación manual; AWS Signer queda fuera del alcance académico y se documenta el riesgo de no firmar artefactos.

  reserved_concurrent_executions = var.reservar_concurrencia ? 20 : -1
  tracing_config { mode = "Active" }
  for_each         = local.lambdas_api
  function_name    = "${var.proyecto}-${each.key}"
  role             = aws_iam_role.lambda[each.key].arn
  kms_key_arn      = aws_kms_key.produccion.arn
  runtime          = "nodejs22.x"
  architectures    = ["arm64"]
  handler          = each.value.handler
  timeout          = each.value.timeout
  memory_size      = each.value.memoria
  filename         = data.archive_file.backend.output_path
  source_code_hash = data.archive_file.backend.output_base64sha256

  environment {
    variables = merge(local.env_tablas, { ORIGIN_SECRET = random_password.origen_secreto.result }, local.env_api_extra[each.key])
  }

  depends_on = [aws_cloudwatch_log_group.lambda, aws_iam_role_policy.lambda, aws_iam_role_policy.lambda_clave, aws_iam_role_policy_attachment.xray]
}

# ---------------------------------------------------------------- Lambdas internas
resource "aws_lambda_function" "post_registro" {
  #checkov:skip=CKV_AWS_115:Cuenta de demostración con cuota regional verificada de 10; se usa concurrencia compartida. reservar_concurrencia solo se activa tras ampliar la cuota y validar el mínimo sin reserva.
  #checkov:skip=CKV_AWS_116:Invocaciones síncronas de API/Cognito: los errores se devuelven al llamante; una DLQ de Lambda solo cubre invocación asíncrona.
  #checkov:skip=CKV_AWS_117:Solo usa endpoints públicos de AWS con TLS e IAM; no hay recursos privados ni conectividad interna que requiera VPC o NAT.
  #checkov:skip=CKV_AWS_272:ZIP reproducible desde SHA revisado, source_code_hash y CI antes de aprobación manual; AWS Signer queda fuera del alcance académico y se documenta el riesgo de no firmar artefactos.

  reserved_concurrent_executions = var.reservar_concurrencia ? 5 : -1
  tracing_config { mode = "Active" }
  function_name    = "${var.proyecto}-post-registro"
  role             = aws_iam_role.lambda["post_registro"].arn
  kms_key_arn      = aws_kms_key.produccion.arn
  runtime          = "nodejs22.x"
  architectures    = ["arm64"]
  handler          = "post-registro.handler"
  timeout          = 10
  filename         = data.archive_file.backend.output_path
  source_code_hash = data.archive_file.backend.output_base64sha256
  environment {
    variables = local.env_tablas
  }
  depends_on = [aws_cloudwatch_log_group.lambda["post_registro"], aws_iam_role_policy.post_registro, aws_iam_role_policy.lambda_clave["post_registro"], aws_iam_role_policy_attachment.xray["post_registro"]]
}

resource "aws_lambda_function" "evento_aviso" {
  #checkov:skip=CKV_AWS_115:Cuenta de demostración con cuota regional verificada de 10; se usa concurrencia compartida. reservar_concurrencia solo se activa tras ampliar la cuota y validar el mínimo sin reserva.
  #checkov:skip=CKV_AWS_116:Streams tiene destination_config.on_failure en aws_sqs_queue.streams_dlq; una DLQ de Lambda no controla este event source mapping.
  #checkov:skip=CKV_AWS_117:Solo usa endpoints públicos de AWS con TLS e IAM; no hay recursos privados ni conectividad interna que requiera VPC o NAT.
  #checkov:skip=CKV_AWS_272:ZIP reproducible desde SHA revisado, source_code_hash y CI antes de aprobación manual; AWS Signer queda fuera del alcance académico y se documenta el riesgo de no firmar artefactos.

  reserved_concurrent_executions = var.reservar_concurrencia ? 5 : -1
  tracing_config { mode = "Active" }
  function_name    = "${var.proyecto}-evento-aviso"
  role             = aws_iam_role.lambda["evento_aviso"].arn
  kms_key_arn      = aws_kms_key.produccion.arn
  runtime          = "nodejs22.x"
  architectures    = ["arm64"]
  handler          = "evento-aviso.handler"
  timeout          = 30
  filename         = data.archive_file.backend.output_path
  source_code_hash = data.archive_file.backend.output_base64sha256
  environment {
    variables = merge(local.env_tablas, {
      COLA_AVISOS_URL     = aws_sqs_queue.avisos.url
      COLA_AVISOS_ARN     = aws_sqs_queue.avisos.arn
      KMS_SCHEDULER_ARN   = aws_kms_key.produccion.arn
      SCHEDULER_DLQ_ARN   = aws_sqs_queue.scheduler_dlq.arn
      GRUPO_RECORDATORIOS = aws_scheduler_schedule_group.recordatorios.name
      ROL_SCHEDULER_ARN   = aws_iam_role.scheduler_recordatorios.arn
    })
  }
  depends_on = [aws_cloudwatch_log_group.lambda, aws_iam_role_policy.lambda, aws_iam_role_policy.lambda_clave, aws_iam_role_policy_attachment.xray]
}

resource "aws_lambda_function" "envio_avisos" {
  #checkov:skip=CKV_AWS_115:Cuenta de demostración con cuota regional verificada de 10; se usa concurrencia compartida. reservar_concurrencia solo se activa tras ampliar la cuota y validar el mínimo sin reserva.
  #checkov:skip=CKV_AWS_116:SQS usa redrive_policy a avisos_dlq y ReportBatchItemFailures; no invocación asíncrona de Lambda.
  #checkov:skip=CKV_AWS_117:Solo usa endpoints públicos de AWS con TLS e IAM; no hay recursos privados ni conectividad interna que requiera VPC o NAT.
  #checkov:skip=CKV_AWS_272:ZIP reproducible desde SHA revisado, source_code_hash y CI antes de aprobación manual; AWS Signer queda fuera del alcance académico y se documenta el riesgo de no firmar artefactos.

  reserved_concurrent_executions = var.reservar_concurrencia ? 5 : -1
  tracing_config { mode = "Active" }
  function_name    = "${var.proyecto}-envio-avisos"
  role             = aws_iam_role.lambda["envio_avisos"].arn
  kms_key_arn      = aws_kms_key.produccion.arn
  runtime          = "nodejs22.x"
  architectures    = ["arm64"]
  handler          = "envio-avisos.handler"
  timeout          = 30
  filename         = data.archive_file.backend.output_path
  source_code_hash = data.archive_file.backend.output_base64sha256
  environment {
    variables = merge(local.env_tablas, { SES_REMITENTE = var.ses_remitente, URL_APP = local.url_app })
  }
  depends_on = [aws_cloudwatch_log_group.lambda, aws_iam_role_policy.lambda, aws_iam_role_policy.lambda_clave, aws_iam_role_policy_attachment.xray]
}

resource "aws_lambda_function" "exporta_usuarios" {
  #checkov:skip=CKV_AWS_115:Cuenta de demostración con cuota regional verificada de 10; se usa concurrencia compartida. reservar_concurrencia solo se activa tras ampliar la cuota y validar el mínimo sin reserva.
  dead_letter_config { target_arn = aws_sqs_queue.scheduler_dlq.arn }
  #checkov:skip=CKV_AWS_117:Solo usa endpoints públicos de AWS con TLS e IAM; no hay recursos privados ni conectividad interna que requiera VPC o NAT.
  #checkov:skip=CKV_AWS_272:ZIP reproducible desde SHA revisado, source_code_hash y CI antes de aprobación manual; AWS Signer queda fuera del alcance académico y se documenta el riesgo de no firmar artefactos.

  reserved_concurrent_executions = var.reservar_concurrencia ? 5 : -1
  tracing_config { mode = "Active" }
  function_name    = "${var.proyecto}-exporta-usuarios"
  role             = aws_iam_role.lambda["exporta_usuarios"].arn
  kms_key_arn      = aws_kms_key.produccion.arn
  runtime          = "nodejs22.x"
  architectures    = ["arm64"]
  handler          = "exporta-usuarios.handler"
  timeout          = 120
  filename         = data.archive_file.backend.output_path
  source_code_hash = data.archive_file.backend.output_base64sha256
  environment {
    variables = {
      USER_POOL_ID          = aws_cognito_user_pool.usuarios.id
      BUCKET_COPIA_USUARIOS = aws_s3_bucket.copia_usuarios.bucket
      REGION_RECUPERACION   = "us-east-2"
    }
  }
  depends_on = [aws_cloudwatch_log_group.lambda, aws_iam_role_policy.lambda, aws_iam_role_policy.lambda_clave, aws_iam_role_policy_attachment.xray]
}

resource "aws_iam_role_policy_attachment" "xray" {
  for_each   = aws_iam_role.lambda
  role       = each.value.name
  policy_arn = "arn:aws:iam::aws:policy/AWSXRayDaemonWriteAccess"
}

# Política separada para romper la dependencia circular pool → trigger → política.
# El ARN wildcard queda acotado a la cuenta y región; el pool todavía no existe.
resource "aws_iam_role_policy" "post_registro" {
  name = "permisos-minimos"
  role = aws_iam_role.lambda["post_registro"].id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = ["cognito-idp:AdminAddUserToGroup"], Resource = "arn:aws:cognito-idp:us-east-1:${local.cuenta}:userpool/*" },
    { Effect = "Allow", Action = ["dynamodb:PutItem"], Resource = local.tablas_arn.reservas }
  ] })
}
