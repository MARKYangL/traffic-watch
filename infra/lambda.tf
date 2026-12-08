# ---------------------------------------------------------------- Lambda
# One function per responsibility, each with its own role that can do only what it needs.
# The redirect function, for example, can read one item and send to one queue, nothing else.

locals {
  functions = {
    create   = { timeout = 5, description = "Create a short link" }
    redirect = { timeout = 5, description = "Resolve a short link and redirect" }
    stats    = { timeout = 5, description = "Click statistics for one link" }
    remove   = { timeout = 5, description = "Delete a link and its counters" }
    clicks   = { timeout = 30, description = "Aggregate click events from SQS into counters" }
  }

  table = aws_dynamodb_table.links.arn
  queue = aws_sqs_queue.clicks.arn

  permissions = {
    create   = [{ actions = ["dynamodb:PutItem", "dynamodb:UpdateItem"], resources = [local.table] }]
    redirect = [{ actions = ["dynamodb:GetItem"], resources = [local.table] }, { actions = ["sqs:SendMessage"], resources = [local.queue] }]
    stats    = [{ actions = ["dynamodb:Query"], resources = [local.table] }]
    remove   = [{ actions = ["dynamodb:Query", "dynamodb:DeleteItem", "dynamodb:BatchWriteItem"], resources = [local.table] }]
    clicks = [
      { actions = ["dynamodb:UpdateItem"], resources = [local.table] },
      { actions = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes", "sqs:ChangeMessageVisibility"], resources = [local.queue] },
    ]
  }

  public_base_url = var.custom_domain != "" ? "https://${var.custom_domain}" : ""
}

data "archive_file" "fn" {
  for_each    = local.functions
  type        = "zip"
  source_file = "${path.module}/../backend/dist/${each.key}/index.mjs"
  output_path = "${path.module}/.build/${each.key}.zip"
}

data "aws_iam_policy_document" "assume_lambda" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "fn" {
  for_each           = local.functions
  name               = "${var.name}-${each.key}"
  assume_role_policy = data.aws_iam_policy_document.assume_lambda.json
}

resource "aws_cloudwatch_log_group" "fn" {
  for_each          = local.functions
  name              = "/aws/lambda/${var.name}-${each.key}"
  retention_in_days = 14
}

data "aws_iam_policy_document" "fn" {
  for_each = local.functions

  dynamic "statement" {
    for_each = local.permissions[each.key]
    content {
      actions   = statement.value.actions
      resources = statement.value.resources
    }
  }

  statement {
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.fn[each.key].arn}:*"]
  }
}

resource "aws_iam_role_policy" "fn" {
  for_each = local.functions
  name     = "least-privilege"
  role     = aws_iam_role.fn[each.key].id
  policy   = data.aws_iam_policy_document.fn[each.key].json
}

resource "aws_lambda_function" "fn" {
  for_each         = local.functions
  function_name    = "${var.name}-${each.key}"
  description      = each.value.description
  role             = aws_iam_role.fn[each.key].arn
  runtime          = "nodejs22.x"
  architectures    = ["arm64"] # Graviton: ~20% cheaper per GB-second than x86
  handler          = "index.handler"
  filename         = data.archive_file.fn[each.key].output_path
  source_code_hash = data.archive_file.fn[each.key].output_base64sha256
  memory_size      = 256
  timeout          = each.value.timeout

  environment {
    variables = {
      TABLE_NAME         = aws_dynamodb_table.links.name
      QUEUE_URL          = aws_sqs_queue.clicks.url
      DAILY_CREATE_LIMIT = tostring(var.daily_create_limit)
      PUBLIC_BASE_URL    = local.public_base_url
      DASHBOARD_URL      = var.dashboard_url
      NODE_OPTIONS       = "--enable-source-maps"
    }
  }

  logging_config {
    log_format = "JSON"
    log_group  = aws_cloudwatch_log_group.fn[each.key].name
  }

  depends_on = [aws_iam_role_policy.fn]
}

# batches of up to 100 clicks, or whatever arrived within 5 seconds
resource "aws_lambda_event_source_mapping" "clicks" {
  event_source_arn                   = aws_sqs_queue.clicks.arn
  function_name                      = aws_lambda_function.fn["clicks"].arn
  batch_size                         = 100
  maximum_batching_window_in_seconds = 5

  scaling_config {
    maximum_concurrency = 2 # few writers → fewer conflicting updates on hot counters
  }
}
