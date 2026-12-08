# ---------------------------------------------------------------- DynamoDB
# Single table, on-demand billing: costs nothing when idle, scales without capacity planning.
# Key design is documented in backend/src/lib/db.ts.
resource "aws_dynamodb_table" "links" {
  name         = "${var.name}-links"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "PK"
  range_key    = "SK"

  attribute {
    name = "PK"
    type = "S"
  }
  attribute {
    name = "SK"
    type = "S"
  }

  # expired links and rate-limit counters delete themselves
  ttl {
    attribute_name = "ttl"
    enabled        = true
  }

  point_in_time_recovery {
    enabled = true
  }
}

# ---------------------------------------------------------------- SQS
# Clicks are queued by the redirect function and aggregated in batches by the clicks function.
resource "aws_sqs_queue" "clicks_dlq" {
  name                      = "${var.name}-clicks-dlq"
  message_retention_seconds = 1209600 # 14 days, time to investigate
  sqs_managed_sse_enabled   = true
}

resource "aws_sqs_queue" "clicks" {
  name                       = "${var.name}-clicks"
  visibility_timeout_seconds = 180 # 6× the consumer timeout, as AWS recommends
  message_retention_seconds  = 345600
  sqs_managed_sse_enabled    = true
  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.clicks_dlq.arn
    maxReceiveCount     = 3
  })
}
