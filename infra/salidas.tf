output "url_app" {
  value = local.url_app
}

output "url_cloudfront" {
  value = local.url_cf
}

output "bucket_web" {
  value = aws_s3_bucket.web.bucket
}

output "distribucion_id" {
  value = aws_cloudfront_distribution.web.id
}

output "cognito_user_pool_id" {
  value = aws_cognito_user_pool.usuarios.id
}

output "cognito_client_id" {
  value = aws_cognito_user_pool_client.web.id
}

output "cognito_login" {
  value = "https://${aws_cognito_user_pool_domain.login.domain}.auth.us-east-1.amazoncognito.com"
}

output "api_endpoint_directo" {
  description = "Solo como referencia: las Lambdas rechazan las llamadas que no pasan por CloudFront"
  value       = aws_apigatewayv2_api.api.api_endpoint
}

output "rol_github_actions_arn" {
  value = aws_iam_role.github_actions.arn
}

output "nameservers_route53" {
  description = "Registrar estos servidores DNS en NIC.pe (solo si se usa dominio propio)"
  value       = local.con_dominio ? aws_route53_zone.dominio[0].name_servers : []
}
