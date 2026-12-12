resource "aws_iam_policy" "grafana_lectura" {
  name        = "${var.proyecto}-grafana-lectura"
  description = "Consulta de métricas y alarmas; no permite modificar recursos"
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = ["cloudwatch:ListMetrics", "cloudwatch:GetMetricData", "cloudwatch:GetMetricStatistics", "ec2:DescribeRegions", "tag:GetResources"], Resource = "*" },
    { Effect = "Allow", Action = ["cloudwatch:DescribeAlarms", "cloudwatch:DescribeAlarmHistory", "cloudwatch:DescribeAlarmsForMetric"], Resource = "arn:aws:cloudwatch:*:${local.cuenta}:alarm:${var.proyecto}-*" }
  ] })
}
output "grafana_politica_lectura_arn" { value = aws_iam_policy.grafana_lectura.arn }
output "grafana_contexto" {
  value = { proyecto = var.proyecto, api_id = aws_apigatewayv2_api.api.id, distribucion_id = aws_cloudfront_distribution.web.id }
}

variable "grafana_principal_arn" {
  description = "Principal IAM autorizado a asumir el rol de Grafana; vacío desactiva su creación"
  type        = string
  default     = ""
}
variable "grafana_crear_usuario_local" {
  description = "Propuesta opcional: usuario técnico sin consola para obtener sesiones del rol Grafana; requiere revisión antes de habilitar"
  type        = bool
  default     = false
}
resource "aws_iam_user" "grafana_origen" {
  count = var.grafana_crear_usuario_local ? 1 : 0
  name  = "${var.proyecto}-grafana-origen"
  path  = "/${var.proyecto}/"
  tags  = { Uso = "Solo sesiones temporales del rol Grafana" }
}
resource "aws_iam_access_key" "grafana_origen" {
  count = var.grafana_crear_usuario_local ? 1 : 0
  user  = aws_iam_user.grafana_origen[0].name
}
locals {
  grafana_activa    = var.grafana_crear_usuario_local || var.grafana_principal_arn != ""
  grafana_principal = var.grafana_crear_usuario_local ? aws_iam_user.grafana_origen[0].arn : var.grafana_principal_arn
}
data "aws_iam_policy_document" "grafana_confianza" {
  count = local.grafana_activa ? 1 : 0
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "AWS"
      identifiers = [local.grafana_principal]
    }
    condition {
      test     = "ArnEquals"
      variable = "aws:PrincipalArn"
      values   = [local.grafana_principal]
    }
  }
}
resource "aws_iam_role" "grafana" {
  count              = local.grafana_activa ? 1 : 0
  name               = "${var.proyecto}-grafana-lectura"
  assume_role_policy = data.aws_iam_policy_document.grafana_confianza[0].json
}
resource "aws_iam_role_policy_attachment" "grafana" {
  count      = local.grafana_activa ? 1 : 0
  role       = aws_iam_role.grafana[0].name
  policy_arn = aws_iam_policy.grafana_lectura.arn
}
output "grafana_rol_arn" {
  value = try(aws_iam_role.grafana[0].arn, null)
}

output "grafana_credenciales_origen" {
  description = "Origen privado para STS; nunca publicar ni entregar directamente al contenedor Grafana"
  sensitive   = true
  value = var.grafana_crear_usuario_local ? {
    AccessKeyId     = aws_iam_access_key.grafana_origen[0].id
    SecretAccessKey = aws_iam_access_key.grafana_origen[0].secret
    PrincipalArn    = aws_iam_user.grafana_origen[0].arn
  } : null
}
