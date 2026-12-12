resource "random_id" "sufijo" {
  byte_length = 3
}

# Cabecera secreta que CloudFront agrega a /api/*. Las Lambdas rechazan (403) las peticiones
# que no la traen, así nadie puede saltarse CloudFront y el WAF llamando directo a API Gateway.
resource "random_password" "origen_secreto" {
  length  = 40
  special = false
}

locals {
  cuenta      = data.aws_caller_identity.actual.account_id
  con_dominio = var.dominio != ""
  url_app     = local.con_dominio ? "https://${var.dominio}" : "https://${aws_cloudfront_distribution.web.domain_name}"
  url_cf      = "https://${aws_cloudfront_distribution.web.domain_name}"

  # Lambdas de negocio que atiende API Gateway (diagrama: "Lambdas de negocio [quién puede usarla]")
  lambdas_api = {
    buscar         = { handler = "buscar.handler", timeout = 10, memoria = 256 }
    disponibilidad = { handler = "disponibilidad.handler", timeout = 10, memoria = 256 }
    reservas       = { handler = "reservas.handler", timeout = 15, memoria = 256 }
    perfil         = { handler = "perfil.handler", timeout = 10, memoria = 256 }
    dueno          = { handler = "dueno.handler", timeout = 30, memoria = 256 }
    admin          = { handler = "admin.handler", timeout = 30, memoria = 256 }
  }

  # Rutas de la API -> Lambda. publica = sin JWT. Los grupos se verifican dentro de cada Lambda.
  rutas = {
    "GET /api/health"                          = { lambda = "buscar", publica = true }
    "GET /api/ciudades"                        = { lambda = "buscar", publica = true }
    "GET /api/canchas"                         = { lambda = "buscar", publica = true }
    "GET /api/canchas/{complejoId}/{canchaId}" = { lambda = "buscar", publica = true }
    "GET /api/disponibilidad"                  = { lambda = "disponibilidad", publica = true }

    "GET /api/reservas"         = { lambda = "reservas", publica = false }
    "POST /api/reservas"        = { lambda = "reservas", publica = false }
    "PUT /api/reservas/{id}"    = { lambda = "reservas", publica = false }
    "DELETE /api/reservas/{id}" = { lambda = "reservas", publica = false }

    "GET /api/perfil"                               = { lambda = "perfil", publica = false }
    "PUT /api/perfil"                               = { lambda = "perfil", publica = false }
    "PUT /api/perfil/push"                          = { lambda = "perfil", publica = false }
    "DELETE /api/perfil/push"                       = { lambda = "perfil", publica = false }
    "GET /api/favoritos"                            = { lambda = "perfil", publica = false }
    "PUT /api/favoritos/{complejoId}/{canchaId}"    = { lambda = "perfil", publica = false }
    "DELETE /api/favoritos/{complejoId}/{canchaId}" = { lambda = "perfil", publica = false }

    "POST /api/solicitudes"                                            = { lambda = "dueno", publica = false }
    "GET /api/solicitudes"                                             = { lambda = "dueno", publica = false }
    "GET /api/dueno/complejos"                                         = { lambda = "dueno", publica = false }
    "PUT /api/dueno/complejos/{complejoId}"                            = { lambda = "dueno", publica = false }
    "POST /api/dueno/complejos/{complejoId}/canchas"                   = { lambda = "dueno", publica = false }
    "PUT /api/dueno/complejos/{complejoId}/canchas/{canchaId}"         = { lambda = "dueno", publica = false }
    "POST /api/dueno/complejos/{complejoId}/canchas/{canchaId}/cierre" = { lambda = "dueno", publica = false }
    "POST /api/dueno/fotos"                                            = { lambda = "dueno", publica = false }
    "GET /api/dueno/reservas"                                          = { lambda = "dueno", publica = false }
    "POST /api/dueno/reservas"                                         = { lambda = "dueno", publica = false }
    "POST /api/dueno/reservas/{id}/no-show"                            = { lambda = "dueno", publica = false }
    "GET /api/dueno/reportes"                                          = { lambda = "dueno", publica = false }

    "GET /api/admin/solicitudes"                        = { lambda = "admin", publica = false }
    "POST /api/admin/solicitudes/{complejoId}/{accion}" = { lambda = "admin", publica = false }
    "GET /api/admin/usuarios"                           = { lambda = "admin", publica = false }
    "POST /api/admin/usuarios/{username}/{accion}"      = { lambda = "admin", publica = false }
    "GET /api/admin/reportes"                           = { lambda = "admin", publica = false }
    "GET /api/admin/auditoria"                          = { lambda = "admin", publica = false }
  }

  tablas_arn = {
    catalogo = [aws_dynamodb_table.catalogo.arn, "${aws_dynamodb_table.catalogo.arn}/index/*"]
    reservas = [aws_dynamodb_table.reservas.arn, "${aws_dynamodb_table.reservas.arn}/index/*"]
  }
}
