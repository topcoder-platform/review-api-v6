# review-api-v6 — Data flow and classification

## Personally identifiable information (PII)

**Submissions and evaluations.** Submission and review records link members to artifacts, scores, reviews and appeals. Uploaded documents, extracted previews, reviewer comments or appeal text may contain names, contact details or identifying work. Apply the challenge’s disclosure rules separately to the original artifact and any derivative. [schema.prisma](../prisma/schema.prisma) · [submission.service.ts](../src/api/submission/submission.service.ts) · [SUBMISSION_PREVIEWS.md](../docs/SUBMISSION_PREVIEWS.md)

**Contact requests.** The contact workflow resolves requester and manager or copilot email addresses for notification. Restrict the message, recipient list and any links to nonpublic submissions in exports or incident evidence. [contactRequests.service.ts](../src/api/contact/contactRequests.service.ts)

## Data in motion

A client obtains a file reference from the upload service and submits it with metadata. Review applies challenge, phase and caller constraints before accepting the submission. Scoring, screening or preview processing can continue asynchronously. Review and appeal writes reference the stored submission, scorecard and reviewer context.

| Boundary | Data or operation | Handling |
| --- | --- | --- |
| Business data | Submission artifacts, reviewer identities, scores, appeals and unpublished previews | Restricted competition content until explicitly released. |
| Review database and object storage | Submission references, artifact bytes, scores, reviewer comments and appeals | Keep relational metadata and artifact permissions consistent for each challenge phase. |
| Reviewers and preview consumers | Authorized original artifact or an explicitly published derivative | Verify original-file and derivative access independently. |
| Diagnostic record | Time, operation, status and redacted correlation reference | Internal operational data. Restrict access to any identifier that can be joined back to a person. |
| Authentication boundary | Credentials, tokens and signed capabilities used by this workload | Restricted. Keep values out of URLs shared for support, exports and scan evidence. |

## Persistence and disclosure

Route guards combine token type and operation permissions with challenge and resource membership. Submission artifacts and public previews have separate visibility conditions.

Use the classifications above as engineering handling guidance. The data owner supplies the applicable retention period and deletion schedule for each production store and export.

## References and evidence

- [prisma/schema.prisma](../prisma/schema.prisma) · [src/api/submission/submission.service.ts](../src/api/submission/submission.service.ts) · [docs/SUBMISSION_PREVIEWS.md](../docs/SUBMISSION_PREVIEWS.md) · [docs/UPPY_UPLOADS.md](../docs/UPPY_UPLOADS.md)
- [Architecture diagram](runbook-02-architecture.md)
- [Backup, recovery and disaster recovery](runbook-11-backup-recovery-dr.md)
