# Changelog — @agentpki/sdk

All notable changes to the TypeScript SDK.

## [0.2.0-alpha.1] — 2026-05-27

### Added

Support for AgentPKI Protocol v0.2 (see https://agentpki.dev/spec/v0.2).

- **Extended verifier response fields.** The `VerifyResponse` type now exposes:
  - `crl_fresh?: boolean` — true if the verifier consulted a current CRL during verification
  - `replay_checked?: boolean` — true if the verifier consulted a replay cache (Mode B only)
  - `cached_until?: number` — unix-timestamp hint indicating how long the verdict may be safely cached
- **CRL helper.** New `resolveCrl(issuer, opts)` function that fetches and parses the issuer's CRL per spec §5.
- **Replay-cache types.** New `ReplayCheckResult` type for downstream consumers integrating directly with the verifier's replay-cache endpoint.
- **Abuse report submission.** New `submitAbuseReport(verifierBase, report)` helper for sites that observe misuse and want to feed back into the issuer's abuse score (spec §7).

### Changed

- `VerifyResponse` fields are all optional in destructured access, so v0.1-only verifier responses continue to work without code changes.
- `parsePassport` is unchanged — the token wire format is byte-identical between v0.1 and v0.2.

### Compatibility

- v0.2 SDK ← v0.1 verifier: full compatibility. v0.2-specific response fields will be absent.
- v0.1 SDK ← v0.2 verifier: full compatibility. v0.2 fields are gracefully ignored.

### Migration

No code changes required to upgrade from `0.1.0-alpha.1`. Consumers that wish to surface the new freshness/replay signals to their application logic can add optional reads:

```ts
const result = await verify(token);
if (result.crl_fresh === false) {
  console.warn('CRL stale — trust assessment may be lagging');
}
```

## [0.1.0-alpha.1] — 2026-05-21

Initial alpha release. Supports AgentPKI Protocol v0.1.
