# review-api-v6 — Service overview

Owns submissions, scorecards, reviews, appeals and review opportunities. Submission metadata, file storage and asynchronous preview processing have distinct completion states.

CircleCI promotes an image digest to ECS. The production manifest identifies the service, task family and container-to-image mapping.

Reviewed against [`develop@09526c97`](https://github.com/topcoder-platform/review-api-v6/tree/09526c97f40d16a5dc377a5329aa8d985fbec5da) and [`master@abdf5957`](https://github.com/topcoder-platform/review-api-v6/tree/abdf59573f0bd29e5455ec2a22af8d1f28f6f8fb) on 10 December 2026. The release job identifies the artifact deployed for a particular run.

## Runbook

- [Architecture diagram](runbook-02-architecture.md)
- [Service flow](runbook-03-service-flow.md)
- [Data flow and classification](runbook-04-data-classification.md)
- [API and Swagger reference](runbook-05-api-reference.md)
- [Authentication and authorization](runbook-06-authentication-authorization.md)
- [Secrets and certificate management](runbook-07-secrets-certificates.md)
- [Logging and monitoring](runbook-08-logging-monitoring.md)
- [L1 troubleshooting guide](runbook-09-l1-troubleshooting.md)
- [Deployment and rollback](runbook-10-deployment-rollback.md)
- [Backup, recovery and disaster recovery](runbook-11-backup-recovery-dr.md)
- [Vulnerability and patch management](runbook-12-vulnerability-patch-management.md)
- [Known risks and security exceptions](runbook-13-risks-exceptions.md)

## References and evidence

- [README.md](../README.md) · [.nvmrc](../.nvmrc)
- [Production workflow](https://github.com/topcoder-platform/review-api-v6/blob/abdf59573f0bd29e5455ec2a22af8d1f28f6f8fb/.circleci/config.yml) · [Production target selection](https://github.com/topcoder-platform/review-api-v6/blob/abdf59573f0bd29e5455ec2a22af8d1f28f6f8fb/deploy/prod.json) · [Production deployment job](https://app.circleci.com/workflow/50e0e52a-bafe-43fb-be2a-49d5bf02155f/job/d48ba2c6-d902-45ef-8c75-8716046326c4) · [Merged production PR](https://github.com/topcoder-platform/review-api-v6/pull/418)
