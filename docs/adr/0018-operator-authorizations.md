# ADR-0018: Operator authorizations recorded in-repo

Date: 2026-11-24
Status: Accepted
Goal: `mwp4f804-hsx4dq`
Git commit: d7f803e3 (the commit that introduced this ADR). The operator
identity is the goal session recorded in the completion audit, not a Git
identity inferred from a commit signature; no signature is claimed here.

## Decision

The operator's directives are recorded verbatim so the release gate no longer
depends on prose outside the repository:

- 2026-11-22: "全部完成，两个subagent" — all six blocking decisions (B1–B6)
  were lifted, with two parallel implementation lanes authorized.
- 2026-11-23: "重新设计login登录页面设计，使用居中圆角卡片和antdesign原生组件重构"
  — the login page was to be redesigned as a centered rounded card using native
  Ant Design components.
- 2026-11-24: "继续" — the rework after the independent audit was to continue.

Scope guard: these directives authorize *implementation* of the six decisions.
They do not weaken security contracts, suppress audits, fabricate data, or
extend any exception's expiry. Acceptance records in
`security/advisory-acceptances.json` and `scripts/check-toolchain-pins.py`
must still carry their own rationale, accepted_by, and review deadlines.

## Source provenance

The directives above are copied verbatim from the user turns in goal
`mwp4f804-hsx4dq` (the independent completion audit is
`54b59017-3d2a-448a-926e-ea527a245b65`). They are not inferred from a commit
author, a file label, or the executor's own interpretation. The goal audit
trail is the authoritative operator source available to this repository; no
SSH/GPG signature is asserted because none was supplied with those turns.

## Consequences

B1 tag exceptions, B2 nth-check acceptance, B3 axe-core installation, B4 audit
qualification, B5 MCP tool surface, and B6 seed writer are all implementation
decisions under the 2026-11-22 authorization. The operator identity is the
goal-session principal; this ADR records the exact utterances and the commit
that first contains them, without inventing a signature.
