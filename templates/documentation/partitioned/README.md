# Documentation

This is a component-partitioned docs-as-code tree. Use the root-level directories for genuinely shared or cross-scope material. Keep all independently maintained implementation units in one `components/` collection, regardless of whether an entry is a microservice, frontend application, migration repository, or another component type. The optional `domains/` collection supplements this structure with verified business-domain context, requirements, and cross-component views; it is not an alternative to the component catalog.

## Directory guide

- Root `requirements/`, `adr/`, `architecture/`, `diagrams/`, and `contracts/` — shared/cross-scope artifacts only.
- `domains/<domain-id>/` — domain-owned business requirements, ADRs, and cross-component context; link to component specs and contracts.
- `components/<component-id>/` — one folder for each independently versioned, built, deployed, or owned unit, such as a service, frontend, or migration repository. Each folder has exactly one living `spec-<short-kebab-description>.md`.
- Internal modules or subsystems that share a component's ownership and lifecycle are described in that component's specification. Independently maintained units have their own sibling entry in `components/`.

The setup process copies the organization guide and materializes component templates only for verified/approved component IDs. It never copies `_scope-template` literally or creates placeholder components. When behavior changes, revise the same component specification and bring its implementation and tests into conformance in the same task; do not create per-change specification, plan, or task files. Assign each artifact one canonical owner/path; cross-domain pages link to component sources. Follow the ownership and exact path map in `.opencode/AGENTS.md`.
