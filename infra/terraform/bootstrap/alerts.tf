# E-mails of Alertmanager (CYBER-632). Permanent: each address confirms its subscription once, not at every session.
# Alertmanager publishes with its own role: infra/terraform/platform/observability.tf.

resource "aws_sns_topic" "alerts" {
  name = "${var.project}-alerts"
  # AWS managed key: free, and usable by every principal of the account allowed to publish
  kms_master_key_id = "alias/aws/sns"

  depends_on = [aws_budgets_budget.monthly]
}

# Same people as the budget alerts. AWS sends them a confirmation link: no alert before it is opened.
resource "aws_sns_topic_subscription" "alerts" {
  for_each = toset(var.budget_alert_emails)

  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = each.value
}
