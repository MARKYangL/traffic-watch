terraform {
  required_version = ">= 1.10"

  required_providers {
    aws     = { source = "hashicorp/aws", version = "~> 6.0" }
    archive = { source = "hashicorp/archive", version = "~> 2.7" }
  }

  # State lives in S3 (bucket created by bootstrap.yaml). Bucket and region are passed to
  # `terraform init -backend-config=...` so nothing account-specific is committed.
  # use_lockfile = native S3 state locking (Terraform 1.10+), no DynamoDB lock table needed.
  backend "s3" {
    key          = "hop/terraform.tfstate"
    use_lockfile = true
    encrypt      = true
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { Project = var.name, ManagedBy = "terraform", Repository = "github.com/MARKYangL/hop" }
  }
}

data "aws_caller_identity" "current" {}
