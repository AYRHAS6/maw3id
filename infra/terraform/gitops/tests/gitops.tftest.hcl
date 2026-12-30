# No AWS access: the providers, the platform state and the ECR repositories are mocked. Run with `terraform test`.

mock_provider "aws" {
  mock_data "aws_caller_identity" { defaults = { account_id = "111122223333" } }
  # permanent repositories of bootstrap, plus one of another project that Argo CD must ignore
  mock_data "aws_ecr_repositories" { defaults = { names = ["tiko/queue-service", "other/app", "tiko/frontend"] } }
  mock_data "aws_eks_cluster" {
    defaults = { endpoint = "https://cluster.invalid", certificate_authority = [{ data = "dGVzdA==" }] }
  }
}

mock_provider "helm" {}

override_data {
  target = data.terraform_remote_state.platform
  values = {
    outputs = {
      cluster_name          = "tiko"
      observability_buckets = { loki = "tiko-loki-111122223333", tempo = "tiko-tempo-111122223333" }
      alerts_topic_arn      = "arn:aws:sns:eu-north-1:111122223333:tiko-alerts"
    }
  }
}

run "argocd_is_not_public" {
  command = plan
  assert {
    condition     = yamldecode(helm_release.argocd.values[0]).server.service.type == "ClusterIP" && !can(yamldecode(helm_release.argocd.values[0]).server.ingress)
    error_message = "Argo CD is only reached with kubectl port-forward (CYBER-631)"
  }
  assert {
    condition     = can(regex("^[0-9]+\\.[0-9]+\\.[0-9]+$", helm_release.argocd.version))
    error_message = "the chart version must be pinned"
  }
}

run "tiko_is_deployed_from_git" {
  command = plan
  assert {
    condition = toset(yamldecode(helm_release.applications.values[0]).applications.tiko.source.kustomize.images) == toset([
      "tiko/frontend=111122223333.dkr.ecr.eu-north-1.amazonaws.com/tiko/frontend:*",
      "tiko/queue-service=111122223333.dkr.ecr.eu-north-1.amazonaws.com/tiko/queue-service:*",
    ])
    error_message = "the images come from the tiko ECR repositories and keep the tag written in Git"
  }
  assert {
    condition     = fileexists("../../../${yamldecode(helm_release.applications.values[0]).applications.tiko.source.path}/kustomization.yaml")
    error_message = "the path read by Argo CD does not exist in this repository"
  }
}

run "observability_gets_its_buckets_and_follows_the_same_revision" {
  command = plan
  variables { repository_revision = "a-branch" }
  assert {
    condition     = fileexists("../../../${yamldecode(helm_release.applications.values[0]).applications.observability.source.path}/kustomization.yaml")
    error_message = "the path read by Argo CD does not exist in this repository"
  }
  # one patch per Application of the folder, otherwise one of them would stay on another repository or revision
  assert {
    condition = toset([for p in yamldecode(helm_release.applications.values[0]).applications.observability.source.kustomize.patches : "${p.target.name}.yaml"]) == toset(
      yamldecode(file("../../gitops/observability/argocd/kustomization.yaml")).resources
    )
    error_message = "every Application of infra/gitops/observability/argocd needs its patch"
  }
  assert {
    condition = alltrue([
      for p in yamldecode(helm_release.applications.values[0]).applications.observability.source.kustomize.patches :
      contains([for op in yamldecode(p.patch) : try(tostring(op.value), "")], "a-branch")
    ])
    error_message = "every Application reads the revision given to Argo CD"
  }
  # the topic is set by position: it must be the position of the receiver "team"
  assert {
    condition = strcontains(helm_release.applications.values[0], "receivers[${index(
      yamldecode(file("../../gitops/observability/values/kube-prometheus-stack.yaml")).alertmanager.config.receivers[*].name, "team"
    )}].sns_configs[0].topic_arn")
    error_message = "the topic must be given to the receiver \"team\" of the values"
  }
  assert {
    condition = {
      for p in yamldecode(helm_release.applications.values[0]).applications.observability.source.kustomize.patches :
      p.target.name => { for x in flatten([for op in yamldecode(p.patch) : op.value if op.path == "/spec/sources/0/helm/parameters"]) : x.name => x.value }
      if length(yamldecode(p.patch)) > 2
      } == {
      loki = {
        "loki.storage.bucketNames.chunks" = "tiko-loki-111122223333"
        "loki.storage.bucketNames.ruler"  = "tiko-loki-111122223333"
        "loki.storage.bucketNames.admin"  = "tiko-loki-111122223333"
      }
      tempo                 = { "tempo.storage.trace.s3.bucket" = "tiko-tempo-111122223333" }
      kube-prometheus-stack = { "alertmanager.config.receivers[1].sns_configs[0].topic_arn" = "arn:aws:sns:eu-north-1:111122223333:tiko-alerts" }
    }
    error_message = "Loki and Tempo each get their own bucket, Alertmanager the alerts topic"
  }
}
