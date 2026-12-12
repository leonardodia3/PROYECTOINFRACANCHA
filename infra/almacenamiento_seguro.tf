resource "aws_s3_bucket_versioning" "web" {
  bucket = aws_s3_bucket.web.id
  versioning_configuration { status = "Enabled" }
}
resource "aws_s3_bucket_server_side_encryption_configuration" "produccion" {
  for_each = { web = aws_s3_bucket.web.id, fotos = aws_s3_bucket.fotos.id }
  bucket   = each.value
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.produccion.arn
    }
  }
}
resource "aws_s3_bucket_server_side_encryption_configuration" "recuperacion" {
  provider = aws.recuperacion
  for_each = { fotos = aws_s3_bucket.fotos_replica.id, usuarios = aws_s3_bucket.copia_usuarios.id }
  bucket   = each.value
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.recuperacion.arn
    }
  }
}
resource "aws_s3_bucket_versioning" "copia_usuarios" {
  provider = aws.recuperacion
  bucket   = aws_s3_bucket.copia_usuarios.id
  versioning_configuration { status = "Enabled" }
}
resource "aws_s3_bucket_lifecycle_configuration" "web" {
  bucket = aws_s3_bucket.web.id
  rule {
    id     = "limpieza-versiones"
    status = "Enabled"
    filter {}
    abort_incomplete_multipart_upload { days_after_initiation = 7 }
    noncurrent_version_expiration { noncurrent_days = 30 }
  }
}
resource "aws_s3_bucket_lifecycle_configuration" "fotos_replica" {
  provider = aws.recuperacion
  bucket   = aws_s3_bucket.fotos_replica.id
  rule {
    id     = "limpieza-versiones"
    status = "Enabled"
    filter {}
    abort_incomplete_multipart_upload { days_after_initiation = 7 }
    noncurrent_version_expiration { noncurrent_days = 30 }
  }
}
