# S3 privado del frontend (HTML, CSS, JS), S3 privado de fotos y CloudFront delante de todo.

resource "aws_s3_bucket" "web" {
  #checkov:skip=CKV2_AWS_62:No existen consumidores de eventos de objetos en el diseño; las notificaciones de negocio proceden de DynamoDB Streams.
  #checkov:skip=CKV_AWS_144:Frontend reproducible desde Git y Jenkins; la recuperación consiste en volver a publicar, no en mantener otro sitio activo.
  bucket = "${var.proyecto}-web-${local.cuenta}"
}

resource "aws_s3_bucket" "fotos" {
  #checkov:skip=CKV2_AWS_62:No existen consumidores de eventos de objetos en el diseño; las notificaciones de negocio proceden de DynamoDB Streams.
  bucket = "${var.proyecto}-fotos-${local.cuenta}"
}

resource "aws_s3_bucket_public_access_block" "web" {
  bucket                  = aws_s3_bucket.web.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_public_access_block" "fotos" {
  bucket                  = aws_s3_bucket.fotos.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "fotos" {
  bucket = aws_s3_bucket.fotos.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "fotos" {
  bucket = aws_s3_bucket.fotos.id
  rule {
    id     = "versiones-anteriores-30-dias"
    status = "Enabled"
    filter {}
    abort_incomplete_multipart_upload { days_after_initiation = 7 }
    noncurrent_version_expiration {
      noncurrent_days = 30
    }
  }
}

# El navegador sube la foto directo a S3 con la URL prefirmada
resource "aws_s3_bucket_cors_configuration" "fotos" {
  bucket = aws_s3_bucket.fotos.id
  cors_rule {
    allowed_methods = ["PUT"]
    allowed_origins = distinct([local.url_cf, local.url_app])
    allowed_headers = ["content-type"]
    max_age_seconds = 3000
  }
}

resource "aws_cloudfront_origin_access_control" "s3" {
  name                              = "${var.proyecto}-oac"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

# /api/* no se guarda en caché, pero la cabecera Authorization tiene que llegar a API Gateway
resource "aws_cloudfront_cache_policy" "api" {
  name        = "${var.proyecto}-api-sin-cache"
  min_ttl     = 0
  default_ttl = 0
  max_ttl     = 1
  parameters_in_cache_key_and_forwarded_to_origin {
    headers_config {
      header_behavior = "whitelist"
      headers {
        items = ["Authorization"]
      }
    }
    query_strings_config {
      query_string_behavior = "all"
    }
    cookies_config {
      cookie_behavior = "none"
    }
  }
}

locals {
  politica_caching_optimized   = "658327ea-f89d-4fab-a63d-7e88639e58f6" # administrada por AWS
  politica_all_viewer_sin_host = "b689b0a8-53d0-40ab-baf2-68738e2966ac" # administrada por AWS
  politica_cabeceras_seguridad = "67f7725c-6f97-4210-82d7-5512b31e9d03" # SecurityHeadersPolicy
  origen_api                   = replace(aws_apigatewayv2_api.api.api_endpoint, "https://", "")
}

resource "aws_cloudfront_distribution" "web" {
  #checkov:skip=CKV_AWS_86:Los logs estándar v2 se configuran con aws_cloudwatch_log_delivery.cloudfront; logging_config corresponde a la entrega S3 heredada.
  #checkov:skip=CKV_AWS_310:us-east-2 es recuperación por respaldo, no un origen web activo; failover de escrituras API no es seguro ni parte del diseño.
  #checkov:skip=CKV_AWS_374:El catálogo es público y admite clientes que viajan; WAF controla abuso sin bloquear países completos.
  #checkov:skip=CKV_AWS_174:Sin dominio propio AWS fija la política del certificado CloudFront; con dominio se exige TLSv1.2_2021. La limitación de la demo se documenta.
  #checkov:skip=CKV2_AWS_32:Los tres behaviors usan la política administrada SecurityHeadersPolicy; el analizador no resuelve el ID administrado.
  #checkov:skip=CKV2_AWS_47:La ACL asociada incluye explícitamente AWSManagedRulesKnownBadInputsRuleSet; el analizador no conecta web_acl_id condicional con count.

  enabled             = true
  is_ipv6_enabled     = true
  comment             = "Cancha Go"
  default_root_object = "index.html"
  price_class         = "PriceClass_All" # incluye ubicaciones en Sudamérica
  aliases             = local.con_dominio ? [var.dominio] : []
  web_acl_id          = var.habilitar_waf ? aws_wafv2_web_acl.web[0].arn : null

  origin {
    origin_id                = "web"
    domain_name              = aws_s3_bucket.web.bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.s3.id
  }

  origin {
    origin_id                = "fotos"
    domain_name              = aws_s3_bucket.fotos.bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.s3.id
  }

  origin {
    origin_id   = "api"
    domain_name = local.origen_api
    custom_origin_config {
      http_port              = 80
      https_port             = 443
      origin_protocol_policy = "https-only"
      origin_ssl_protocols   = ["TLSv1.2"]
    }
    custom_header {
      name  = "X-Origin-Verify"
      value = random_password.origen_secreto.result
    }
  }

  default_cache_behavior {
    target_origin_id           = "web"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    compress                   = true
    cache_policy_id            = local.politica_caching_optimized
    response_headers_policy_id = local.politica_cabeceras_seguridad
  }

  ordered_cache_behavior {
    path_pattern               = "/fotos/*"
    target_origin_id           = "fotos"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    response_headers_policy_id = local.politica_cabeceras_seguridad
    compress                   = true
    cache_policy_id            = local.politica_caching_optimized
  }

  ordered_cache_behavior {
    path_pattern               = "/api/*"
    target_origin_id           = "api"
    viewer_protocol_policy     = "https-only"
    allowed_methods            = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods             = ["GET", "HEAD"]
    response_headers_policy_id = local.politica_cabeceras_seguridad
    compress                   = true
    cache_policy_id            = aws_cloudfront_cache_policy.api.id
    origin_request_policy_id   = local.politica_all_viewer_sin_host
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    cloudfront_default_certificate = !local.con_dominio
    acm_certificate_arn            = local.con_dominio ? aws_acm_certificate_validation.web[0].certificate_arn : null
    ssl_support_method             = local.con_dominio ? "sni-only" : null
    minimum_protocol_version       = local.con_dominio ? "TLSv1.2_2021" : null
  }
}

data "aws_iam_policy_document" "lectura_cloudfront" {
  for_each = { web = aws_s3_bucket.web.arn, fotos = aws_s3_bucket.fotos.arn }
  statement {
    actions   = ["s3:GetObject"]
    resources = ["${each.value}/*"]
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

resource "aws_s3_bucket_policy" "web" {
  bucket = aws_s3_bucket.web.id
  policy = data.aws_iam_policy_document.lectura_cloudfront["web"].json
}

resource "aws_s3_bucket_policy" "fotos" {
  bucket = aws_s3_bucket.fotos.id
  policy = data.aws_iam_policy_document.lectura_cloudfront["fotos"].json
}

# Configuración pública; el resto del frontend se publica desde Jenkins.
locals {
  frontend_config = {
    region         = "us-east-1"
    cognitoDominio = "${aws_cognito_user_pool_domain.login.domain}.auth.us-east-1.amazoncognito.com"
    clientId       = aws_cognito_user_pool_client.web.id
    firebase = var.firebase_web == null ? null : {
      apiKey            = var.firebase_web.apiKey
      authDomain        = var.firebase_web.authDomain
      projectId         = var.firebase_web.projectId
      messagingSenderId = var.firebase_web.messagingSenderId
      appId             = var.firebase_web.appId
    }
    vapidKey = try(var.firebase_web.vapidKey, "")
  }
}
resource "aws_s3_object" "config" {
  bucket        = aws_s3_bucket.web.id
  key           = "config.js"
  content_type  = "application/javascript"
  cache_control = "no-cache"
  content       = format("self.CANCHA_CONFIG = %s;\n", jsonencode(local.frontend_config))
}
