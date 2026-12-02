# Documentation

This is a partitioned docs-as-code tree. Use the root-level directories for genuinely shared or cross-scope material. Store scope-local documentation under the selected and verified scope collection (`domains/`, `systems/`, or `modules/`).

## Directory guide

- Root `requirements/`, `adr/`, `architecture/`, `diagrams/`, and `contracts/` — shared/cross-scope artifacts only.
- `domains/<domain-id>/` — domain-owned business requirements, domain architecture, and cross-system domain views.
- `systems/<system-id>/` — system-owned requirements, ADRs, HLD/LLD, diagrams, database models, and provider API/event contracts.
- `modules/<module-id>/` — module-local requirements/design only when modules are verified project boundaries.
- Each verified system, subsystem, and module has one `spec-<short-kebab-description>.md` in its canonical scope folder. These living specifications describe current agreed behavior and act as development briefs.

The setup process copies only the selected collection template and materializes scope folders only for verified/approved IDs. It never copies `_scope-template` literally or creates placeholder scopes. When behavior changes, revise the same specification and bring implementation and tests into conformance in the same task; do not create per-change specification, plan, or task files. Assign each artifact one canonical owner/path; cross-scope pages link to it. Follow the ownership and exact path map in `.opencode/AGENTS.md`.
