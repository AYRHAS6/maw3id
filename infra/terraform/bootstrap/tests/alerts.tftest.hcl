# E-mails of Alertmanager (CYBER-632). No AWS access, everything is mocked. Run with `terraform test`.

mock_provider "aws" {
  mock_data "aws_caller_identity" { defaults = { account_id = "111122223333" } }
  mock_data "aws_partition" { defaults = { partition = "aws" } }
  mock_data "aws_iam_policy_document" { defaults = { json = "{}" } }
  mock_resource "aws_iam_policy" { defaults = { arn = "arn:aws:iam::111122223333:policy/tiko-ecr-push" } }
}

variables {
  budget_alert_emails = ["one@example.com", "two@example.com"]
}

run "alerts_reach_the_team_by_email" {
  command = plan
  # platform and gitops build the ARN from this name
  assert {
    condition     = aws_sns_topic.alerts.name == "tiko-alerts" && aws_sns_topic.alerts.kms_master_key_id != null
    error_message = "the topic is encrypted, and its name is the one used by platform"
  }
  assert {
    condition     = toset([for s in aws_sns_topic_subscription.alerts : s.endpoint]) == toset(var.budget_alert_emails) && alltrue([for s in aws_sns_topic_subscription.alerts : s.protocol == "email"])
    error_message = "every address of the team receives the alerts"
  }
}
