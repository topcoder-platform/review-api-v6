# review-api-v6 — L1 troubleshooting guide

## Initial triage

1. Record the UTC onset, affected operation, observed status and scope of impact. Identify the last successful request or event without collecting its payload.
2. Compare desired and running ECS task counts, deployment events and the latest task probe for `/v6/reviews/healthcheck`. Determine whether the first failure coincided with a new task revision.
3. Correlate submission ID, challenge phase, review state and preview or scoring job status. Keep submission contents and signed object URLs out of diagnostics.

## Submission accepted but preview or score missing

A valid submission record can precede a preview or score. Check the submission state, phase and asynchronous job outcome before retrying artifact processing.

If the affected state remains ambiguous, escalate to the service on-call with the revision, time window, correlation reference and dependency observations. Route suspected disclosure or incorrect authorization to Security through the restricted incident channel. Leave write retries, replay and rollback with the incident owner.

## Read-only ECS triage

With the production account and region selected, obtain the cluster and service from the linked target. This query returns rollout counts without fetching task environment values.

```bash
aws ecs describe-services --cluster "$ECS_CLUSTER" --services "$ECS_SERVICE" \
  --query 'services[].{desired:desiredCount,running:runningCount,pending:pendingCount,deployments:deployments[].[status,rolloutState,runningCount,desiredCount]}'
```

A healthy primary deployment with continuing business failures directs the investigation to the request or consumer path. Repeated task starts or a failed rollout directs it to the service events, stopped reason and application log stream.

## References and evidence

- [Production task probe](https://github.com/topcoder-platform/review-api-v6/blob/abdf59573f0bd29e5455ec2a22af8d1f28f6f8fb/deploy/prod-healthcheck.json)
- [src/api/submission/submission.service.ts](../src/api/submission/submission.service.ts) · [docs/SUBMISSION_PREVIEWS.md](../docs/SUBMISSION_PREVIEWS.md) · [docs/UPPY_UPLOADS.md](../docs/UPPY_UPLOADS.md)
- [Logging and monitoring](runbook-08-logging-monitoring.md)
- [Deployment and rollback](runbook-10-deployment-rollback.md)
- [Production target selection](https://github.com/topcoder-platform/review-api-v6/blob/abdf59573f0bd29e5455ec2a22af8d1f28f6f8fb/deploy/prod.json)
