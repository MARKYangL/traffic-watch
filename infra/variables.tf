variable "name" {
  description = "Prefix for every resource name."
  type        = string
  default     = "hop"
}

variable "region" {
  type    = string
  default = "us-west-2"
}

variable "web_origin" {
  description = "Origin of the dashboard, allowed by CORS (e.g. https://user.github.io)."
  type        = string
}

variable "dashboard_url" {
  description = "Where the bare short domain redirects to (the dashboard)."
  type        = string
  default     = ""
}

variable "alert_email" {
  description = "Receives alarm and budget emails. Leave empty to skip alerts."
  type        = string
  default     = ""
  sensitive   = true
}

variable "monthly_budget_usd" {
  description = "Account-wide monthly cost budget; emails at 80% actual and 100% forecast."
  type        = number
  default     = 5
}

variable "daily_create_limit" {
  description = "Links one visitor (IP) may create per day."
  type        = number
  default     = 50
}

variable "rate_limit" {
  description = "API Gateway steady-state requests per second, across all clients."
  type        = number
  default     = 20
}

variable "burst_limit" {
  type    = number
  default = 40
}

variable "custom_domain" {
  description = "Optional short domain, e.g. go.example.com. Needs certificate_arn (ACM, same region)."
  type        = string
  default     = ""
}

variable "certificate_arn" {
  type    = string
  default = ""
}
