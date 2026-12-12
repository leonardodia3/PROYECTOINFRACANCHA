# Preserva direcciones del estado al separar rutas públicas y protegidas.
moved {
  from = aws_apigatewayv2_route.rutas["GET /api/health"]
  to   = aws_apigatewayv2_route.publicas["GET /api/health"]
}
moved {
  from = aws_apigatewayv2_route.rutas["GET /api/ciudades"]
  to   = aws_apigatewayv2_route.publicas["GET /api/ciudades"]
}
moved {
  from = aws_apigatewayv2_route.rutas["GET /api/canchas"]
  to   = aws_apigatewayv2_route.publicas["GET /api/canchas"]
}
moved {
  from = aws_apigatewayv2_route.rutas["GET /api/canchas/{complejoId}/{canchaId}"]
  to   = aws_apigatewayv2_route.publicas["GET /api/canchas/{complejoId}/{canchaId}"]
}
moved {
  from = aws_apigatewayv2_route.rutas["GET /api/disponibilidad"]
  to   = aws_apigatewayv2_route.publicas["GET /api/disponibilidad"]
}
moved {
  from = aws_apigatewayv2_route.rutas["GET /api/reservas"]
  to   = aws_apigatewayv2_route.privadas["GET /api/reservas"]
}
moved {
  from = aws_apigatewayv2_route.rutas["POST /api/reservas"]
  to   = aws_apigatewayv2_route.privadas["POST /api/reservas"]
}
moved {
  from = aws_apigatewayv2_route.rutas["PUT /api/reservas/{id}"]
  to   = aws_apigatewayv2_route.privadas["PUT /api/reservas/{id}"]
}
moved {
  from = aws_apigatewayv2_route.rutas["DELETE /api/reservas/{id}"]
  to   = aws_apigatewayv2_route.privadas["DELETE /api/reservas/{id}"]
}
moved {
  from = aws_apigatewayv2_route.rutas["GET /api/perfil"]
  to   = aws_apigatewayv2_route.privadas["GET /api/perfil"]
}
moved {
  from = aws_apigatewayv2_route.rutas["PUT /api/perfil"]
  to   = aws_apigatewayv2_route.privadas["PUT /api/perfil"]
}
moved {
  from = aws_apigatewayv2_route.rutas["PUT /api/perfil/push"]
  to   = aws_apigatewayv2_route.privadas["PUT /api/perfil/push"]
}
moved {
  from = aws_apigatewayv2_route.rutas["DELETE /api/perfil/push"]
  to   = aws_apigatewayv2_route.privadas["DELETE /api/perfil/push"]
}
moved {
  from = aws_apigatewayv2_route.rutas["GET /api/favoritos"]
  to   = aws_apigatewayv2_route.privadas["GET /api/favoritos"]
}
moved {
  from = aws_apigatewayv2_route.rutas["PUT /api/favoritos/{complejoId}/{canchaId}"]
  to   = aws_apigatewayv2_route.privadas["PUT /api/favoritos/{complejoId}/{canchaId}"]
}
moved {
  from = aws_apigatewayv2_route.rutas["DELETE /api/favoritos/{complejoId}/{canchaId}"]
  to   = aws_apigatewayv2_route.privadas["DELETE /api/favoritos/{complejoId}/{canchaId}"]
}
moved {
  from = aws_apigatewayv2_route.rutas["POST /api/solicitudes"]
  to   = aws_apigatewayv2_route.privadas["POST /api/solicitudes"]
}
moved {
  from = aws_apigatewayv2_route.rutas["GET /api/solicitudes"]
  to   = aws_apigatewayv2_route.privadas["GET /api/solicitudes"]
}
moved {
  from = aws_apigatewayv2_route.rutas["GET /api/dueno/complejos"]
  to   = aws_apigatewayv2_route.privadas["GET /api/dueno/complejos"]
}
moved {
  from = aws_apigatewayv2_route.rutas["PUT /api/dueno/complejos/{complejoId}"]
  to   = aws_apigatewayv2_route.privadas["PUT /api/dueno/complejos/{complejoId}"]
}
moved {
  from = aws_apigatewayv2_route.rutas["POST /api/dueno/complejos/{complejoId}/canchas"]
  to   = aws_apigatewayv2_route.privadas["POST /api/dueno/complejos/{complejoId}/canchas"]
}
moved {
  from = aws_apigatewayv2_route.rutas["PUT /api/dueno/complejos/{complejoId}/canchas/{canchaId}"]
  to   = aws_apigatewayv2_route.privadas["PUT /api/dueno/complejos/{complejoId}/canchas/{canchaId}"]
}
moved {
  from = aws_apigatewayv2_route.rutas["POST /api/dueno/complejos/{complejoId}/canchas/{canchaId}/cierre"]
  to   = aws_apigatewayv2_route.privadas["POST /api/dueno/complejos/{complejoId}/canchas/{canchaId}/cierre"]
}
moved {
  from = aws_apigatewayv2_route.rutas["POST /api/dueno/fotos"]
  to   = aws_apigatewayv2_route.privadas["POST /api/dueno/fotos"]
}
moved {
  from = aws_apigatewayv2_route.rutas["GET /api/dueno/reservas"]
  to   = aws_apigatewayv2_route.privadas["GET /api/dueno/reservas"]
}
moved {
  from = aws_apigatewayv2_route.rutas["POST /api/dueno/reservas"]
  to   = aws_apigatewayv2_route.privadas["POST /api/dueno/reservas"]
}
moved {
  from = aws_apigatewayv2_route.rutas["POST /api/dueno/reservas/{id}/no-show"]
  to   = aws_apigatewayv2_route.privadas["POST /api/dueno/reservas/{id}/no-show"]
}
moved {
  from = aws_apigatewayv2_route.rutas["GET /api/dueno/reportes"]
  to   = aws_apigatewayv2_route.privadas["GET /api/dueno/reportes"]
}
moved {
  from = aws_apigatewayv2_route.rutas["GET /api/admin/solicitudes"]
  to   = aws_apigatewayv2_route.privadas["GET /api/admin/solicitudes"]
}
moved {
  from = aws_apigatewayv2_route.rutas["POST /api/admin/solicitudes/{complejoId}/{accion}"]
  to   = aws_apigatewayv2_route.privadas["POST /api/admin/solicitudes/{complejoId}/{accion}"]
}
moved {
  from = aws_apigatewayv2_route.rutas["GET /api/admin/usuarios"]
  to   = aws_apigatewayv2_route.privadas["GET /api/admin/usuarios"]
}
moved {
  from = aws_apigatewayv2_route.rutas["POST /api/admin/usuarios/{username}/{accion}"]
  to   = aws_apigatewayv2_route.privadas["POST /api/admin/usuarios/{username}/{accion}"]
}
moved {
  from = aws_apigatewayv2_route.rutas["GET /api/admin/reportes"]
  to   = aws_apigatewayv2_route.privadas["GET /api/admin/reportes"]
}
moved {
  from = aws_apigatewayv2_route.rutas["GET /api/admin/auditoria"]
  to   = aws_apigatewayv2_route.privadas["GET /api/admin/auditoria"]
}

moved {
  from = aws_iam_role_policy.lambda["post_registro"]
  to   = aws_iam_role_policy.post_registro
}
