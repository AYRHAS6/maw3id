mock_provider "aws" {
  mock_data "aws_caller_identity" { defaults = { account_id = "111122223333" } }
  mock_data "aws_eks_cluster" {
    defaults = {
      endpoint              = "https://127.0.0.1:6443"
      certificate_authority = [{ data = "bW9ja2Vk" }]
    }
  }
}
mock_provider "helm" {}

override_data {
  target = data.terraform_remote_state.platform
  values = { outputs = {
    cluster_name          = "tiko"
    observability_buckets = { loki = "tiko-loki-111122223333", tempo = "tiko-tempo-111122223333" }
    alerts_topic_arn      = "arn:aws:sns:eu-north-1:111122223333:tiko-alerts"
  } }
}

run "eso_bootstrap_uses_the_pod_identity_service_account" {
  command = plan
  assert {
    condition = (
      helm_release.external_secrets.version == "2.15.0" &&
      helm_release.external_secrets.namespace == "external-secrets" &&
      yamldecode(helm_release.external_secrets.values[0]).serviceAccount.name == "external-secrets" &&
      yamldecode(helm_release.external_secrets.values[0]).installCRDs &&
      !yamldecode(helm_release.external_secrets.values[0]).processPushSecret &&
      !yamldecode(helm_release.external_secrets.values[0]).processClusterPushSecret
    )
    error_message = "Install CRDs and the exact service account associated by EKS; no push controller."
  }
}
