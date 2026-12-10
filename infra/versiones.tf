terraform {
  required_version = ">= 1.10"

  required_providers {
    aws     = { source = "hashicorp/aws", version = ">= 5.80" }
    archive = { source = "hashicorp/archive", version = ">= 2.4" }
    random  = { source = "hashicorp/random", version = ">= 3.6" }
  }

  # Estado remoto en us-east-2 con bloqueo nativo de S3 (archivo .tflock).
  # El nombre del bucket se pasa al iniciar: terraform init -backend-config="bucket=<bucket_estado>"
  backend "s3" {
    key          = "cancha-go/terraform.tfstate"
    region       = "us-east-2"
    encrypt      = true
    use_lockfile = true
  }
}

# Región de producción: atiende a los usuarios
provider "aws" {
  region = "us-east-1"
  default_tags {
    tags = { Proyecto = var.proyecto, Region = "produccion" }
  }
}

# Región de recuperación: copias, réplicas, estado de Terraform y sonda externa
provider "aws" {
  alias  = "recuperacion"
  region = "us-east-2"
  default_tags {
    tags = { Proyecto = var.proyecto, Region = "recuperacion" }
  }
}

data "aws_caller_identity" "actual" {}
data "aws_region" "actual" {}
