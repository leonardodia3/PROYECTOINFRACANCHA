# Costos estimados y condiciones de autorización

Referencia: 12 de diciembre de 2026. Regiones: producción `us-east-1`, recuperación `us-east-2`. CloudFront y WAF se crean con pago por uso. No se contrata un plan Pro fijo. Jenkins y Grafana usan Docker local.

## Base de referencia para un mes completo

| Concepto | USD/mes de referencia |
|---|---:|
| WAF: una ACL | 5 |
| WAF: cuatro reglas/grupos | 4 |
| KMS: claves regionales | 2 |
| CloudWatch: ocho métricas custom/sonda | 2.40 |
| CloudWatch: alarmas estándar | 1.50 |
| **Subtotal de referencia** | **14.90** |

El cálculo se realizó con `Decimal` y se conserva en `reports/costos-base.json`. Incluye las dos claves regionales, 15 alarmas y, como supuesto, ocho métricas de negocio/sonda activas durante el mes. No incluye consumo variable ni descuenta créditos o cuotas gratuitas. Las métricas y alarmas se prorratean; no todas las métricas existen antes de emitir datos.

Fuentes oficiales: [WAF](https://aws.amazon.com/waf/pricing/), [KMS](https://aws.amazon.com/kms/pricing/), [CloudWatch](https://aws.amazon.com/cloudwatch/pricing/). Los valores son una referencia para revisar el plan, no una factura ni una cotización total.

## Consumo adicional que debe revisarse

API Gateway y Lambda dependen de peticiones y duración. DynamoDB depende de unidades de lectura/escritura, transacciones, almacenamiento y PITR. S3 y CloudFront dependen de GB almacenados/transferidos, solicitudes, versionado y replicación. AWS Backup depende del volumen retenido y de las copias regionales. Logs, X-Ray, consultas del dashboard, SQS, Scheduler, SES y SNS añaden cargos según el uso.

Cognito factura por usuarios activos y nivel del pool, con cuotas que deben comprobarse para la cuenta. Los 2.000 activos del documento son un supuesto, no un resultado. [Precios de Cognito](https://aws.amazon.com/cognito/pricing/). No se atribuyen créditos de cuenta ni capa gratuita sin verificarlos.

No se publica una suma mensual cerrada porque aún no se ha medido el tráfico, volumen de fotos, retención efectiva ni duración de funciones. Para una proyección de consumo, completa [AWS Pricing Calculator](https://calculator.aws/) con esos datos. El subtotal anterior es solo la parte identificable del diseño.

## Controles del proyecto

El presupuesto configurado es 40 USD/mes; las notificaciones se envían al 80 % y 100 %. **Budgets no limita ni apaga el gasto.** La cuota de 100 peticiones/s de la API tampoco constituye un límite de facturación. La cuota regional Lambda verificada es 10: limita la demostración y puede producir throttling bajo carga; no se presenta el objetivo de 300/500 usuarios como capacidad alcanzada.

Se desactivaron métricas detalladas por ruta de HTTP API para evitar multiplicar series pagadas sin necesidad del dashboard. Se mantienen las métricas estándar por API, las alarmas y las métricas de negocio con cardinalidad limitada al proyecto. El dashboard solo consulta mientras está abierto; conviene cerrar pestañas de monitoreo al terminar la demostración.

El script k6 conserva el pico de 300 y el escenario de 500 usuarios, con una petición cada 6 segundos por usuario. La segunda cifra representa aproximadamente 83,33 peticiones/s en el patrón del script, sin contar latencia. Es un objetivo de diseño; la prueba necesita autorización independiente y un reporte medido.

Antes del primer apply se revisan el plan y el inventario, incluida cualquier destrucción. Bootstrap y aplicación requieren aprobaciones distintas. La autorización de despliegue no autoriza una carga de 300/500 usuarios, destruir infraestructura ni habilitar servicios opcionales no revisados.

## Estado parcial y cargos mientras se espera a AWS

CloudFront bloqueó la creación por verificación de cuenta y producción quedó parcial. El estado registra una clave KMS de recuperación, WAF con cuatro reglas y una alarma estándar; su equivalente mensual de referencia es **10,10 USD**, más almacenamiento, solicitudes y demás consumo variable. El cálculo con Decimal se conserva en `reports/costos-parciales.json`. No es la factura acumulada: el tiempo efectivo se prorratea y todavía no hay métricas de negocio emitidas por la aplicación.

El presupuesto de 40 USD quedó pendiente en el primer apply. La configuración se corrigió para enviar avisos directamente al correo técnico y poder recuperarlo con un plan aislado de Jenkins, sin depender de CloudFront. Solo el reporte de la ejecución y la consulta a Budgets acreditan que esté activo. No se destruyen recursos para evitar cargos sin autorización del propietario.
