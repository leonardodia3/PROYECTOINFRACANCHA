# Región de recuperación us-east-2 (no atiende usuarios): réplica de fotos, copia de usuarios,
# sonda externa con su alarma y su propio SNS. La bóveda de copias está en respaldos.tf
# y el estado de Terraform en bootstrap/.

# ---------------------------------------------------------------- réplica de fotos
resource "aws_s3_bucket" "fotos_replica" {
  provider = aws.recuperacion
  bucket   = "${var.proyecto}-fotos-replica-${local.cuenta}"
}

resource "aws_s3_bucket_versioning" "fotos_replica" {
  provider = aws.recuperacion
  bucket   = aws_s3_bucket.fotos_replica.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_public_access_block" "fotos_replica" {
  provider                = aws.recuperacion
  bucket                  = aws_s3_bucket.fotos_replica.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

data "aws_iam_policy_document" "confianza_s3" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["s3.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "replicacion" {
  name               = "${var.proyecto}-replicacion-fotos"
  assume_role_policy = data.aws_iam_policy_document.confianza_s3.json
}

resource "aws_iam_role_policy" "replicacion" {
  role = aws_iam_role.replicacion.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["s3:GetReplicationConfiguration", "s3:ListBucket"], Resource = aws_s3_bucket.fotos.arn },
      { Effect = "Allow", Action = ["s3:GetObjectVersionForReplication", "s3:GetObjectVersionAcl", "s3:GetObjectVersionTagging"], Resource = "${aws_s3_bucket.fotos.arn}/*" },
      { Effect = "Allow", Action = ["s3:ReplicateObject", "s3:ReplicateDelete", "s3:ReplicateTags"], Resource = "${aws_s3_bucket.fotos_replica.arn}/*" },
    ]
  })
}

resource "aws_s3_bucket_replication_configuration" "fotos" {
  bucket = aws_s3_bucket.fotos.id
  role   = aws_iam_role.replicacion.arn
  rule {
    id     = "fotos-a-us-east-2"
    status = "Enabled"
    filter {}
    delete_marker_replication {
      status = "Enabled"
    }
    destination {
      bucket        = aws_s3_bucket.fotos_replica.arn
      storage_class = "STANDARD_IA"
    }
  }
  depends_on = [aws_s3_bucket_versioning.fotos, aws_s3_bucket_versioning.fotos_replica]
}

# ---------------------------------------------------------------- copia diaria de usuarios de Cognito
resource "aws_s3_bucket" "copia_usuarios" {
  provider = aws.recuperacion
  bucket   = "${var.proyecto}-copia-usuarios-${local.cuenta}"
}

resource "aws_s3_bucket_public_access_block" "copia_usuarios" {
  provider                = aws.recuperacion
  bucket                  = aws_s3_bucket.copia_usuarios.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_lifecycle_configuration" "copia_usuarios" {
  provider = aws.recuperacion
  bucket   = aws_s3_bucket.copia_usuarios.id
  rule {
    id     = "35-dias"
    status = "Enabled"
    filter {}
    expiration {
      days = 35
    }
  }
}

resource "aws_iam_role" "scheduler_lambdas" {
  name               = "${var.proyecto}-scheduler-lambdas"
  assume_role_policy = data.aws_iam_policy_document.confianza_scheduler.json
}

resource "aws_iam_role_policy" "scheduler_lambdas" {
  role = aws_iam_role.scheduler_lambdas.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["lambda:InvokeFunction"]
      Resource = [aws_lambda_function.exporta_usuarios.arn, aws_lambda_function.sonda.arn]
    }]
  })
}

resource "aws_scheduler_schedule" "exporta_usuarios" {
  name                         = "${var.proyecto}-exporta-usuarios"
  schedule_expression          = "cron(30 3 * * ? *)"
  schedule_expression_timezone = "America/Lima"
  flexible_time_window {
    mode = "OFF"
  }
  target {
    arn      = aws_lambda_function.exporta_usuarios.arn
    role_arn = aws_iam_role.scheduler_lambdas.arn
  }
}

# ---------------------------------------------------------------- sonda externa (us-east-2)
data "archive_file" "sonda" {
  type        = "zip"
  source_file = "${path.module}/../backend/sonda.mjs"
  output_path = "${path.module}/.build/sonda.zip"
}

resource "aws_iam_role" "sonda" {
  name               = "${var.proyecto}-sonda"
  assume_role_policy = data.aws_iam_policy_document.confianza_lambda.json
}

resource "aws_iam_role_policy_attachment" "sonda_logs" {
  role       = aws_iam_role.sonda.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "sonda" {
  role = aws_iam_role.sonda.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow", Action = ["cloudwatch:PutMetricData"], Resource = "*"
      Condition = { StringEquals = { "cloudwatch:namespace" = "CanchaGo/Sonda" } }
    }]
  })
}

resource "aws_cloudwatch_log_group" "sonda" {
  provider          = aws.recuperacion
  name              = "/aws/lambda/${var.proyecto}-sonda"
  retention_in_days = 30
}

resource "aws_lambda_function" "sonda" {
  provider         = aws.recuperacion
  function_name    = "${var.proyecto}-sonda"
  role             = aws_iam_role.sonda.arn
  runtime          = "nodejs22.x"
  architectures    = ["arm64"]
  handler          = "sonda.handler"
  timeout          = 20
  filename         = data.archive_file.sonda.output_path
  source_code_hash = data.archive_file.sonda.output_base64sha256
  environment {
    variables = { URL_SALUD = "${local.url_app}/api/health" } # vía CloudFront
  }
  depends_on = [aws_cloudwatch_log_group.sonda]
}

resource "aws_scheduler_schedule" "sonda" {
  provider            = aws.recuperacion
  name                = "${var.proyecto}-sonda-cada-minuto"
  schedule_expression = "rate(1 minute)"
  flexible_time_window {
    mode = "OFF"
  }
  target {
    arn      = aws_lambda_function.sonda.arn
    role_arn = aws_iam_role.scheduler_lambdas.arn
  }
}

resource "aws_sns_topic" "alertas_recuperacion" {
  provider = aws.recuperacion
  name     = "${var.proyecto}-alertas-us-east-2"
}

resource "aws_sns_topic_subscription" "alertas_recuperacion" {
  provider  = aws.recuperacion
  topic_arn = aws_sns_topic.alertas_recuperacion.arn
  protocol  = "email"
  endpoint  = var.email_alertas
}

resource "aws_cloudwatch_metric_alarm" "web_caida" {
  provider            = aws.recuperacion
  alarm_name          = "${var.proyecto}-web-no-responde"
  alarm_description   = "La sonda de us-east-2 falló 3 minutos seguidos: la web no responde"
  namespace           = "CanchaGo/Sonda"
  metric_name         = "Disponible"
  statistic           = "Minimum"
  period              = 60
  evaluation_periods  = 3
  datapoints_to_alarm = 3
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "breaching" # si la sonda no reporta, también se avisa
  alarm_actions       = [aws_sns_topic.alertas_recuperacion.arn]
  ok_actions          = [aws_sns_topic.alertas_recuperacion.arn]
}
