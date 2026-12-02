# System: <system-id>

Replace this heading with the verified system ID/name and add its purpose, owner, boundaries, and navigation. Copy this template only to a confirmed system folder; do not leave the placeholder in the target.

- `requirements/` — requirements local to this system.
- `adr/` — system-owned decisions with status and scope.
- `spec-<short-kebab-description>.md` — the system's single living specification and development brief.
- `architecture/overview.md` — system HLD; create `architecture/components/<component>.md` LLDs only for substantial component design.
- `diagrams/c4/`, `diagrams/sequence/`, `diagrams/er/` — system-owned views and schema.
- `contracts/` — OpenAPI/AsyncAPI contracts provided by this system.
- `subsystems/<subsystem-id>/spec-<short-kebab-description>.md` — one living specification for each verified subsystem; use the subsystem template from the partitioned layout source.

The system and each verified subsystem specification describe current agreed behavior and provide the development brief. Revise the same specification for a behavior change and bring implementation and tests into conformance in the same task; do not create per-change spec, plan, or task files. Link to domain context and canonical system artifacts instead of copying their content.
