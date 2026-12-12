module "logs_s3_produccion" {
  source = "./modulos/logs-s3"
  nombre = "${var.proyecto}-accesos-${local.cuenta}"
}
module "logs_s3_recuperacion" {
  source    = "./modulos/logs-s3"
  providers = { aws = aws.recuperacion }
  nombre    = "${var.proyecto}-accesos-copia-${local.cuenta}"
}
resource "aws_s3_bucket_logging" "produccion" {
  for_each      = { web = aws_s3_bucket.web.id, fotos = aws_s3_bucket.fotos.id }
  bucket        = each.value
  target_bucket = module.logs_s3_produccion.bucket
  target_prefix = "logs/${each.key}/"
}
resource "aws_s3_bucket_logging" "recuperacion" {
  provider      = aws.recuperacion
  for_each      = { fotos = aws_s3_bucket.fotos_replica.id, usuarios = aws_s3_bucket.copia_usuarios.id }
  bucket        = each.value
  target_bucket = module.logs_s3_recuperacion.bucket
  target_prefix = "logs/${each.key}/"
}
