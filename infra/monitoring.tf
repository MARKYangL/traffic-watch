# ---------------------------------------------------------------- alerts
resource "aws_sns_topic" "alerts" {
  name = "${var.name}-alerts"
}

resource "aws_sns_topic_subscription" "email" {
  count     = var.alert_email != "" ? 1 : 0
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email # AWS sends a confirmation email first
}

locals {
  alarm_defaults = {
    period              = 300
    evaluation_periods  = 1
    treat_missing_data  = "notBreaching"
    alarm_actions       = [aws_sns_topic.alerts.arn]
    ok_actions          = [aws_sns_topic.alerts.arn]
    comparison_operator = "GreaterThanOrEqualToThreshold"
  }
}

resource "aws_cloudwatch_metric_alarm" "api_5xx" {
  alarm_name          = "${var.name}-api-5xx"
  alarm_description   = "API returned 5 or more server errors in 5 minutes"
  namespace           = "AWS/ApiGateway"
  metric_name         = "5xx"
  dimensions          = { ApiId = aws_apigatewayv2_api.http.id, Stage = "$default" }
  statistic           = "Sum"
  threshold           = 5
  period              = local.alarm_defaults.period
  evaluation_periods  = local.alarm_defaults.evaluation_periods
  treat_missing_data  = local.alarm_defaults.treat_missing_data
  comparison_operator = local.alarm_defaults.comparison_operator
  alarm_actions       = local.alarm_defaults.alarm_actions
  ok_actions          = local.alarm_defaults.ok_actions
}

resource "aws_cloudwatch_metric_alarm" "fn_errors" {
  for_each            = local.functions
  alarm_name          = "${var.name}-${each.key}-errors"
  alarm_description   = "Lambda ${each.key} threw an error"
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = aws_lambda_function.fn[each.key].function_name }
  statistic           = "Sum"
  threshold           = 1
  period              = local.alarm_defaults.period
  evaluation_periods  = local.alarm_defaults.evaluation_periods
  treat_missing_data  = local.alarm_defaults.treat_missing_data
  comparison_operator = local.alarm_defaults.comparison_operator
  alarm_actions       = local.alarm_defaults.alarm_actions
  ok_actions          = local.alarm_defaults.ok_actions
}

resource "aws_cloudwatch_metric_alarm" "redirect_latency" {
  alarm_name          = "${var.name}-redirect-p99"
  alarm_description   = "p99 redirect duration above 500 ms for 15 minutes"
  namespace           = "AWS/Lambda"
  metric_name         = "Duration"
  dimensions          = { FunctionName = aws_lambda_function.fn["redirect"].function_name }
  extended_statistic  = "p99"
  threshold           = 500
  period              = 300
  evaluation_periods  = 3
  treat_missing_data  = local.alarm_defaults.treat_missing_data
  comparison_operator = "GreaterThanThreshold"
  alarm_actions       = local.alarm_defaults.alarm_actions
  ok_actions          = local.alarm_defaults.ok_actions
}

resource "aws_cloudwatch_metric_alarm" "dlq" {
  alarm_name          = "${var.name}-clicks-dlq"
  alarm_description   = "Click batches failed 3 times and landed in the dead-letter queue"
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateNumberOfMessagesVisible"
  dimensions          = { QueueName = aws_sqs_queue.clicks_dlq.name }
  statistic           = "Maximum"
  threshold           = 1
  period              = local.alarm_defaults.period
  evaluation_periods  = local.alarm_defaults.evaluation_periods
  treat_missing_data  = local.alarm_defaults.treat_missing_data
  comparison_operator = local.alarm_defaults.comparison_operator
  alarm_actions       = local.alarm_defaults.alarm_actions
  ok_actions          = local.alarm_defaults.ok_actions
}

resource "aws_cloudwatch_metric_alarm" "queue_age" {
  alarm_name          = "${var.name}-clicks-backlog"
  alarm_description   = "Oldest unprocessed click is more than 5 minutes old"
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateAgeOfOldestMessage"
  dimensions          = { QueueName = aws_sqs_queue.clicks.name }
  statistic           = "Maximum"
  threshold           = 300
  period              = local.alarm_defaults.period
  evaluation_periods  = local.alarm_defaults.evaluation_periods
  treat_missing_data  = local.alarm_defaults.treat_missing_data
  comparison_operator = local.alarm_defaults.comparison_operator
  alarm_actions       = local.alarm_defaults.alarm_actions
  ok_actions          = local.alarm_defaults.ok_actions
}

# ---------------------------------------------------------------- cost guard
# Account-wide on purpose: a safety net for a personal AWS account.
resource "aws_budgets_budget" "monthly" {
  count        = var.alert_email != "" ? 1 : 0
  name         = "${var.name}-monthly"
  budget_type  = "COST"
  limit_amount = tostring(var.monthly_budget_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 80
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.alert_email]
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    notification_type          = "FORECASTED"
    subscriber_email_addresses = [var.alert_email]
  }
}

# ---------------------------------------------------------------- dashboard
locals {
  fn_names = { for k, f in aws_lambda_function.fn : k => f.function_name }
  widget = {
    width  = 12
    height = 6
    type   = "metric"
  }
}

resource "aws_cloudwatch_dashboard" "main" {
  dashboard_name = var.name
  dashboard_body = jsonencode({
    widgets = [
      merge(local.widget, { x = 0, y = 0, properties = {
        title = "Requests and errors", region = var.region, stat = "Sum", period = 60, view = "timeSeries"
        metrics = [
          ["AWS/ApiGateway", "Count", "ApiId", aws_apigatewayv2_api.http.id, "Stage", "$default", { label = "requests" }],
          [".", "4xx", ".", ".", ".", ".", { label = "4xx" }],
          [".", "5xx", ".", ".", ".", ".", { label = "5xx" }],
        ]
      } }),
      merge(local.widget, { x = 12, y = 0, properties = {
        title = "Redirect latency (ms)", region = var.region, period = 60, view = "timeSeries"
        metrics = [
          ["AWS/Lambda", "Duration", "FunctionName", local.fn_names.redirect, { stat = "p50", label = "p50" }],
          ["...", { stat = "p99", label = "p99" }],
          ["AWS/ApiGateway", "Latency", "ApiId", aws_apigatewayv2_api.http.id, "Stage", "$default", { stat = "p99", label = "API p99 (end to end)" }],
        ]
      } }),
      merge(local.widget, { x = 0, y = 6, properties = {
        title   = "Lambda errors", region = var.region, stat = "Sum", period = 60, view = "timeSeries"
        metrics = [for k, n in local.fn_names : ["AWS/Lambda", "Errors", "FunctionName", n, { label = k }]]
      } }),
      merge(local.widget, { x = 12, y = 6, properties = {
        title = "Click pipeline", region = var.region, period = 60, view = "timeSeries"
        metrics = [
          ["AWS/SQS", "NumberOfMessagesSent", "QueueName", aws_sqs_queue.clicks.name, { stat = "Sum", label = "clicks queued" }],
          [".", "ApproximateAgeOfOldestMessage", ".", ".", { stat = "Maximum", label = "oldest (s)", yAxis = "right" }],
          [".", "ApproximateNumberOfMessagesVisible", ".", aws_sqs_queue.clicks_dlq.name, { stat = "Maximum", label = "dead letters" }],
        ]
      } }),
    ]
  })
}
