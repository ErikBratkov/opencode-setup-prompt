# Component specifications

Keep one canonical living specification for each verified component in this directory, named `spec-<short-kebab-description>.md`. Each specification describes the component's current agreed behavior and constraints and serves as the development brief for bringing its implementation into conformance.

Use `specification-template.md` when creating a component specification. Include the relevant requirements and acceptance criteria, boundaries, interfaces, important flows, and implementation constraints. Link to canonical C4, sequence, ER, API/event contracts, ADRs, and supporting requirements; do not copy their contents into the specification.

When behavior changes, revise the same component specification and implement the approved change against it in the same task. Do not create per-change specification, plan, or task files. Use Git history and review for change history. Follow `.opencode/AGENTS.md` for ownership, source-of-truth, and validation rules.
