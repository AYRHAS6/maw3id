# The ECR repositories are permanent (bootstrap/ecr.tf): read their names in the account, never written in Git.
data "aws_ecr_repositories" "all" {}

locals {
  registry           = "${data.aws_caller_identity.current.account_id}.dkr.ecr.${var.region}.amazonaws.com"
  image_repositories = sort([for name in data.aws_ecr_repositories.all.names : name if startswith(name, "${var.project}/")])

  # infra/gitops/observability/argocd: what Terraform sets in the Applications it contains.
  # The names of the buckets and of the alerts topic contain the account id, which stays out of Git.
  observability_buckets = data.terraform_remote_state.platform.outputs.observability_buckets
  observability_helm_parameters = {
    loki = [
      for use in ["chunks", "ruler", "admin"] :
      { name = "loki.storage.bucketNames.${use}", value = local.observability_buckets["loki"] }
    ]
    tempo = [{ name = "tempo.storage.trace.s3.bucket", value = local.observability_buckets["tempo"] }]
    # receiver 1 of the values is "team"
    kube-prometheus-stack = [{
      name  = "alertmanager.config.receivers[1].sns_configs[0].topic_arn"
      value = data.terraform_remote_state.platform.outputs.alerts_topic_arn
    }]
  }
  # place of this repository in each Application: next to a chart, or alone
  observability_git_source = {
    kube-prometheus-stack = "/spec/sources/1"
    loki                  = "/spec/sources/1"
    tempo                 = "/spec/sources/1"
    alloy                 = "/spec/sources/1"
    observability-config  = "/spec/source"
    observability-secrets = "/spec/source"
  }
}

# The application of infra/gitops/apps/tiko, and the observability of the cluster. A separate release: the Application type only exists once Argo CD
# is installed.
resource "helm_release" "applications" {
  name       = "applications"
  repository = "https://argoproj.github.io/argo-helm"
  chart      = "argocd-apps"
  version    = "2.0.10"
  namespace  = helm_release.argocd.namespace

  values = [yamlencode({
    applications = {
      tiko = {
        project = "default"
        # compare with the result of a server-side apply: otherwise the defaults added by Kubernetes look like changes
        additionalAnnotations = { "argocd.argoproj.io/compare-options" = "ServerSideDiff=true" }
        # removing the application also removes what it deployed
        finalizers = ["resources-finalizer.argocd.argoproj.io"]

        source = {
          repoURL        = var.repository_url
          targetRevision = var.repository_revision
          path           = "infra/gitops/apps/tiko/overlays/prod"
          kustomize = {
            # The address of the registry contains the account id, which stays out of Git.
            # "*" keeps the tag written in the overlay by the CI.
            images = [
              for name in local.image_repositories : "${name}=${local.registry}/${name}:*"
            ]
          }
        }

        destination = {
          server    = "https://kubernetes.default.svc"
          namespace = var.project
        }

        syncPolicy = {
          automated = { prune = true, selfHeal = true }
          syncOptions = [
            "ServerSideApply=true",
            # ExternalSecret and TargetGroupBinding only exist once External Secrets and the edge root are installed
            "SkipDryRunOnMissingResource=true",
          ]
          retry = { limit = 5, backoff = { duration = "10s", factor = 2, maxDuration = "3m" } }
        }
      }

      # Prometheus, Grafana, Loki, Tempo and Alloy (CYBER-632): one Application each, created by this one
      observability = {
        project    = "default"
        finalizers = ["resources-finalizer.argocd.argoproj.io"]

        source = {
          repoURL        = var.repository_url
          targetRevision = var.repository_revision
          path           = "infra/gitops/observability/argocd"
          kustomize = {
            patches = [
              for name, git in local.observability_git_source : {
                target = { kind = "Application", name = name }
                patch = yamlencode(concat(
                  [
                    { op = "replace", path = "${git}/repoURL", value = var.repository_url },
                    { op = "replace", path = "${git}/targetRevision", value = var.repository_revision },
                  ],
                  [
                    for parameters in [lookup(local.observability_helm_parameters, name, [])] :
                    { op = "add", path = "/spec/sources/0/helm/parameters", value = parameters } if length(parameters) > 0
                  ],
                ))
              }
            ]
          }
        }

        destination = {
          server    = "https://kubernetes.default.svc"
          namespace = helm_release.argocd.namespace
        }

        syncPolicy = {
          automated = { prune = true, selfHeal = true }
          retry     = { limit = 5, backoff = { duration = "10s", factor = 2, maxDuration = "3m" } }
        }
      }
    }
  })]
}
