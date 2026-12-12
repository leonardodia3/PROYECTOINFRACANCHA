# Dos claves regionales compartidas; requieren incluir su costo antes de autorizar apply.
data "aws_iam_policy_document" "clave_produccion" {
  #checkov:skip=CKV_AWS_109:Política de recurso KMS; Resource * designa únicamente la clave que contiene la política.
  #checkov:skip=CKV_AWS_111:Administración limitada a la cuenta; servicios sujetos a condiciones de cuenta, contexto o distribución.
  #checkov:skip=CKV_AWS_356:AWS KMS requiere Resource * en políticas de clave; no concede acceso a otras claves.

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
    sid       = "AlarmasYPresupuesto"
    actions   = ["kms:Decrypt", "kms:GenerateDataKey*"]
    resources = ["*"]
    principals {
      type        = "Service"
      identifiers = ["cloudwatch.amazonaws.com", "budgets.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [local.cuenta]
    }
  }
  statement {
    sid       = "LogsRegionales"
    actions   = ["kms:Encrypt", "kms:Decrypt", "kms:ReEncrypt*", "kms:GenerateDataKey*", "kms:DescribeKey"]
    resources = ["*"]
    principals {
      type        = "Service"
      identifiers = ["logs.us-east-1.amazonaws.com"]
    }
    condition {
      test     = "ArnLike"
      variable = "kms:EncryptionContext:aws:logs:arn"
      values   = ["arn:aws:logs:us-east-1:${local.cuenta}:log-group:*"]
    }
  }
  statement {
    sid       = "CloudFrontObjetosPrivados"
    actions   = ["kms:Decrypt"]
    resources = ["*"]
    principals {
      type        = "Service"
      identifiers = ["cloudfront.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "AWS:SourceArn"
      values   = [aws_cloudfront_distribution.web.arn]
    }
  }
}
resource "aws_kms_key" "produccion" {
  description             = "Cancha Go: cifrado regional de datos y alarmas"
  enable_key_rotation     = true
  deletion_window_in_days = 30
  policy                  = data.aws_iam_policy_document.clave_produccion.json
}
resource "aws_kms_alias" "produccion" {
  name          = "alias/${var.proyecto}-produccion"
  target_key_id = aws_kms_key.produccion.key_id
}
data "aws_iam_policy_document" "clave_recuperacion" {
  #checkov:skip=CKV_AWS_109:Política de recurso KMS; Resource * designa únicamente la clave que contiene la política.
  #checkov:skip=CKV_AWS_111:Administración limitada a la cuenta; servicios sujetos a condiciones de cuenta, contexto o distribución.
  #checkov:skip=CKV_AWS_356:AWS KMS requiere Resource * en políticas de clave; no concede acceso a otras claves.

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
    sid       = "Alarmas"
    actions   = ["kms:Decrypt", "kms:GenerateDataKey*"]
    resources = ["*"]
    principals {
      type        = "Service"
      identifiers = ["cloudwatch.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [local.cuenta]
    }
  }
  statement {
    sid       = "LogsRegionales"
    actions   = ["kms:Encrypt", "kms:Decrypt", "kms:ReEncrypt*", "kms:GenerateDataKey*", "kms:DescribeKey"]
    resources = ["*"]
    principals {
      type        = "Service"
      identifiers = ["logs.us-east-2.amazonaws.com"]
    }
    condition {
      test     = "ArnLike"
      variable = "kms:EncryptionContext:aws:logs:arn"
      values   = ["arn:aws:logs:us-east-2:${local.cuenta}:log-group:*"]
    }
  }
}
resource "aws_kms_key" "recuperacion" {
  provider                = aws.recuperacion
  description             = "Cancha Go: cifrado regional de recuperación y alarmas"
  enable_key_rotation     = true
  deletion_window_in_days = 30
  policy                  = data.aws_iam_policy_document.clave_recuperacion.json
}
resource "aws_kms_alias" "recuperacion" {
  provider      = aws.recuperacion
  name          = "alias/${var.proyecto}-recuperacion"
  target_key_id = aws_kms_key.recuperacion.key_id
}
resource "aws_iam_role_policy" "lambda_clave" {
  for_each = aws_iam_role.lambda
  role     = each.value.id
  policy = jsonencode({ Version = "2012-10-17", Statement = concat(
    [{ Effect = "Allow", Action = ["kms:Decrypt"], Resource = aws_kms_key.produccion.arn }],
    contains(["dueno", "evento_aviso"], each.key) ? [{ Effect = "Allow", Action = ["kms:GenerateDataKey"], Resource = aws_kms_key.produccion.arn }] : [],
    each.key == "exporta_usuarios" ? [{ Effect = "Allow", Action = ["kms:GenerateDataKey"], Resource = aws_kms_key.recuperacion.arn }] : []
  ) })
}
resource "aws_iam_role_policy" "replicacion_claves" {
  role = aws_iam_role.replicacion.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = ["kms:Decrypt"], Resource = aws_kms_key.produccion.arn },
    { Effect = "Allow", Action = ["kms:Encrypt"], Resource = aws_kms_key.recuperacion.arn }
  ] })
}
resource "aws_iam_role_policy" "scheduler_clave" {
  for_each = { recordatorios = aws_iam_role.scheduler_recordatorios.id, lambdas = aws_iam_role.scheduler_lambdas.id }
  role     = each.value
  policy   = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = ["kms:Decrypt"], Resource = [aws_kms_key.produccion.arn, aws_kms_key.recuperacion.arn] }] })
}
