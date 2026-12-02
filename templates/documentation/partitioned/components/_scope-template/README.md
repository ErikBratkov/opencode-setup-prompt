# Component: <component-id>

Replace this heading with the verified component ID/name and add its kind (for example, service, frontend, or migration repository), purpose, owner, boundaries, and navigation. Copy this template only to a confirmed component folder; do not leave the placeholder in the target.

- `requirements/` — requirements owned by this component when they are not shared across components.
- `adr/` — component-owned decisions with status and scope.
- `spec-<short-kebab-description>.md` — this component's single living specification and development brief.
- `architecture/` — component-level design; the overall system HLD remains at the shared `architecture/` root.
- `diagrams/c4/`, `diagrams/sequence/`, `diagrams/er/` — component-owned views and schema when applicable.
- `contracts/` — OpenAPI/AsyncAPI contracts provided or owned by this component.

The component specification describes current agreed behavior and provides its development brief. Describe internal modules/subsystems in that same specification unless they have an independent ownership or lifecycle, in which case give them their own sibling component directory. Revise the same specification for a behavior change and bring implementation and tests into conformance in the same task; do not create per-change spec, plan, or task files. Link to domain context and canonical architecture-level artifacts instead of copying their content.
