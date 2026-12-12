# Cognito User Pool con grupos cliente, dueno y admin.
# Todo usuario nuevo entra al grupo "cliente" mediante el disparador post-registro.
resource "aws_cognito_user_pool" "usuarios" {
  name                     = "${var.proyecto}-usuarios"
  username_attributes      = ["email"]
  auto_verified_attributes = ["email"]
  deletion_protection      = "ACTIVE"

  schema {
    name                = "name"
    attribute_data_type = "String"
    required            = true
    mutable             = true
    string_attribute_constraints {
      min_length = 1
      max_length = 80
    }
  }

  password_policy {
    minimum_length    = 8
    require_lowercase = true
    require_numbers   = true
    require_uppercase = false
    require_symbols   = false
  }

  account_recovery_setting {
    recovery_mechanism {
      name     = "verified_email"
      priority = 1
    }
  }

  lambda_config {
    post_confirmation = aws_lambda_function.post_registro.arn
  }
}

resource "aws_cognito_user_group" "grupos" {
  for_each     = toset(["cliente", "dueno", "admin"])
  name         = each.key
  user_pool_id = aws_cognito_user_pool.usuarios.id
}

# Inicio de sesión de Cognito (página de login y registro): https://<prefijo>.auth.us-east-1.amazoncognito.com
resource "aws_cognito_user_pool_domain" "login" {
  domain       = "${var.proyecto}-${random_id.sufijo.hex}"
  user_pool_id = aws_cognito_user_pool.usuarios.id
}

# Cliente público de la app web: código de autorización + PKCE, sin secreto
resource "aws_cognito_user_pool_client" "web" {
  name                                 = "${var.proyecto}-web"
  user_pool_id                         = aws_cognito_user_pool.usuarios.id
  generate_secret                      = false
  allowed_oauth_flows_user_pool_client = true
  allowed_oauth_flows                  = ["code"]
  allowed_oauth_scopes                 = ["openid", "email", "profile"]
  supported_identity_providers         = ["COGNITO"]
  explicit_auth_flows                  = ["ALLOW_REFRESH_TOKEN_AUTH", "ALLOW_USER_SRP_AUTH"]
  prevent_user_existence_errors        = "ENABLED"

  callback_urls = distinct(["${local.url_cf}/callback.html", "${local.url_app}/callback.html"])
  logout_urls   = distinct(["${local.url_cf}/index.html", "${local.url_app}/index.html"])

  access_token_validity  = 1
  id_token_validity      = 1
  refresh_token_validity = 30
  token_validity_units {
    access_token  = "hours"
    id_token      = "hours"
    refresh_token = "days"
  }
}

# Primera cuenta de administrador (solo se crea aquí, nunca desde la web)
resource "aws_cognito_user" "admin" {
  user_pool_id             = aws_cognito_user_pool.usuarios.id
  username                 = var.admin_email
  desired_delivery_mediums = ["EMAIL"]
  attributes = {
    email          = var.admin_email
    email_verified = "true"
    name           = "Administrador"
  }
}

resource "aws_cognito_user_in_group" "admin" {
  for_each     = toset(["admin", "cliente"])
  user_pool_id = aws_cognito_user_pool.usuarios.id
  group_name   = aws_cognito_user_group.grupos[each.key].name
  username     = aws_cognito_user.admin.username
}

resource "aws_lambda_permission" "cognito_post_registro" {
  statement_id  = "PermitirCognito"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.post_registro.function_name
  principal     = "cognito-idp.amazonaws.com"
  source_arn    = aws_cognito_user_pool.usuarios.arn
}
