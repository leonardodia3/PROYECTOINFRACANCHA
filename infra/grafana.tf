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
data "aws_iam_policy_document" "grafana_confianza" {
  count = var.grafana_principal_arn != "" ? 1 : 0
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "AWS"
      identifiers = [var.grafana_principal_arn]
    }
    condition {
      test     = "ArnEquals"
      variable = "aws:PrincipalArn"
      values   = [var.grafana_principal_arn]
    }
  }
}
resource "aws_iam_role" "grafana" {
  count              = var.grafana_principal_arn != "" ? 1 : 0
  name               = "${var.proyecto}-grafana-lectura"
  assume_role_policy = data.aws_iam_policy_document.grafana_confianza[0].json
}
resource "aws_iam_role_policy_attachment" "grafana" {
  count      = var.grafana_principal_arn != "" ? 1 : 0
  role       = aws_iam_role.grafana[0].name
  policy_arn = aws_iam_policy.grafana_lectura.arn
}
output "grafana_rol_arn" {
  value = try(aws_iam_role.grafana[0].arn, null)
}
