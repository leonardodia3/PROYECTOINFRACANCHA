# Flujos detallados

Estos diagramas describen el código. Los resultados operativos se acreditan con pruebas y capturas reales.

## Reserva y concurrencia

```mermaid
sequenceDiagram
  participant C as Cliente
  participant CF as CloudFront y WAF
  participant A as HTTP API y JWT
  participant L as Lambda reservas
  participant D as DynamoDB
  C->>CF: POST /api/reservas + Bearer JWT
  CF->>A: JWT + cabecera de origen
  A->>L: Claims verificados
  L->>D: Leer perfil y cancha
  L->>D: TransactWrite: slot libre + reserva + auditoría + condición de bloqueo
  alt Conflicto o bloqueo concurrente
    D-->>L: Transacción cancelada
    L-->>C: 409, sin cambios parciales
  else Confirmada
    D-->>L: Commit
    L-->>C: 200 con reserva
  end
```

Reprogramar exige que el slot anterior siga perteneciendo a la reserva y que fecha/hora no hayan cambiado desde la lectura. Reprogramar al mismo horario es una operación sin cambios. Las inasistencias actualizan reserva, perfil y auditoría en la misma transacción.

## Avisos y recordatorios

```mermaid
flowchart LR
  D[DynamoDB Streams] --> E[Lambda evento-aviso]
  E -->|Mensaje de aviso| Q[SQS avisos]
  E -->|Horario idempotente| S[EventBridge Scheduler]
  S -->|Dos horas antes| Q
  Q --> V[Lambda envío]
  V -->|Push configurado| N[SNS FCM]
  N --> F[Firebase Cloud Messaging]
  F --> B[Navegador]
  V -->|Sin endpoint push| M[Amazon SES]
  M --> C[Correo verificado]
  D -.->|Fallos agotados| SD[DLQ de Streams]
  Q -.->|Redrive después de 3 intentos| QD[DLQ de avisos]
  S -.->|Fallo de entrega| ED[DLQ de Scheduler]
```

Los mensajes de recordatorio incluyen reserva, fecha y hora. El consumidor vuelve a leer la reserva con consistencia fuerte y descarta recordatorios obsoletos. SQS y Streams entregan al menos una vez: la programación es idempotente por horario, pero los avisos y contadores pueden repetirse después de reintentos. No se afirma entrega exactamente una vez.

Scheduler invoca Lambda asíncronamente. Las tareas de exportación y sonda también disponen de DLQ de Lambda para fallos posteriores a la aceptación de la invocación; su DLQ de Scheduler cubre el fallo de entrega al servicio.

## CI y CD

```mermaid
flowchart TD
  G[Push o Pull Request] --> CI[GitHub Actions]
  CI --> T[Pruebas Node y Python]
  CI --> C[Checkov completo]
  CI --> V[Terraform fmt y validate en tres raíces]
  G --> J[Jenkins multibranch]
  J --> L[Validaciones locales equivalentes]
  L --> S{Main y último CI del mismo SHA exitoso}
  S -->|Sí y bootstrap solicitado| BP[Plan del estado remoto]
  BP --> BA[Aprobación independiente de bootstrap]
  BA --> BS[Crear solo el backend del estado]
  S -->|Sí y despliegue solicitado| P[Plan de producción con backend remoto]
  BS --> P
  P --> A[Aprobación manual de producción]
  A --> AP[Aplicar el plan guardado]
  AP --> F[Publicar frontend e invalidar CloudFront]
  F --> H[Prueba real de /api/health]
```

Cualquier fallo detiene el pipeline. GitHub Actions no modifica infraestructura ni utiliza credenciales AWS. Jenkins no ejecuta bootstrap ni producción por defecto y vuelve a comprobar el SHA de main antes del apply.

## Recuperación

```mermaid
flowchart LR
  D[DynamoDB us-east-1] --> P[PITR]
  D --> B[AWS Backup diario y mensual]
  B --> V[Bóveda cifrada us-east-1]
  B --> C[Copia cifrada us-east-2]
  F[S3 fotos us-east-1] --> R[Replicación S3 us-east-2]
  U[Cognito] --> E[Export de atributos y grupos 03:30 Lima]
  E --> S[S3 privado us-east-2]
  O[Sonda us-east-2] -->|HTTPS /api/health| CF[CloudFront]
  O --> CW[CloudWatch y SNS de recuperación]
```

Restaurar tablas o usuarios es una operación aparte. El export de Cognito no recupera contraseñas ni conserva automáticamente los `sub` originales. Los RPO/RTO no se presentan como medidos hasta ejecutar una restauración y cronometrarla.
