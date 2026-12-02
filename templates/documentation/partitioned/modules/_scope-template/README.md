# Module: <module-id>

Replace this heading with the verified module ID/name and add its purpose, responsibilities, owner, and navigation. Copy this template only to a confirmed module folder; do not leave the placeholder in the target.

- `requirements/` — requirements local to this module.
- `spec-<short-kebab-description>.md` — the module's single living specification and development brief.
- `architecture/` — responsibilities, internal boundaries, and concise module-level design.
- `diagrams/sequence/` — module-local flows.
- `adr/` — module decisions only when the project assigns decision ownership at this scope.

The specification describes current agreed behavior and provides the development brief. Revise the same file for a behavior change and bring implementation and tests into conformance in the same task; do not create per-change spec, plan, or task files. Link to system-owned HLD/LLD, ER models, and contracts rather than copying them.
