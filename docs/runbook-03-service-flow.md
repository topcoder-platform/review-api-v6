# review-api-v6 — Service flow

## Processing sequence

1. A client obtains a file reference from the upload service and submits it with metadata. Review applies challenge, phase and caller constraints before accepting the submission.
2. Scoring, screening or preview processing can continue asynchronously. Review and appeal writes reference the stored submission, scorecard and reviewer context.

## Failure at the boundary

A valid submission record can precede a preview or score. Check the submission state, phase and asynchronous job outcome before retrying artifact processing.

Correlate submission ID, challenge phase, review state and preview or scoring job status. Keep submission contents and signed object URLs out of diagnostics.

## References and evidence

- [src/api/submission/submission.service.ts](../src/api/submission/submission.service.ts) · [docs/SUBMISSION_PREVIEWS.md](../docs/SUBMISSION_PREVIEWS.md) · [docs/UPPY_UPLOADS.md](../docs/UPPY_UPLOADS.md)
- [L1 troubleshooting guide](runbook-09-l1-troubleshooting.md)
