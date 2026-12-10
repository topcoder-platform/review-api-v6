# review-api-v6 — Architecture diagram

Owns submissions, scorecards, reviews, appeals and review opportunities. Submission metadata, file storage and asynchronous preview processing have distinct completion states.

```mermaid
flowchart LR
    inputNode["Members and review clients"] -->|"HTTPS"| serviceNode["review-api-v6 on ECS"]
    serviceNode -->|"store submissions and reviews"| dep0["PostgreSQL"]
    serviceNode -->|"access submission artifacts"| dep1["S3"]
    dep2["Kafka"] -.->|"Lifecycle events"| serviceNode
```

CircleCI promotes an image digest to ECS. The production manifest identifies the service, task family and container-to-image mapping.

## References and evidence

- [src/api/submission/submission.service.ts](../src/api/submission/submission.service.ts) · [docs/SUBMISSION_PREVIEWS.md](../docs/SUBMISSION_PREVIEWS.md) · [docs/UPPY_UPLOADS.md](../docs/UPPY_UPLOADS.md)
- [Production target selection](https://github.com/topcoder-platform/review-api-v6/blob/abdf59573f0bd29e5455ec2a22af8d1f28f6f8fb/deploy/prod.json)
- [Restricted infrastructure evidence](https://github.com/topcoder-platform/v6-services-iac/blob/dee28e8a34b08f5c049c863f49560f96f01b7ae7/services/review-api-v6/deploy/prod-baseline.json)
