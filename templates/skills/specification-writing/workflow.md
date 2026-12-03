# Specification workflow

## 1. Confirm scope and canonical owner

Read `.opencode/AGENTS.md` and follow its documentation organization and component-owner map. Confirm that the component is independently maintained and supported by repository evidence. Do not infer a component from a folder name or create a placeholder component.

Use the mapped canonical path:

- Shared-by-type layout: `<documentation root>/specifications/spec-<short-kebab-description>.md`
- Component-scoped layout: `<documentation root>/components/<component-id>/spec-<short-kebab-description>.md`
- Existing/custom structure: the exact mapped owner path

New specifications must start with `spec-`. Preserve an existing canonical filename when updating it unless the user approves a rename and all links/navigation can be updated safely.

## 2. Inspect the existing baseline

Read the current component specification if one exists, its incoming/outgoing links, mapped requirements and acceptance criteria, relevant ADRs, HLD/LLDs, ER diagrams, API/event contracts, diagrams, implementation, configuration, and tests.

- If the existing specification is current and the task does not change its behavior or constraints, do not rewrite it. Return evidence that it remains accurate.
- If it is missing, stale, or affected, update the existing canonical specification or create one using `specification-outline.md`.
- Do not create a parallel specification merely because a different template or directory is available.

## 3. Write only verified content

Describe the component's current agreed behavior and constraints as the normative development brief. Separate established behavior from proposals and unresolved questions. Use source paths and links so a reviewer can trace each important claim.

- Analyst-owned sections: component purpose from approved requirements, scope, product behavior, functional/non-functional requirements, and acceptance criteria.
- Architect-owned sections: technical boundaries, interfaces, important flows, data/persistence constraints, accepted decisions, and links to canonical technical artifacts.
- Shared content: coordinate ownership through tech-lead; do not make competing edits or duplicate the same explanation in supporting documents.

Keep requirements in their canonical requirements pages, decisions in ADRs, data models in ER diagrams, and interfaces in OpenAPI/AsyncAPI contracts. The specification summarizes the component baseline and links to those sources.

## 4. Gate implementation

Return the completed or confirmed baseline to tech-lead with changed paths and impact evidence. In development mode, reviewer approval is followed by explicit user approval through tech-lead's native question dialog before the developer begins. If approval is denied or requests changes, revise the owned sections and repeat review. A later baseline change requires renewed approval.

## 5. Update in place

For an approved behavior or constraint change, revise the same living specification before implementation. Trace incoming and outgoing references, update affected canonical artifacts, and report linked artifacts verified unchanged with evidence. Do not turn the specification into a change log or create `spec-<feature>`, task, plan, or change-archive files for individual requests.
