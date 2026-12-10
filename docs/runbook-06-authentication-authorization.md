# review-api-v6 — Authentication and authorization

## Trust decision

Route guards combine token type and operation permissions with challenge and resource membership. Submission artifacts and public previews have separate visibility conditions.

## Verification

For an authorized test identity, compare the requested operation, caller class and target resource with the policy in the linked implementation. Verify an allowed case and the corresponding denial in a controlled environment. Retain the policy revision and outcome. Omit credentials, raw claims and personal identifiers from audit evidence.

## References and evidence

- [docs/CHALLENGE_WHITELIST_ACCESS.md](../docs/CHALLENGE_WHITELIST_ACCESS.md) · [src/shared/guards/tokenRoles.guard.ts](../src/shared/guards/tokenRoles.guard.ts)
- [src/shared/guards/tokenRoles.guard.spec.ts](../src/shared/guards/tokenRoles.guard.spec.ts)
- [Data flow and classification](runbook-04-data-classification.md)
