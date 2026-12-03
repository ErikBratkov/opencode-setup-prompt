# Specification quality checklist

- The component and canonical owner/path are verified in `.opencode/AGENTS.md` or repository evidence.
- The new filename begins with `spec-` and is unique in its canonical directory.
- There is only one canonical living specification for this component.
- The document describes current agreed behavior; proposals, unknowns, and unresolved questions are marked explicitly.
- Product behavior and acceptance criteria come from approved requirements or the analyst's verified sources.
- Technical constraints, interfaces, and data facts come from accepted ADRs and verified code/configuration or architect-approved design.
- Requirements, ADRs, HLD/LLDs, ER diagrams, API/event contracts, and diagrams are linked at their canonical paths rather than copied.
- Incoming and outgoing links are checked; affected artifacts are updated and unchanged artifacts have evidence.
- The document is a durable component baseline, not a per-change plan, task, feature log, or duplicate source.
- Reviewer approval and, for development implementation, explicit user approval are tracked by tech-lead before the developer starts.
