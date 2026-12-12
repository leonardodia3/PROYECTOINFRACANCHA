# CloudWatch (5xx, 429/4xx, latencia p95, errores de Lambda, DLQ), AWS Budgets y SNS alertas.

resource "aws_sns_topic" "alertas" {
  kms_master_key_id = aws_kms_key.produccion.arn
  name              = "${var.proyecto}-alertas"
}

resource "aws_sns_topic_subscription" "alertas_correo" {
  topic_arn = aws_sns_topic.alertas.arn
  protocol  = "email"
  endpoint  = var.email_alertas # el equipo debe confirmar la suscripción desde su correo
}

data "aws_iam_policy_document" "alertas" {
  statement {
    sid       = "CloudWatchYBudgets"
    actions   = ["sns:Publish"]
    resources = [aws_sns_topic.alertas.arn]
    principals {
      type        = "Service"
      identifiers = ["cloudwatch.amazonaws.com", "budgets.amazonaws.com"]
    }
  }
}

resource "aws_sns_topic_policy" "alertas" {
  arn    = aws_sns_topic.alertas.arn
  policy = data.aws_iam_policy_document.alertas.json
}

locals {
  dim_api = { ApiId = aws_apigatewayv2_api.api.id, Stage = "$default" }
  lambdas_vigiladas = merge(
    { for k, f in aws_lambda_function.api : k => f.function_name },
    {
      evento_aviso     = aws_lambda_function.evento_aviso.function_name
      envio_avisos     = aws_lambda_function.envio_avisos.function_name
      post_registro    = aws_lambda_function.post_registro.function_name
      exporta_usuarios = aws_lambda_function.exporta_usuarios.function_name
    }
  )
}

resource "aws_cloudwatch_metric_alarm" "api_5xx" {
  alarm_name          = "${var.proyecto}-api-5xx"
  alarm_description   = "Más de 5 errores 5xx en 5 minutos"
  namespace           = "AWS/ApiGateway"
  metric_name         = "5xx"
  dimensions          = local.dim_api
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 5
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alertas.arn]
}

# Incluye los 429 del límite de 100 req/s
resource "aws_cloudwatch_metric_alarm" "api_4xx" {
  alarm_name          = "${var.proyecto}-api-4xx-429"
  alarm_description   = "Muchas respuestas 4xx (incluye 429 por límite de peticiones)"
  namespace           = "AWS/ApiGateway"
  metric_name         = "4xx"
  dimensions          = local.dim_api
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 300
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alertas.arn]
}

resource "aws_cloudwatch_metric_alarm" "api_latencia_p95" {
  alarm_name          = "${var.proyecto}-api-latencia-p95"
  alarm_description   = "Latencia p95 mayor a 1.5 s durante 3 de 5 minutos"
  namespace           = "AWS/ApiGateway"
  metric_name         = "Latency"
  dimensions          = local.dim_api
  extended_statistic  = "p95"
  period              = 60
  evaluation_periods  = 5
  datapoints_to_alarm = 3
  threshold           = 1500
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alertas.arn]
}

resource "aws_cloudwatch_metric_alarm" "lambda_errores" {
  for_each            = local.lambdas_vigiladas
  alarm_name          = "${var.proyecto}-errores-${each.key}"
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = each.value }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alertas.arn]
}

resource "aws_cloudwatch_metric_alarm" "dlq" {
  alarm_name          = "${var.proyecto}-avisos-fallidos"
  alarm_description   = "Hay avisos en la DLQ (fallaron 3 veces)"
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateNumberOfMessagesVisible"
  dimensions          = { QueueName = aws_sqs_queue.avisos_dlq.name }
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alertas.arn]
}

# AWS Budgets: 40 USD al mes, avisos a los 32 USD (80 %) y 40 USD (100 %)
resource "aws_budgets_budget" "mensual" {
  name         = "${var.proyecto}-mensual"
  budget_type  = "COST"
  limit_amount = tostring(var.presupuesto_mensual_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  dynamic "notification" {
    for_each = [80, 100]
    content {
      comparison_operator       = "GREATER_THAN"
      threshold                 = notification.value
      threshold_type            = "PERCENTAGE"
      notification_type         = "ACTUAL"
      subscriber_sns_topic_arns = [aws_sns_topic.alertas.arn]
    }
  }
}
