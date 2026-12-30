output "cluster_name" {
  description = "Name of the EKS cluster (eks_cluster_name of the data root)"
  value       = module.eks.cluster_name
}

output "node_security_group_id" {
  description = "Security group of the nodes (eks_node_security_group_id of the data and wazuh roots)"
  value       = module.eks.node_security_group_id
}

output "observability_buckets" {
  description = "Buckets of Loki and Tempo, given to their charts by the gitops root"
  value       = { for name, bucket in aws_s3_bucket.observability : name => bucket.bucket }
}

output "alerts_topic_arn" {
  description = "Topic of the alerts, given to Alertmanager by the gitops root"
  value       = local.alerts_topic_arn
}

output "kubeconfig_command" {
  description = "Command that gives kubectl access to the cluster"
  value       = "aws eks update-kubeconfig --name ${module.eks.cluster_name} --region ${var.region}"
}
