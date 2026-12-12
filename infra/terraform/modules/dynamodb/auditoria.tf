
resource "aws_dynamodb_table" "auditoria" {
  #checkov:skip=CKV_AWS_119:Prototipo histórico de staging sin datos reales; usa SSE administrado por AWS. Producción usa CMK en infra/dynamodb.tf.
  name         = "${var.project_name}-${var.environment}-auditoria"
  billing_mode = "PAY_PER_REQUEST"

  hash_key  = "PK"
  range_key = "SK"

  attribute {
    name = "PK"
    type = "S"
  }

  attribute {
    name = "SK"
    type = "S"
  }

  point_in_time_recovery {
    enabled = true
  }

  server_side_encryption {
    enabled = true
  }

  tags = {
    Project     = var.project_name
    Environment = var.environment
    ManagedBy   = "Terraform"
  }
}
