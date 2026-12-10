# review-api-v6 — Backup, recovery and disaster recovery

## Recovery unit

Restore review and scorecard relations together with the referenced artifact versions. Verify an authorized retrieval and a restricted retrieval, then reconcile jobs before re-enabling processing.

## Recovery-point selection and exercise

1. Identify the state owners and the latest mutually consistent recovery point. For relational sources, obtain the backup or point-in-time recovery window from the database owner. For object or event sources, confirm the relevant version or retention window before selecting a replay boundary.
2. Recover into an isolated target under the incident owner. Suppress production side effects and preserve the original resources during validation.
3. Record the newest reconciled transaction or event, elapsed recovery time and validation result. The incident owner authorizes cutover after data owners reconcile outstanding changes.

## Read-only recovery evidence

For each RDS-backed dependency, have the database owner select the writer in the authorized account and region. Confirm that the requested recovery point is within the actual window. For shared databases, restore separately and agree a service-scoped reconciliation plan with the other schema owners.

```bash
aws rds describe-db-instances --db-instance-identifier "$DB_INSTANCE" \
  --query 'DBInstances[].{retentionDays:BackupRetentionPeriod,latest:LatestRestorableTime,encrypted:StorageEncrypted}'
aws rds describe-db-snapshots --db-instance-identifier "$DB_INSTANCE" \
  --snapshot-type automated --query 'DBSnapshots[].[SnapshotCreateTime,Status]'
```

For a regional outage, the incident commander and data owners must verify recoverable copies, keys, identity settings and dependencies in the proposed recovery region before directing traffic there. Regional failover capability and achieved recovery times require a recorded exercise.

## Audit evidence outstanding

An approved recovery time objective (RTO), recovery point objective (RPO), retention settings and a dated restore exercise are needed to assess this procedure. Link the service owner’s approved objectives and the latest recovery receipt in the restricted audit record. An image deployment or passing health check alone cannot establish data recoverability.

## References and evidence

- [prisma/schema.prisma](../prisma/schema.prisma) · [src/api/submission/submission.service.ts](../src/api/submission/submission.service.ts) · [docs/SUBMISSION_PREVIEWS.md](../docs/SUBMISSION_PREVIEWS.md) · [docs/UPPY_UPLOADS.md](../docs/UPPY_UPLOADS.md)
- [Deployment and rollback](runbook-10-deployment-rollback.md)
- [Restricted infrastructure evidence](https://github.com/topcoder-platform/v6-services-iac/blob/dee28e8a34b08f5c049c863f49560f96f01b7ae7/services/review-api-v6/deploy/prod-baseline.json)
