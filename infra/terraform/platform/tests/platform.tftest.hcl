# No AWS access: the provider and the network state are mocked. Run with `terraform test`.

mock_provider "aws" {
  mock_data "aws_caller_identity" {
    defaults = { account_id = "111122223333", arn = "arn:aws:sts::111122223333:assumed-role/tester/session" }
  }
  mock_data "aws_partition" { defaults = { partition = "aws", dns_suffix = "amazonaws.com" } }
  mock_data "aws_iam_session_context" { defaults = { issuer_arn = "arn:aws:iam::111122223333:role/tester" } }
  mock_data "aws_iam_policy_document" { defaults = { json = "{}" } }
}

mock_provider "tls" {}
mock_provider "time" {}

override_data {
  target = data.terraform_remote_state.network
  values = { outputs = { vpc_id = "vpc-1", private_subnet_ids = ["subnet-1", "subnet-2"] } }
}

override_data {
  target = data.terraform_remote_state.secrets
  values = { outputs = {
    kms_key_arn = "arn:aws:kms:eu-north-1:111122223333:key/11111111-2222-3333-4444-555555555555"
    eso_secret_arns = [
      "arn:aws:secretsmanager:eu-north-1:111122223333:secret:tiko/db/platform-123456",
      "arn:aws:secretsmanager:eu-north-1:111122223333:secret:tiko/production/application-123456"
    ]
  } }
}

variables {
  api_allowed_cidrs = ["203.0.113.10/32"]
}

run "pod_volumes_are_encrypted" {
  command = plan
  assert {
    condition     = aws_ebs_encryption_by_default.this.enabled
    error_message = "the EBS driver creates volumes in clear without this setting"
  }
}

run "api_is_never_open_to_everyone" {
  command = plan
  variables { api_allowed_cidrs = ["0.0.0.0/0"] }
  expect_failures = [var.api_allowed_cidrs]
}

run "api_needs_an_address" {
  command = plan
  variables { api_allowed_cidrs = [] }
  expect_failures = [var.api_allowed_cidrs]
}

run "api_is_not_opened_in_two_halves" {
  command = plan
  variables { api_allowed_cidrs = ["0.0.0.0/1", "128.0.0.0/1"] }
  expect_failures = [var.api_allowed_cidrs]
}

run "node_count_is_limited" {
  command = plan
  variables { node_count = 10 }
  expect_failures = [var.node_count]
}

run "eso_can_only_read_the_persistent_allowlist" {
  command = plan
  assert {
    condition = (
      toset(jsondecode(aws_iam_role_policy.external_secrets.policy).Statement[0].Action) == toset(["secretsmanager:GetSecretValue", "secretsmanager:DescribeSecret"]) &&
      toset(jsondecode(aws_iam_role_policy.external_secrets.policy).Statement[0].Resource) == toset(data.terraform_remote_state.secrets.outputs.eso_secret_arns)
    )
    error_message = "ESO must not write secrets, list the account or read outside its exact allowlist."
  }
  assert {
    condition = (
      jsondecode(aws_iam_role_policy.external_secrets.policy).Statement[1].Action == ["kms:Decrypt"] &&
      jsondecode(aws_iam_role_policy.external_secrets.policy).Statement[1].Condition.StringEquals["kms:ViaService"] == "secretsmanager.eu-north-1.amazonaws.com" &&
      toset(jsondecode(aws_iam_role_policy.external_secrets.policy).Statement[1].Condition.StringEquals["kms:EncryptionContext:SecretARN"]) == toset(data.terraform_remote_state.secrets.outputs.eso_secret_arns)
    )
    error_message = "Decrypt must be restricted to the persistent secrets through Secrets Manager."
  }
  assert {
    condition = (
      jsondecode(aws_iam_role.external_secrets.assume_role_policy).Statement[0].Condition.StringEquals["aws:RequestTag/kubernetes-namespace"] == "external-secrets" &&
      jsondecode(aws_iam_role.external_secrets.assume_role_policy).Statement[0].Condition.StringEquals["aws:RequestTag/kubernetes-service-account"] == "external-secrets" &&
      aws_eks_pod_identity_association.external_secrets.namespace == "external-secrets"
    )
    error_message = "Only the ESO controller service account may assume its role."
  }
}

run "loki_and_tempo_only_reach_their_own_bucket" {
  command = plan
  assert {
    condition = alltrue([
      for name in ["loki", "tempo"] :
      toset(flatten([for s in jsondecode(aws_iam_role_policy.observability[name].policy).Statement : s.Resource])) == toset([
        "arn:aws:s3:::${aws_s3_bucket.observability[name].bucket}",
        "arn:aws:s3:::${aws_s3_bucket.observability[name].bucket}/*",
      ])
    ])
    error_message = "a role must only name the bucket of its own component"
  }
  assert {
    condition = alltrue([
      for name in ["loki", "tempo"] :
      jsondecode(aws_iam_role.observability[name].assume_role_policy).Statement[0].Condition.StringEquals["aws:RequestTag/kubernetes-namespace"] == "observability" &&
      jsondecode(aws_iam_role.observability[name].assume_role_policy).Statement[0].Condition.StringEquals["aws:RequestTag/kubernetes-service-account"] == name &&
      aws_eks_pod_identity_association.observability[name].service_account == name
    ])
    error_message = "only the service account of the component may assume its role"
  }
}

run "observability_buckets_are_private_and_leave_with_the_session" {
  command = plan
  assert {
    condition = alltrue([
      for name in ["loki", "tempo"] :
      aws_s3_bucket.observability[name].force_destroy &&
      aws_s3_bucket_public_access_block.observability[name].block_public_policy &&
      aws_s3_bucket_public_access_block.observability[name].restrict_public_buckets
    ])
    error_message = "the buckets must be private, and must not block `session.sh down`"
  }
}

run "alertmanager_only_publishes_the_alerts" {
  command = plan
  assert {
    condition = (
      jsondecode(aws_iam_role_policy.alertmanager.policy).Statement == [{
        Sid      = "PublishTheAlerts"
        Effect   = "Allow"
        Action   = ["sns:Publish"]
        Resource = ["arn:aws:sns:eu-north-1:111122223333:tiko-alerts"]
      }] &&
      aws_eks_pod_identity_association.alertmanager.service_account == "kps-alertmanager" &&
      jsondecode(aws_iam_role.alertmanager.assume_role_policy).Statement[0].Condition.StringEquals["aws:RequestTag/kubernetes-service-account"] == "kps-alertmanager"
    )
    error_message = "Alertmanager may publish to the alerts topic, and nothing else"
  }
}
