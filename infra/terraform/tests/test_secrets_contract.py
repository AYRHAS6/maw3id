"""CLOUD-US4: real Kustomize rendering and session teardown with AWS/Terraform/Kubernetes stubs.

No AWS calls or cluster changes. Requires Python, PyYAML, Git Bash (Windows), and kubectl.
"""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

import yaml

ROOT = Path(__file__).resolve().parents[3]
TERRAFORM = ROOT / "infra/terraform"
BASH = shutil.which("bash") if os.name != "nt" else r"C:\Program Files\Git\bin\bash.exe"


class ManifestContract(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        result = subprocess.run(
            ["kubectl", "kustomize", str(ROOT / "infra/gitops/apps/tiko/overlays/prod")],
            capture_output=True, check=True, text=True, encoding="utf-8",
        )
        cls.docs = list(yaml.safe_load_all(result.stdout))

    def test_every_consumed_secret_key_is_mapped_from_aws(self):
        external = next(x for x in self.docs if x.get("kind") == "ExternalSecret")
        provided = {x["secretKey"] for x in external["spec"]["data"]}
        required = set()

        def walk(value):
            if isinstance(value, dict):
                ref = value.get("secretKeyRef", {})
                if ref.get("name") == "tiko-secrets":
                    required.add(ref["key"])
                for child in value.values():
                    walk(child)
            elif isinstance(value, list):
                for child in value:
                    walk(child)

        walk(self.docs)
        self.assertTrue(required)
        self.assertEqual(required, provided)
        self.assertFalse(any(x.get("kind") in ("Secret", "SealedSecret") for x in self.docs))
        self.assertEqual(external["spec"]["target"]["deletionPolicy"], "Retain")
        self.assertEqual({x["remoteRef"]["key"] for x in external["spec"]["data"]}, {
            "tiko/db/platform", "tiko/db/queue", "tiko/db/appointments", "tiko/db/keycloak",
            "tiko/production/application", "tiko/production/ses",
        })

    def test_every_service_account_used_by_a_pod_is_created(self):
        created = {x["metadata"]["name"] for x in self.docs if x.get("kind") == "ServiceAccount"}
        used = {
            x["spec"]["template"]["spec"]["serviceAccountName"]
            for x in self.docs
            if x.get("kind") in ("Deployment", "StatefulSet", "Job")
            and "serviceAccountName" in x["spec"]["template"]["spec"]
        }
        self.assertIn("sa-frontend", used)
        self.assertLessEqual(used, created | {"default"})

    def test_ci_builds_the_frontend_with_the_production_addresses(self):
        config = next(x for x in self.docs if x.get("kind") == "ConfigMap" and x["metadata"]["name"] == "tiko-config")
        workflow = yaml.safe_load((ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8"))
        builds = [s["with"] for s in workflow["jobs"]["frontend"]["steps"] if s.get("with", {}).get("file") == "frontend/Dockerfile"]
        self.assertEqual(len(builds), 2)
        for build in builds:
            self.assertIn("VITE_KEYCLOAK_URL=", build["build-args"])
            self.assertIn(f"'{config['data']['TIKO_AUTH_ORIGIN']}'", build["build-args"])
            self.assertIn("VITE_PORTAL_HOST=", build["build-args"])
            self.assertIn(f"'{config['data']['TIKO_PORTAL_HOST']}'", build["build-args"])
            self.assertIn("VITE_APP_HOST=", build["build-args"])
            self.assertIn(f"'{config['data']['TIKO_APP_HOST']}'", build["build-args"])

    def test_every_provider_address_can_sign_in(self):
        config = next(x for x in self.docs if x.get("kind") == "ConfigMap" and x["metadata"]["name"] == "tiko-config")["data"]
        origins = config["TIKO_FRONTEND_ORIGINS"].split(",")
        self.assertIn(config["TIKO_PORTAL_ORIGIN"], origins)
        self.assertIn(config["TIKO_APP_ORIGIN"], origins)
        self.assertEqual(config["TIKO_APP_ORIGIN"], "https://" + config["TIKO_APP_HOST"])
        self.assertTrue(config["TIKO_APP_HOST"].endswith("." + config["TIKO_TENANT_DOMAIN"]))

    def test_same_signing_key_reaches_all_nine_backends_and_never_frontend(self):
        backends = []
        for obj in self.docs:
            if obj.get("kind") != "Deployment":
                continue
            for container in obj["spec"]["template"]["spec"]["containers"]:
                env = {x["name"]: x for x in container.get("env", [])}
                name = obj["metadata"]["name"]
                if name == "api-gateway" or name.endswith("-service"):
                    self.assertEqual(env["TIKO_CONTEXT_KEY"]["valueFrom"]["secretKeyRef"], {
                        "name": "tiko-secrets", "key": "TIKO_CONTEXT_KEY",
                    })
                    backends.append(name)
                elif name == "frontend":
                    self.assertNotIn("TIKO_CONTEXT_KEY", env)
        self.assertEqual(len(backends), 9)

    def test_store_uses_controller_identity_and_only_serves_tiko(self):
        store = yaml.safe_load((ROOT / "infra/gitops/platform/external-secrets/cluster-secret-store.yaml").read_text())
        self.assertEqual(store["metadata"]["name"], "aws-secrets-manager")
        self.assertEqual(store["spec"]["conditions"], [{"namespaces": ["tiko"]}])
        self.assertNotIn("auth", store["spec"]["provider"]["aws"])

    def test_gitops_authentication_does_not_persist_an_eks_token(self):
        providers=(TERRAFORM/'gitops/providers.tf').read_text()
        self.assertNotIn('data "aws_eks_cluster_auth"',providers)
        self.assertNotIn('token =',providers)
        # only the helm provider remains (helm 3: kubernetes = { exec = { ... } }), no kubernetes provider
        self.assertNotIn('provider "kubernetes"',providers)
        self.assertEqual(providers.count('command     = "aws"'),1)

    def test_application_configmap_key_references_survive_production_merge(self):
        config=next(d for d in self.docs if d.get('kind')=='ConfigMap' and d['metadata']['name']=='tiko-config')
        required=set()
        def visit(value):
            if isinstance(value,dict):
                ref=value.get('configMapKeyRef',{})
                if ref.get('name')=='tiko-config' and not ref.get('optional',False):required.add(ref['key'])
                for child in value.values():visit(child)
            elif isinstance(value,list):
                for child in value:visit(child)
        visit(self.docs)
        self.assertTrue(required)
        self.assertFalse(required-set(config['data']))


class SessionLifecycle(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name)
        shutil.copyfile(TERRAFORM / "session.sh", self.path / "session.sh")
        shutil.copyfile(TERRAFORM / "check-persistent-ownership.py", self.path / "check-persistent-ownership.py")
        for name in ("network", "platform", "data", "edge", "gitops", "secrets", "bin"):
            (self.path / name).mkdir()
        shutil.copyfile(TERRAFORM / "data/main.tf", self.path / "data/main.tf")
        for name in ("main.tf", "versions.tf"):
            shutil.copyfile(TERRAFORM / "secrets" / name, self.path / "secrets" / name)
        (self.path / "backend.hcl").write_text('bucket = "tiko-tfstate-111122223333"\n')
        (self.path / "platform/terraform.tfvars").write_text('api_allowed_cidrs = ["198.51.100.7/32"]\n')
        self.env = dict(os.environ, AWS_PROFILE="test-only", SKIP_KUBERNETES="1", TEST_BIN=str(self.path / "bin"), TEST_CALLS=str(self.path / "calls"),
                        TEST_COPIES=str(self.path / "copies"))
        self.stub("aws", '''
if [ "$1 $2" = "sts get-caller-identity" ]; then echo 111122223333
elif [ "$1 $2" = "secretsmanager list-secret-version-ids" ]; then echo "${OPERATOR_VERSIONS:-1}"
elif [[ "$*" == *"SecretList[?Tags"* ]]; then echo tiko/production/application
elif [ "$1 $2" = "rds describe-db-instances" ]; then
  # `up` and `down` ask for the state of one database, `check` for the names of all of them
  if [[ "$*" == *DBInstanceStatus* ]]; then echo "${DATABASE:-}"; fi
elif [ "$1 $2" = "rds describe-db-snapshots" ]; then
  if [[ "$*" == *"[?starts_with"* ]] && [ -f "$TEST_COPIES" ]; then paste -s "$TEST_COPIES"; fi
elif [ "$1" = rds ]; then
  printf 'aws %s\\n' "$*" >> "$TEST_CALLS"
  if [ -n "${FAIL_RDS:-}" ] && [[ "$*" == *"$FAIL_RDS"* ]]; then echo 'simulated RDS error' >&2; exit 1; fi
  if [ "$2" = create-db-snapshot ]; then echo "${@: -1}" >> "$TEST_COPIES"; fi
fi
''')
        self.stub("terraform", '''
root=${1#-chdir=}; action=$2
copy=''
for argument in "$@"; do case $argument in snapshot_identifier=*) copy=" -var $argument" ;; esac; done
printf '%s %s%s\\n' "$root" "$action" "$copy" >> "$TEST_CALLS"
if [ "$action" = state ]; then
  if [ "${STATE_ERROR:-0}" = 1 ]; then echo 'Access denied' >&2; exit 1; fi
  if [ "${FRESH_STATE:-0}" = 1 ]; then echo 'No state file was found!' >&2; exit 1; fi
  if [ -n "${LEGACY_RESOURCE:-}" ] && [ "$root" = data ]; then echo "$LEGACY_RESOURCE"; else echo 'test.resource'; fi
elif [ "$action" = output ]; then
  if [ "$root" = secrets ] && [ "${MISSING_PERSISTENT:-0}" = 1 ]; then exit 1; fi
  echo tiko
fi
''')
        # same address as terraform.tfvars, so check_address never calls the real service
        self.stub("curl", 'echo 198.51.100.7\n')
        self.stub("kubectl", '''
printf "kubectl %s\\n" "$*" >> "$TEST_CALLS"
if [ -n "${FAIL_KUBECTL:-}" ] && [[ "$*" == *"$FAIL_KUBECTL"* ]]; then exit 1; fi
if [[ "$*" == "get crd sealedsecrets.bitnami.com"* ]]; then
  [ -z "${SEALED_TARGET:-}" ] || echo sealedsecrets.bitnami.com
elif [[ "$*" == "-n tiko get sealedsecrets.bitnami.com"* ]]; then
  printf 'legacy-sealed\\t%s\\n' "$SEALED_TARGET"
elif [[ "$*" == "-n tiko get secret tiko-secrets"* ]] && [ -n "${SECRET_OWNER:-}" ]; then
  if [[ "$*" == *'jsonpath={.metadata.name}'* ]]; then echo tiko-secrets
  else echo "$SECRET_OWNER"; fi
fi
''')

    def stub(self, name, body):
        path = self.path / "bin" / name
        path.write_text("#!/usr/bin/env bash\nset -euo pipefail\n" + body, encoding="utf-8", newline="\n")
        path.chmod(0o755)

    def run_session(self, action):
        launch = 'if command -v cygpath >/dev/null; then TEST_BIN=$(cygpath -u "$TEST_BIN"); fi; export PATH="$TEST_BIN:$PATH"; exec bash ./session.sh "$@"'
        result = subprocess.run([BASH, "-c", launch, "test", action, "--yes"], cwd=self.path, env=self.env, text=True, capture_output=True, timeout=20)
        calls = (self.path / "calls").read_text() if (self.path / "calls").exists() else ""
        return result, calls

    def test_down_destroys_only_temporary_roots_and_reports_retained_secrets(self):
        result, calls = self.run_session("down")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual([x for x in calls.splitlines() if x.endswith(" destroy")], ["gitops destroy", "edge destroy", "data destroy", "platform destroy", "network destroy"])
        self.assertNotIn("secrets destroy", calls)
        self.assertIn("KEPT    persistent secrets", result.stdout)

    OLD_COPIES = "tiko-session-20260102-000000\ntiko-session-20260101-000000\n"

    def test_down_copies_the_database_before_destroying_it_and_keeps_only_the_last_copy(self):
        self.env["DATABASE"] = "available"
        (self.path / "copies").write_text(self.OLD_COPIES, newline="\n")
        result, calls = self.run_session("down")
        self.assertEqual(result.returncode, 0, result.stderr)
        name = (self.path / "copies").read_text().splitlines()[-1]
        self.assertRegex(name, r"^tiko-session-\d{8}-\d{6}$")
        self.assertNotIn(name, self.OLD_COPIES)
        stages = [
            "aws rds wait db-instance-available --db-instance-identifier tiko",
            f"aws rds create-db-snapshot --db-instance-identifier tiko --db-snapshot-identifier {name}",
            f"aws rds wait db-snapshot-available --db-snapshot-identifier {name}",
            "aws rds delete-db-snapshot --db-snapshot-identifier tiko-session-20260101-000000",
            "aws rds delete-db-snapshot --db-snapshot-identifier tiko-session-20260102-000000",
            "gitops destroy", "data destroy",
        ]
        positions = [calls.index(stage) for stage in stages]
        self.assertEqual(positions, sorted(positions))
        self.assertNotIn(f"delete-db-snapshot --db-snapshot-identifier {name}", calls)
        self.assertRegex(result.stdout, rf"KEPT    copy of the database .*{name}")

    def test_failed_copy_keeps_the_database_and_the_older_copies(self):
        self.env["DATABASE"] = "available"
        for failure in ("wait db-instance-available", "create-db-snapshot", "wait db-snapshot-available"):
            with self.subTest(failure=failure):
                self.env["FAIL_RDS"] = failure
                (self.path / "copies").write_text(self.OLD_COPIES, newline="\n")
                (self.path / "calls").unlink(missing_ok=True)
                result, calls = self.run_session("down")
                self.assertNotEqual(result.returncode, 0)
                self.assertNotIn(" destroy", calls)
                self.assertNotIn("delete-db-snapshot", calls)

    def test_older_copy_that_cannot_be_deleted_does_not_stop_the_teardown(self):
        self.env.update(DATABASE="available", FAIL_RDS="delete-db-snapshot")
        (self.path / "copies").write_text(self.OLD_COPIES, newline="\n")
        result, calls = self.run_session("down")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("data destroy", calls)
        self.assertIn("older copy tiko-session-20260101-000000 could not be deleted", result.stderr)

    def test_teardown_run_again_without_a_database_keeps_the_copy(self):
        for state in ("", "None", "deleting"):
            with self.subTest(state=state):
                self.env["DATABASE"] = state
                (self.path / "copies").write_text(self.OLD_COPIES, newline="\n")
                (self.path / "calls").unlink(missing_ok=True)
                result, calls = self.run_session("down")
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertNotIn("aws rds", calls)

    def test_database_is_destroyed_without_a_copy_only_on_request(self):
        self.env.update(DATABASE="incompatible-restore", SKIP_DATABASE_COPY="1")
        result, calls = self.run_session("down")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn("aws rds", calls)
        self.assertIn("SKIPPED", result.stdout)
        self.assertIn("data destroy", calls)

    def test_up_restores_the_last_copy(self):
        (self.path / "copies").write_text(self.OLD_COPIES, newline="\n")
        result, calls = self.run_session("up")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual([x for x in calls.splitlines() if "snapshot_identifier" in x],
                         ["data apply -var snapshot_identifier=tiko-session-20260102-000000"])

    def test_up_without_a_copy_starts_an_empty_database(self):
        result, calls = self.run_session("up")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn("snapshot_identifier", calls)
        self.assertIn("a new one will be empty", result.stdout)

    def test_migration_gate_stops_old_state_before_teardown(self):
        for resource in ('aws_kms_key.data', 'aws_kms_alias.data', 'aws_secretsmanager_secret.database["queue"]',
                         'module.legacy.aws_secretsmanager_secret.application', 'aws_secretsmanager_secret_version.legacy'):
            with self.subTest(resource=resource):
                self.env["LEGACY_RESOURCE"] = resource
                result, calls = self.run_session("down")
                self.assertNotEqual(result.returncode, 0)
                self.assertNotIn(" destroy", calls)
                self.assertNotIn("kubectl", calls)

    def test_unreadable_state_fails_closed(self):
        self.env["STATE_ERROR"] = "1"
        result, calls = self.run_session("down")
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn(" destroy", calls)

    def test_missing_persistent_state_blocks_up_before_apply(self):
        self.env["MISSING_PERSISTENT"] = "1"
        result, calls = self.run_session("up")
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn(" apply", calls)

    def test_fresh_data_state_is_allowed_but_secrets_are_never_auto_applied(self):
        self.env["FRESH_STATE"] = "1"
        result, calls = self.run_session("up")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn("secrets apply", calls)
        self.assertIn("kubectl apply --server-side -k ../gitops/platform/external-secrets", calls)

    def test_up_installs_and_waits_for_every_secret_dependency_in_order(self):
        result,calls=self.run_session('up')
        self.assertEqual(result.returncode,0,result.stderr)
        # Argo CD (gitops) comes last: what it deploys needs the databases and the target groups of edge
        stages=['data apply','kubectl apply -k ../gitops/platform/db-setup',
                'kubectl -n db-setup wait --for=condition=complete',
                'gitops apply','kubectl wait --for=condition=Established',
                'kubectl apply --server-side -k ../gitops/platform/external-secrets',
                'kubectl wait --for=condition=Ready clustersecretstore/aws-secrets-manager',
                'kubectl apply -f ../gitops/apps/tiko/base/namespace.yaml',
                'kubectl -n tiko apply --server-side -f ../gitops/apps/tiko/overlays/prod/external-secret.yaml',
                'kubectl -n tiko wait --for=condition=Ready externalsecret/tiko-secrets']
        positions=[calls.index(stage) for stage in stages]
        self.assertEqual(positions,sorted(positions))

    def test_uninitialized_operator_secrets_stop_before_infrastructure_apply(self):
        self.env['OPERATOR_VERSIONS']='0'
        result,calls=self.run_session('up')
        self.assertNotEqual(result.returncode,0)
        self.assertNotIn(' apply',calls)

    def test_sealed_or_unmanaged_secret_is_not_overwritten(self):
        for variable,value in [('SEALED_TARGET','tiko-secrets'),('SECRET_OWNER','SealedSecret/legacy'),
                               ('SECRET_OWNER','unmanaged')]:
            with self.subTest(owner=value):
                self.env.pop('SEALED_TARGET',None);self.env.pop('SECRET_OWNER',None)
                self.env[variable]=value
                result,calls=self.run_session('up')
                self.assertNotEqual(result.returncode,0)
                self.assertNotIn('gitops apply',calls)
                self.assertNotIn('apply --server-side -f',calls)

    def test_existing_eso_secret_can_be_reconciled(self):
        self.env['SECRET_OWNER']='ExternalSecret/tiko-secrets'
        result,calls=self.run_session('up')
        self.assertEqual(result.returncode,0,result.stderr)
        self.assertIn('wait --for=condition=Ready externalsecret/tiko-secrets',calls)

    def test_failed_dependency_readiness_stops_subsequent_stages(self):
        for failure,next_stage in [('condition=Established','apply -f ../gitops/apps/tiko/base/namespace.yaml'),
                                   ('clustersecretstore/aws-secrets-manager','apply -f ../gitops/apps/tiko/base/namespace.yaml'),
                                   ('condition=complete job/db-setup','gitops apply')]:
            with self.subTest(failure=failure):
                self.env['FAIL_KUBECTL']=failure
                (self.path/'calls').unlink(missing_ok=True)  # each case starts from an empty call log
                result,calls=self.run_session('up')
                self.assertNotEqual(result.returncode,0)
                self.assertNotIn(next_stage,calls)


if __name__ == "__main__":
    unittest.main()
