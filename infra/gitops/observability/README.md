<!-- Story CYBER-632 - owner: Hiba -->
# observability

Cluster observability for Tiko on EKS, deployed by Argo CD (automated sync, prune, selfHeal).

Jira: CYBER-632 (this folder: metrics, logs, traces, alerts, dashboards), CYBER-633 (Falco, Falcosidekick, Wazuh agents: not started)

Status: connected to AWS, not deployed yet: `session.sh up` installs it. The 9 services and RabbitMQ expose their
metrics (checked on EKS on 2026-12-30). Traces are on in the prod overlay
(`OTEL_SDK_DISABLED: "false"`). They come from the OpenTelemetry agent of the images: `Dockerfile` (ci) and
`backend/*/Dockerfile` (docker compose).

## What runs here (namespace `observability`)

| Component | Chart | Role |
|---|---|---|
| Prometheus, Alertmanager, Grafana, node-exporter, kube-state-metrics, Prometheus Operator | `prometheus-community/kube-prometheus-stack` 94.7.1 | metrics, alerts, dashboards |
| Loki (monolithic) | `grafana-community/loki` 22.0.0 | logs, stored in S3 |
| Tempo (single binary) | `grafana-community/tempo` 3.2.1 | traces, stored in S3 |
| Grafana Alloy (DaemonSet) | `grafana/alloy` 1.16.1 | collects pod logs, receives OTLP from the services |

```text
pods (stdout) ─► /var/log/pods ─► Alloy ─► Loki ─► S3
services ─ OTLP :4317/:4318 ─► Alloy ─► Tempo ─► S3          (traces)
                                    └─► Prometheus OTLP      (metrics, optional)
Prometheus ─ scrape /actuator/prometheus (port "management") ─► 9 services, RabbitMQ
Tempo metrics-generator ─ remote write ─► Prometheus          (service graph)
Grafana ─► Prometheus, Loki, Tempo        Alertmanager ─► SNS ─► e-mail (warning, critical)
```

## Layout

| Path | Content |
|---|---|
| `argocd/` | One Argo CD Application per component, created by the Application `observability` (`infra/terraform/gitops/applications.tf`) |
| `values/` | Helm values, one file per chart |
| `manifests/secrets/` | Grafana admin password, generated in the cluster (wave -1) |
| `manifests/config/` | 10 ServiceMonitors (9 services + RabbitMQ), the `PrometheusRule` with 5 alerts, 10 dashboards (wave 1) |

Sync order (sync waves, effective under an app-of-apps):
`observability-secrets` (-1) → `kube-prometheus-stack` (0, installs the CRDs) → `loki`, `tempo`, `observability-config` (1) → `alloy` (2).
Each Application creates the namespace with Pod Security `enforce: privileged` (node-exporter and Alloy need host access) and `warn/audit: baseline`.

## Access (no Ingress)

Grafana and Alertmanager are not exposed. Use port-forward:

```sh
kubectl -n observability port-forward svc/grafana 3000:80              # http://localhost:3000
kubectl -n observability port-forward svc/kps-alertmanager 9093:9093   # http://localhost:9093
kubectl -n observability port-forward svc/kps-prometheus 9090:9090     # http://localhost:9090
```

Grafana login: user `admin`. External Secrets generates a new password for each session, in the `grafana-admin` Secret:

```sh
kubectl -n observability get secret grafana-admin -o jsonpath='{.data.admin-password}' | base64 -d
```

## Alerts (`manifests/config/prometheusrule-tiko.yaml`)

| Alert | Fires when |
|---|---|
| `TikoPodCrashLooping` | a container in `tiko` is in CrashLoopBackOff for 5 min |
| `TikoHigh5xxRate` | more than 5 % of a service's requests are 5xx for 5 min |
| `TikoHighLatencyP95` | a service's p95 latency is above 1 s for 10 min |
| `TikoDiskAlmostFull` | a PVC or a node root filesystem has less than 15 % free for 15 min |
| `TikoRabbitMQProblem` | RabbitMQ is down, in memory/disk alarm, or messages wait in `tiko.notification.email.failed` |

Plus the default kube-prometheus-stack rules (nodes, kubelet, workloads).

## Dashboards (Grafana folder "Tiko")

`Tiko / Cluster overview`, and one `Tiko / <service>` per Spring Boot service: requests/s, 5xx, latency
p50/p95/p99, slowest endpoints, JVM heap, GC, CPU, Hikari pool, restarts, logs.
The default kube-prometheus-stack dashboards are also loaded.

## Contract with the apps (`infra/gitops/apps`, services in `backend/`)

Done.

| Who | What |
|---|---|
| Each Service in namespace `tiko` | label `app.kubernetes.io/name: <service>` and a port **named `management`** |
| Each pod | same label `app.kubernetes.io/name` (Alloy uses it as the `app` log label) |
| Each Spring Boot service | `micrometer-registry-prometheus`; `management.server.port=<management port>`; `management.endpoints.web.exposure.include=health,prometheus`; `management.metrics.distribution.percentiles-histogram.http.server.requests=true` (p95 alert) |
| Tracing | OTLP export to `http://alloy.observability.svc:4318` (HTTP) or `:4317` (gRPC); JSON logs with `trace_id` / `span_id` fields |
| RabbitMQ | Service `rabbitmq` in `tiko`, label `app.kubernetes.io/name: rabbitmq`, port named `prometheus` (15692) |

Services covered: api-gateway, appointment-service, estimation-service, notification-service, onboarding-service,
organization-service, queue-service, ticket-service, user-service.

## AWS side

| What | Where |
|---|---|
| Buckets `tiko-loki-<account id>` and `tiko-tempo-<account id>`, deleted with the session | `infra/terraform/platform/observability.tf` |
| One role per bucket, given to the service accounts `loki` and `tempo` by EKS Pod Identity | same |
| Topic `tiko-alerts` and its e-mail subscriptions (the addresses of the budget alerts), permanent | `infra/terraform/bootstrap/alerts.tf` |
| Role of Alertmanager: publish to this topic, nothing else | `infra/terraform/platform/observability.tf` |
| Names of the buckets and of the topic given to the charts (the account id stays out of Git) | `infra/terraform/gitops/applications.tf` |
| Volumes: StorageClass `ebs-csi-default-sc` (gp3), created by the EBS CSI add-on | `infra/terraform/platform/eks.tf` |

No e-mail before the bootstrap root is applied and each address has opened the confirmation link sent by AWS.

Still to decide: a dedicated AppProject instead of `default`.

## Validate locally

```sh
helm template kube-prometheus-stack prometheus-community/kube-prometheus-stack --version 94.7.1 -n observability -f values/kube-prometheus-stack.yaml
kubectl kustomize manifests/config
```
