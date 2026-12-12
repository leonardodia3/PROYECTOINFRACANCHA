locals {
  habilitar_push = var.firebase_web != null && var.fcm_service_account_json != ""
}
