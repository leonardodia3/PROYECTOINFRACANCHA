data "aws_iam_policy_document" "dnssec" {
  count = local.con_dominio ? 1 : 0
  #checkov:skip=CKV_AWS_109:Política de recurso KMS; Resource * significa solo la clave que contiene esta política, no todas las claves.
  #checkov:skip=CKV_AWS_111:La administración delegada queda limitada al root de esta cuenta y las firmas al servicio DNSSEC de su zona.
  #checkov:skip=CKV_AWS_356:En una política de clave KMS el recurso * representa esa misma clave.
  statement {
    sid       = "AdministracionCuenta"
    actions   = ["kms:*"]
    resources = ["*"]
    principals {
      type        = "AWS"
      identifiers = ["arn:aws:iam::${local.cuenta}:root"]
    }
  }
  statement {
    sid       = "FirmasDNSSEC"
    actions   = ["kms:DescribeKey", "kms:GetPublicKey", "kms:Sign"]
    resources = ["*"]
    principals {
      type        = "Service"
      identifiers = ["dnssec-route53.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [local.cuenta]
    }
    condition {
      test     = "ArnEquals"
      variable = "aws:SourceArn"
      values   = [aws_route53_zone.dominio[0].arn]
    }
  }
  statement {
    sid       = "GrantDNSSEC"
    actions   = ["kms:CreateGrant"]
    resources = ["*"]
    principals {
      type        = "Service"
      identifiers = ["dnssec-route53.amazonaws.com"]
    }
    condition {
      test     = "Bool"
      variable = "kms:GrantIsForAWSResource"
      values   = ["true"]
    }
  }
}
resource "aws_kms_key" "dnssec" {
  count = local.con_dominio ? 1 : 0
  #checkov:skip=CKV_AWS_7:AWS KMS no admite rotación automática de claves asimétricas ECC_NIST_P256 usadas por Route 53 DNSSEC.
  description              = "Firma DNSSEC de ${var.dominio}"
  customer_master_key_spec = "ECC_NIST_P256"
  key_usage                = "SIGN_VERIFY"
  deletion_window_in_days  = 30
  policy                   = data.aws_iam_policy_document.dnssec[0].json
}
resource "aws_route53_key_signing_key" "dominio" {
  count                      = local.con_dominio ? 1 : 0
  hosted_zone_id             = aws_route53_zone.dominio[0].id
  key_management_service_arn = aws_kms_key.dnssec[0].arn
  name                       = "cancha_go"
}
resource "aws_route53_hosted_zone_dnssec" "dominio" {
  count          = local.con_dominio ? 1 : 0
  hosted_zone_id = aws_route53_zone.dominio[0].id
  depends_on     = [aws_route53_key_signing_key.dominio]
}
resource "aws_cloudwatch_log_group" "dns" {
  #checkov:skip=CKV_AWS_338:Retención diagnóstica de 30 días para minimizar datos personales; este curso no exige archivo de logs por un año.
  count             = local.con_dominio ? 1 : 0
  name              = "/aws/route53/${var.proyecto}"
  retention_in_days = 30
  kms_key_id        = aws_kms_key.produccion.arn
}
data "aws_iam_policy_document" "logs_dns" {
  statement {
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["arn:aws:logs:us-east-1:${local.cuenta}:log-group:/aws/route53/${var.proyecto}:*"]
    principals {
      type        = "Service"
      identifiers = ["route53.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [local.cuenta]
    }
  }
}
resource "aws_cloudwatch_log_resource_policy" "dns" {
  count           = local.con_dominio ? 1 : 0
  policy_name     = "${var.proyecto}-dns"
  policy_document = data.aws_iam_policy_document.logs_dns.json
}
resource "aws_route53_query_log" "dominio" {
  count                    = local.con_dominio ? 1 : 0
  zone_id                  = aws_route53_zone.dominio[0].zone_id
  cloudwatch_log_group_arn = aws_cloudwatch_log_group.dns[0].arn
  depends_on               = [aws_cloudwatch_log_resource_policy.dns]
}
output "dnssec_registro_ds" {
  description = "Publicar este DS en el registrador del dominio para completar la cadena DNSSEC"
  value       = local.con_dominio ? aws_route53_key_signing_key.dominio[0].ds_record : null
}
