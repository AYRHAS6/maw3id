# Logs (Loki) and traces (Tempo) of the cluster: one bucket and one role each (CYBER-632).
# They belong to the session: `session.sh down` deletes them with their content.
# At the end: the role of Alertmanager, which sends the alerts by e-mail.

locals {
  # Name = Kubernetes service account of the chart in the namespace `observability`
  observability_stores = toset(["loki", "tempo"])

  # permanent topic of infra/terraform/bootstrap/alerts.tf. Without it the session still starts, but sends no e-mail.
  alerts_topic_arn = "arn:${data.aws_partition.current.partition}:sns:${var.region}:${data.aws_caller_identity.current.account_id}:${var.project}-alerts"
}

resource "aws_s3_bucket" "observability" {
  #checkov:skip=CKV_AWS_144:cross-Region replication is not available in the new AWS experience (one Region per project)
  #checkov:skip=CKV_AWS_18:temporary logs and traces of a session, deleted with the cluster
  #checkov:skip=CKV_AWS_21:Loki and Tempo never overwrite an object: old versions would only be billed
  #checkov:skip=CKV2_AWS_62:nothing consumes the bucket events
  #checkov:skip=CKV_AWS_145:AES256 costs nothing, a KMS key would be billed for data deleted after each session
  for_each = local.observability_stores

  # the names of buckets are global: the account id makes them unique
  bucket        = "${var.project}-${each.key}-${data.aws_caller_identity.current.account_id}"
  force_destroy = true
}

resource "aws_s3_bucket_ownership_controls" "observability" {
  for_each = aws_s3_bucket.observability
  bucket   = each.value.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_public_access_block" "observability" {
  for_each = aws_s3_bucket.observability
  bucket   = each.value.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "observability" {
  for_each = aws_s3_bucket.observability
  bucket   = each.value.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

# Loki (31 days) and Tempo (14 days) delete their own data: this only covers what they would leave behind
resource "aws_s3_bucket_lifecycle_configuration" "observability" {
  for_each = aws_s3_bucket.observability
  bucket   = each.value.id

  rule {
    id     = "expire-leftovers"
    status = "Enabled"

    filter {}

    expiration {
      days = 35
    }

    abort_incomplete_multipart_upload {
      days_after_initiation = 1
    }
  }
}

# ---------------------------------------------------------------- roles of Loki and Tempo (EKS Pod Identity)

resource "aws_iam_role" "observability" {
  for_each = local.observability_stores

  name        = "${var.project}-${each.key}"
  description = "${each.key}: reads and writes its own bucket, no static AWS keys"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "pods.eks.amazonaws.com" }
      Action    = ["sts:AssumeRole", "sts:TagSession"]
      Condition = {
        StringEquals = {
          "aws:SourceAccount"                         = data.aws_caller_identity.current.account_id
          "aws:RequestTag/eks-cluster-name"           = var.project
          "aws:RequestTag/kubernetes-namespace"       = "observability"
          "aws:RequestTag/kubernetes-service-account" = each.key
        }
      }
    }]
  })
}

resource "aws_iam_role_policy" "observability" {
  for_each = local.observability_stores

  name = "own-bucket-only"
  role = aws_iam_role.observability[each.key].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "ListItsBucket"
        Effect   = "Allow"
        Action   = ["s3:ListBucket"]
        Resource = ["arn:${data.aws_partition.current.partition}:s3:::${var.project}-${each.key}-${data.aws_caller_identity.current.account_id}"]
      },
      {
        Sid      = "ReadAndWriteItsObjects"
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
        Resource = ["arn:${data.aws_partition.current.partition}:s3:::${var.project}-${each.key}-${data.aws_caller_identity.current.account_id}/*"]
      },
    ]
  })
}

resource "aws_eks_pod_identity_association" "observability" {
  for_each = local.observability_stores

  cluster_name    = module.eks.cluster_name
  namespace       = "observability"
  service_account = each.key
  role_arn        = aws_iam_role.observability[each.key].arn
  depends_on      = [aws_iam_role_policy.observability]
}

# ---------------------------------------------------------------- role of Alertmanager

resource "aws_iam_role" "alertmanager" {
  name        = "${var.project}-alertmanager"
  description = "Alertmanager: publishes to the alerts topic, no static AWS keys"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "pods.eks.amazonaws.com" }
      Action    = ["sts:AssumeRole", "sts:TagSession"]
      Condition = {
        StringEquals = {
          "aws:SourceAccount"                         = data.aws_caller_identity.current.account_id
          "aws:RequestTag/eks-cluster-name"           = var.project
          "aws:RequestTag/kubernetes-namespace"       = "observability"
          "aws:RequestTag/kubernetes-service-account" = "kps-alertmanager"
        }
      }
    }]
  })
}

resource "aws_iam_role_policy" "alertmanager" {
  name = "publish-alerts-only"
  role = aws_iam_role.alertmanager.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid      = "PublishTheAlerts"
      Effect   = "Allow"
      Action   = ["sns:Publish"]
      Resource = [local.alerts_topic_arn]
    }]
  })
}

resource "aws_eks_pod_identity_association" "alertmanager" {
  cluster_name    = module.eks.cluster_name
  namespace       = "observability"
  service_account = "kps-alertmanager"
  role_arn        = aws_iam_role.alertmanager.arn
  depends_on      = [aws_iam_role_policy.alertmanager]
}
