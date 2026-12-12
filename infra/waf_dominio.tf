# ---------------------------------------------------------------- AWS WAF (asociado a CloudFront, no es un paso del flujo)
resource "aws_wafv2_web_acl" "web" {
  count = var.habilitar_waf ? 1 : 0
  name  = "${var.proyecto}-web"
  scope = "CLOUDFRONT" # se crea en us-east-1, como exige CloudFront

  default_action {
    allow {}
  }

  rule {
    name     = "limite-por-ip"
    priority = 1
    action {
      block {}
    }
    statement {
      rate_based_statement {
        limit              = 2000 # peticiones por IP cada 5 minutos
        aggregate_key_type = "IP"
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "limite-por-ip"
      sampled_requests_enabled   = true
    }
  }

  rule {
    name     = "AWSManagedRulesAmazonIpReputationList"
    priority = 2
    override_action {
      none {}
    }
    statement {
      managed_rule_group_statement {
        vendor_name = "AWS"
        name        = "AWSManagedRulesAmazonIpReputationList"
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "AWSManagedRulesAmazonIpReputationList"
      sampled_requests_enabled   = true
    }
  }

  rule {
    name     = "AWSManagedRulesCommonRuleSet"
    priority = 3
    override_action {
      none {}
    }
    statement {
      managed_rule_group_statement {
        vendor_name = "AWS"
        name        = "AWSManagedRulesCommonRuleSet"
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "AWSManagedRulesCommonRuleSet"
      sampled_requests_enabled   = true
    }
  }

  rule {
    name     = "AWSManagedRulesKnownBadInputsRuleSet"
    priority = 4
    override_action {
      none {}
    }
    statement {
      managed_rule_group_statement {
        vendor_name = "AWS"
        name        = "AWSManagedRulesKnownBadInputsRuleSet"
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "AWSManagedRulesKnownBadInputsRuleSet"
      sampled_requests_enabled   = true
    }
  }

  visibility_config {
    cloudwatch_metrics_enabled = true
    metric_name                = "${var.proyecto}-web"
    sampled_requests_enabled   = true
  }
}

# ---------------------------------------------------------------- Route 53 + ACM (dominio propio)
# Obligatorio en producción. Para la demostración del curso puede quedar vacío (var.dominio = "").
resource "aws_route53_zone" "dominio" {
  count = local.con_dominio ? 1 : 0
  name  = var.dominio
}

resource "aws_acm_certificate" "web" {
  count             = local.con_dominio ? 1 : 0
  domain_name       = var.dominio
  validation_method = "DNS" # en us-east-1, como exige CloudFront
  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_route53_record" "validacion" {
  for_each = local.con_dominio ? {
    for o in aws_acm_certificate.web[0].domain_validation_options : o.domain_name => o
  } : {}
  zone_id = aws_route53_zone.dominio[0].zone_id
  name    = each.value.resource_record_name
  type    = each.value.resource_record_type
  records = [each.value.resource_record_value]
  ttl     = 300
}

resource "aws_acm_certificate_validation" "web" {
  count                   = local.con_dominio ? 1 : 0
  certificate_arn         = aws_acm_certificate.web[0].arn
  validation_record_fqdns = [for r in aws_route53_record.validacion : r.fqdn]
}

resource "aws_route53_record" "alias" {
  for_each = local.con_dominio ? toset(["A", "AAAA"]) : toset([])
  zone_id  = aws_route53_zone.dominio[0].zone_id
  name     = var.dominio
  type     = each.key
  alias {
    name                   = aws_cloudfront_distribution.web.domain_name
    zone_id                = aws_cloudfront_distribution.web.hosted_zone_id
    evaluate_target_health = false
  }
}
