# Paso 0 (una sola vez, con estado local): crea el bucket del estado de Terraform en us-east-2.
# Va en la región de recuperación a propósito: si cae us-east-1, el estado sigue disponible
# para reconstruir la infraestructura allí.

terraform {
  required_version = ">= 1.10"
  required_providers {
    aws = { source = "hashicorp/aws", version = ">= 5.80" }
  }
}

variable "proyecto" {
  type    = string
  default = "cancha-go"
}

provider "aws" {
  region = "us-east-2"
}

data "aws_caller_identity" "actual" {}

resource "aws_s3_bucket" "estado" {
  #checkov:skip=CKV2_AWS_62:No existen consumidores de eventos de objetos en el diseño; las notificaciones de negocio proceden de DynamoDB Streams.
  #checkov:skip=CKV_AWS_144:Estado remoto versionado en la región de recuperación; replicar también archivos de bloqueo no constituye una estrategia segura de failover del backend.
  bucket = "${var.proyecto}-tfstate-${data.aws_caller_identity.actual.account_id}"
  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_versioning" "estado" {
  bucket = aws_s3_bucket.estado.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "estado" {
  bucket = aws_s3_bucket.estado.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = "alias/aws/s3"
    }
  }
}

resource "aws_s3_bucket_public_access_block" "estado" {
  bucket                  = aws_s3_bucket.estado.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

output "bucket_estado" {
  value = aws_s3_bucket.estado.bucket
}

resource "aws_s3_bucket_lifecycle_configuration" "estado" {
  bucket = aws_s3_bucket.estado.id
  rule {
    id     = "cargas-incompletas"
    status = "Enabled"
    filter {}
    abort_incomplete_multipart_upload { days_after_initiation = 7 }
  }
}

module "logs_s3_estado" {
  source = "../modulos/logs-s3"
  nombre = "${var.proyecto}-accesos-estado-${data.aws_caller_identity.actual.account_id}"
}
resource "aws_s3_bucket_logging" "estado" {
  bucket        = aws_s3_bucket.estado.id
  target_bucket = module.logs_s3_estado.bucket
  target_prefix = "logs/estado/"
}
