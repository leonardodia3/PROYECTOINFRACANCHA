resource "aws_cloudwatch_log_group" "cloudfront" {
  #checkov:skip=CKV_AWS_338:Retención diagnóstica de 30 días para minimizar datos personales; este curso no exige archivo de logs por un año.
  name              = "/aws/cloudfront/${var.proyecto}"
  retention_in_days = 30
  kms_key_id        = aws_kms_key.produccion.arn
}
resource "aws_cloudwatch_log_delivery_source" "cloudfront" {
  name         = "${var.proyecto}-cloudfront"
  log_type     = "ACCESS_LOGS"
  resource_arn = aws_cloudfront_distribution.web.arn
}
resource "aws_cloudwatch_log_delivery_destination" "cloudfront" {
  name          = "${var.proyecto}-cloudfront"
  output_format = "json"
  delivery_destination_configuration {
    destination_resource_arn = aws_cloudwatch_log_group.cloudfront.arn
  }
}
resource "aws_cloudwatch_log_delivery" "cloudfront" {
  delivery_source_name     = aws_cloudwatch_log_delivery_source.cloudfront.name
  delivery_destination_arn = aws_cloudwatch_log_delivery_destination.cloudfront.arn
  record_fields            = ["date", "time", "cs-method", "sc-status", "time-taken", "x-edge-result-type"]
}
resource "aws_cloudwatch_log_group" "waf" {
  #checkov:skip=CKV_AWS_338:Retención diagnóstica de 30 días para minimizar datos personales; este curso no exige archivo de logs por un año.
  count             = var.habilitar_waf ? 1 : 0
  name              = "aws-waf-logs-${var.proyecto}"
  retention_in_days = 30
  kms_key_id        = aws_kms_key.produccion.arn
}
resource "aws_wafv2_web_acl_logging_configuration" "web" {
  count                   = var.habilitar_waf ? 1 : 0
  resource_arn            = aws_wafv2_web_acl.web[0].arn
  log_destination_configs = [aws_cloudwatch_log_group.waf[0].arn]
  redacted_fields {
    single_header { name = "authorization" }
  }
  redacted_fields {
    single_header { name = "cookie" }
  }
  redacted_fields {
    query_string {}
  }
}
