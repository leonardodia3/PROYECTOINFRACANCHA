# API Gateway HTTP API con autorizador JWT de Cognito y límite de 100 req/s (ráfaga 200).
resource "aws_apigatewayv2_api" "api" {
  name          = "${var.proyecto}-api"
  protocol_type = "HTTP"
}

resource "aws_apigatewayv2_authorizer" "jwt" {
  api_id           = aws_apigatewayv2_api.api.id
  name             = "cognito-jwt"
  authorizer_type  = "JWT"
  identity_sources = ["$request.header.Authorization"]
  jwt_configuration {
    audience = [aws_cognito_user_pool_client.web.id]
    issuer   = "https://cognito-idp.us-east-1.amazonaws.com/${aws_cognito_user_pool.usuarios.id}"
  }
}

resource "aws_apigatewayv2_integration" "lambda" {
  for_each               = aws_lambda_function.api
  api_id                 = aws_apigatewayv2_api.api.id
  integration_type       = "AWS_PROXY"
  integration_uri        = each.value.invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_route" "publicas" {
  #checkov:skip=CKV_AWS_309:Solo catálogo, disponibilidad y salud son públicos; no devuelven datos personales y pasan por CloudFront/WAF.
  for_each           = { for ruta, config in local.rutas : ruta => config if config.publica }
  api_id             = aws_apigatewayv2_api.api.id
  route_key          = each.key
  target             = "integrations/${aws_apigatewayv2_integration.lambda[each.value.lambda].id}"
  authorization_type = "NONE"
}
resource "aws_apigatewayv2_route" "privadas" {
  for_each           = { for ruta, config in local.rutas : ruta => config if !config.publica }
  api_id             = aws_apigatewayv2_api.api.id
  route_key          = each.key
  target             = "integrations/${aws_apigatewayv2_integration.lambda[each.value.lambda].id}"
  authorization_type = "JWT"
  authorizer_id      = aws_apigatewayv2_authorizer.jwt.id
}

resource "aws_cloudwatch_log_group" "api" {
  #checkov:skip=CKV_AWS_338:Retención diagnóstica de 30 días para minimizar datos personales; este curso no exige archivo de logs por un año.
  name              = "/aws/apigateway/${var.proyecto}"
  kms_key_id        = aws_kms_key.produccion.arn
  retention_in_days = 30
}

resource "aws_apigatewayv2_stage" "default" {
  api_id      = aws_apigatewayv2_api.api.id
  name        = "$default"
  auto_deploy = true

  default_route_settings {
    throttling_rate_limit    = var.limite_peticiones_por_segundo
    throttling_burst_limit   = var.rafaga_peticiones
    detailed_metrics_enabled = false
  }

  access_log_settings {
    destination_arn = aws_cloudwatch_log_group.api.arn
    format = jsonencode({
      requestId = "$context.requestId", ip = "$context.identity.sourceIp", ruta = "$context.routeKey",
      estado    = "$context.status", latencia = "$context.responseLatency", error = "$context.authorizer.error"
    })
  }
}

resource "aws_lambda_permission" "api" {
  for_each      = aws_lambda_function.api
  statement_id  = "PermitirApiGateway"
  action        = "lambda:InvokeFunction"
  function_name = each.value.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.api.execution_arn}/*/*"
}
