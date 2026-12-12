# Eventos y notificaciones push:
# DynamoDB Streams -> Lambda evento->aviso -> SQS -> Lambda envío -> SNS push (FCM) / SES
# EventBridge Scheduler deja los recordatorios en la misma cola.

resource "aws_sqs_queue" "avisos_dlq" {
  sqs_managed_sse_enabled   = true
  name                      = "${var.proyecto}-avisos-dlq"
  message_retention_seconds = 1209600 # 14 días para revisar los fallidos
}

resource "aws_sqs_queue" "avisos" {
  sqs_managed_sse_enabled    = true
  name                       = "${var.proyecto}-avisos"
  visibility_timeout_seconds = 180 # 6 veces el timeout de la Lambda de envío
  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.avisos_dlq.arn
    maxReceiveCount     = 3 # tras 3 intentos fallidos pasa a la DLQ
  })
}

# Streams -> Lambda evento->aviso (solo ítems RESERVA#, no slots ni perfiles)
resource "aws_lambda_event_source_mapping" "streams" {
  event_source_arn  = aws_dynamodb_table.reservas.stream_arn
  function_name     = aws_lambda_function.evento_aviso.arn
  starting_position = "LATEST"
  batch_size        = 100
  destination_config {
    on_failure { destination_arn = aws_sqs_queue.streams_dlq.arn }
  }
  maximum_retry_attempts         = 5
  bisect_batch_on_function_error = true
  filter_criteria {
    filter {
      pattern = jsonencode({ dynamodb = { Keys = { pk = { S = [{ prefix = "RESERVA#" }] } } } })
    }
  }
}

# SQS -> Lambda envío (lotes de 10, solo se reintentan los mensajes que fallan)
resource "aws_lambda_event_source_mapping" "cola" {
  event_source_arn        = aws_sqs_queue.avisos.arn
  function_name           = aws_lambda_function.envio_avisos.arn
  batch_size              = 10
  function_response_types = ["ReportBatchItemFailures"]
}

# EventBridge Scheduler: la Lambda de reservas crea un recordatorio por reserva (2 h antes)
resource "aws_scheduler_schedule_group" "recordatorios" {
  name = "${var.proyecto}-recordatorios"
}

data "aws_iam_policy_document" "confianza_scheduler" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["scheduler.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "scheduler_recordatorios" {
  name               = "${var.proyecto}-scheduler-recordatorios"
  assume_role_policy = data.aws_iam_policy_document.confianza_scheduler.json
}

resource "aws_iam_role_policy" "scheduler_recordatorios" {
  role = aws_iam_role.scheduler_recordatorios.id
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = ["sqs:SendMessage"], Resource = aws_sqs_queue.avisos.arn }]
  })
}

# SNS push: aplicación de plataforma FCM (Firebase Cloud Messaging HTTP v1, incluye web push)
resource "aws_sns_platform_application" "fcm" {
  count               = local.habilitar_push ? 1 : 0
  name                = "${var.proyecto}-fcm"
  platform            = "GCM"
  platform_credential = var.fcm_service_account_json
}

# Amazon SES: correo de respaldo para quien no activó el push
resource "aws_sesv2_email_identity" "remitente" {
  email_identity = var.ses_remitente
}

resource "aws_sqs_queue" "streams_dlq" {
  name                      = "${var.proyecto}-streams-dlq"
  sqs_managed_sse_enabled   = true
  message_retention_seconds = 1209600
}

resource "aws_sqs_queue" "scheduler_dlq" {
  name                      = "${var.proyecto}-scheduler-dlq"
  sqs_managed_sse_enabled   = true
  message_retention_seconds = 1209600
}
resource "aws_iam_role_policy" "scheduler_dlq" {
  for_each = { recordatorios = aws_iam_role.scheduler_recordatorios.id, lambdas = aws_iam_role.scheduler_lambdas.id }
  role     = each.value
  policy   = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = ["sqs:SendMessage"], Resource = [aws_sqs_queue.scheduler_dlq.arn, aws_sqs_queue.scheduler_dlq_recuperacion.arn] }] })
}
resource "aws_sqs_queue" "scheduler_dlq_recuperacion" {
  provider                  = aws.recuperacion
  name                      = "${var.proyecto}-scheduler-dlq"
  sqs_managed_sse_enabled   = true
  message_retention_seconds = 1209600
}
