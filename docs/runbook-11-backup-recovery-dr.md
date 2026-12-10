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

## Proposed recovery objectives

**RTO 4 hours. RPO 15 minutes for authoritative PostgreSQL records.** Measure RTO from the declared loss of service to the first successful business validation in the recovery procedure. Measure RPO from the last acknowledged pre-incident write to the newest reconciled record at the restored point.

These are engineering targets for owner review. A timed exercise is required to establish achieved recovery.

## Evidence reviewed

Read-only production inventory at 05:43 UTC on 10 December 2026. The shared production PostgreSQL writer reported encryption enabled, 7 days of automated backup retention, 9 available automated snapshots and a latest restorable time of 05:38 UTC on 10 December 2026. For this service, bind each RDS connection to its owning writer before applying that evidence. Other databases, objects and external side effects require separate recovery evidence.

## Restore exercise and acceptance

Record the exercise date, cutoff, selected recovery point, elapsed recovery time, measured data loss, validation result and service-owner decision. The reviewed records did not establish a completed service-level restore exercise or an approved RTO or RPO. Retain the restore transcript and approval in the restricted audit case.

## References and evidence

- [prisma/schema.prisma](../prisma/schema.prisma) · [src/api/submission/submission.service.ts](../src/api/submission/submission.service.ts) · [docs/SUBMISSION_PREVIEWS.md](../docs/SUBMISSION_PREVIEWS.md) · [docs/UPPY_UPLOADS.md](../docs/UPPY_UPLOADS.md)
- [Deployment and rollback](runbook-10-deployment-rollback.md)
- [Restricted infrastructure evidence](https://github.com/topcoder-platform/v6-services-iac/blob/dee28e8a34b08f5c049c863f49560f96f01b7ae7/services/review-api-v6/deploy/prod-baseline.json)
- [Restricted RDS backup inventory](https://us-east-1.console.aws.amazon.com/rds/home?region=us-east-1#snapshots-list:)
