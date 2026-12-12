variable "proyecto" {
  description = "Prefijo de todos los recursos"
  type        = string
  default     = "cancha-go"
}

variable "email_alertas" {
  description = "Correo del equipo técnico que recibe alarmas, presupuesto y caídas"
  type        = string
}

variable "admin_email" {
  description = "Correo de la primera cuenta de administrador (recibe una contraseña temporal)"
  type        = string
}

variable "ses_remitente" {
  description = "Correo remitente de SES (se verifica al crear; SES debe salir del modo sandbox para producción)"
  type        = string
}

variable "dominio" {
  description = "Dominio propio, por ejemplo cancha-go.pe. Vacío = se usa la dirección de CloudFront"
  type        = string
  default     = ""
}

variable "habilitar_waf" {
  description = "Asocia una web ACL de AWS WAF a CloudFront"
  type        = bool
  default     = true
}


variable "fcm_service_account_json" {
  description = "Contenido del JSON de la cuenta de servicio de Firebase (para SNS push con FCM HTTP v1)"
  type        = string
  sensitive   = true
  default     = ""
}

variable "firebase_web" {
  validation {
    condition     = (var.firebase_web == null) == (var.fcm_service_account_json == "")
    error_message = "Configura firebase_web y fcm_service_account_json juntos, o deja ambos vacíos para usar SES."
  }
  default     = null
  description = "Configuración web de Firebase (consola de Firebase > Configuración del proyecto)"
  type = object({
    apiKey            = string
    authDomain        = string
    projectId         = string
    messagingSenderId = string
    appId             = string
    vapidKey          = string
  })
}

variable "presupuesto_mensual_usd" {
  description = "Monto de AWS Budgets; avisos al 80 % y 100 %"
  type        = number
  default     = 40
}

variable "limite_peticiones_por_segundo" {
  type    = number
  default = 100
}

variable "rafaga_peticiones" {
  type    = number
  default = 200
}

variable "reservar_concurrencia" {
  description = "Reservar concurrencia por función solo cuando la cuota regional permita conservar el mínimo sin reserva; cuentas nuevas con cuota 10 deben dejarlo en false"
  type        = bool
  default     = false
}
