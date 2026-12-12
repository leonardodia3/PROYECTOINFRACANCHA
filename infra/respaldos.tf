# AWS Backup: copia diaria 03:00 hora Perú (08:00 UTC) con retención de 35 días,
# copia mensual el día 1 (12 meses) y copia diaria de cada respaldo a la bóveda de us-east-2.
# Además, las tablas tienen PITR (restauración a cualquier segundo de los últimos 35 días).

# La copia de DynamoDB entre regiones requiere las funciones avanzadas de AWS Backup para DynamoDB
resource "aws_backup_region_settings" "produccion" {
  resource_type_opt_in_preference = {
    "DynamoDB" = true
  }
  resource_type_management_preference = {
    "DynamoDB" = true
  }
}

resource "aws_backup_vault" "produccion" {
  kms_key_arn = aws_kms_key.produccion.arn
  name        = "${var.proyecto}-boveda"
}

resource "aws_backup_vault" "recuperacion" {
  kms_key_arn = aws_kms_key.recuperacion.arn
  provider    = aws.recuperacion
  name        = "${var.proyecto}-boveda-copia"
}

resource "aws_backup_plan" "tablas" {
  name = "${var.proyecto}-respaldos"

  rule {
    rule_name         = "diario-0300-lima"
    target_vault_name = aws_backup_vault.produccion.name
    schedule          = "cron(0 8 * * ? *)" # 03:00 en Perú (UTC-5, sin horario de verano)
    start_window      = 60
    completion_window = 180
    lifecycle {
      delete_after = 35
    }
    copy_action {
      destination_vault_arn = aws_backup_vault.recuperacion.arn
      lifecycle {
        delete_after = 35
      }
    }
  }

  rule {
    rule_name         = "mensual-dia-1"
    target_vault_name = aws_backup_vault.produccion.name
    schedule          = "cron(0 9 1 * ? *)" # día 1 de cada mes, 04:00 en Perú
    start_window      = 60
    completion_window = 180
    lifecycle {
      delete_after = 365
    }
  }
}

data "aws_iam_policy_document" "confianza_backup" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["backup.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "backup" {
  name               = "${var.proyecto}-backup"
  assume_role_policy = data.aws_iam_policy_document.confianza_backup.json
}

resource "aws_iam_role_policy_attachment" "backup" {
  for_each = toset([
    "arn:aws:iam::aws:policy/service-role/AWSBackupServiceRolePolicyForBackup",
    "arn:aws:iam::aws:policy/service-role/AWSBackupServiceRolePolicyForRestores",
  ])
  role       = aws_iam_role.backup.name
  policy_arn = each.value
}

resource "aws_backup_selection" "tablas" {
  depends_on   = [aws_backup_region_settings.produccion, aws_backup_region_settings.recuperacion, aws_iam_role_policy_attachment.backup, aws_iam_role_policy.backup_claves]
  name         = "tablas-dynamodb"
  plan_id      = aws_backup_plan.tablas.id
  iam_role_arn = aws_iam_role.backup.arn
  resources    = [aws_dynamodb_table.catalogo.arn, aws_dynamodb_table.reservas.arn]
}

resource "aws_backup_region_settings" "recuperacion" {
  provider                            = aws.recuperacion
  resource_type_opt_in_preference     = { DynamoDB = true }
  resource_type_management_preference = { DynamoDB = true }
}
resource "aws_iam_role_policy" "backup_claves" {
  role = aws_iam_role.backup.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = ["kms:Decrypt", "kms:Encrypt", "kms:ReEncrypt*", "kms:GenerateDataKey*", "kms:DescribeKey"], Resource = [aws_kms_key.produccion.arn, aws_kms_key.recuperacion.arn] },
    { Effect = "Allow", Action = ["kms:CreateGrant"], Resource = [aws_kms_key.produccion.arn, aws_kms_key.recuperacion.arn], Condition = { Bool = { "kms:GrantIsForAWSResource" = "true" } } },
    { Effect = "Allow", Action = ["backup:CopyIntoBackupVault"], Resource = aws_backup_vault.recuperacion.arn }
  ] })
}
