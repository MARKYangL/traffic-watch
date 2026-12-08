output "api_url" {
  description = "Base URL of the API and of every short link."
  value       = var.custom_domain != "" ? "https://${var.custom_domain}" : aws_apigatewayv2_api.http.api_endpoint
}

output "custom_domain_target" {
  description = "Point a CNAME for custom_domain at this host."
  value       = var.custom_domain != "" ? aws_apigatewayv2_domain_name.custom[0].domain_name_configuration[0].target_domain_name : null
}

output "dashboard" {
  description = "CloudWatch dashboard."
  value       = "https://${var.region}.console.aws.amazon.com/cloudwatch/home?region=${var.region}#dashboards/dashboard/${aws_cloudwatch_dashboard.main.dashboard_name}"
}

output "table_name" {
  value = aws_dynamodb_table.links.name
}
