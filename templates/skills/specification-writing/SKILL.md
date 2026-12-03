---
name: specification-writing
description: "Write or update a canonical living component specification as the source-backed development baseline. Use when a component specification is missing, stale, or approved behavior or technical constraints change."
license: MIT
compatibility: opencode
metadata:
  area: documentation
---

# Component specification writing

This Skill owns the workflow, structure, and quality bar for living component specifications. It does not replace requirements, ADRs, architecture documents, API/event contracts, diagrams, or the general docs-as-code rules.

Load `technical-writing` alongside this Skill for documentation style, sources, links, and review. Before authoring or updating a specification, read:

- `workflow.md` — scope, sources, ownership, approval, and update process.
- `specification-outline.md` — the outline to use when creating a new specification.
- `quality-checklist.md` — validation before handoff.

Treat `specification-outline.md` as an authoring guide, not a file to copy verbatim. Write a complete specification with verified facts, remove inapplicable sections, and leave no placeholders.

## Required rules

- Keep exactly one canonical living specification for each verified, independently maintained component. Do not create one for an unverified or hypothetical component.
- Name each new specification with the `spec-` prefix, for example `spec-orders-service.md`. Use a concise, stable kebab-case suffix and avoid duplicate filenames.
- Follow the canonical path recorded in `.opencode/AGENTS.md`: shared-tree layouts use `<documentation root>/specifications/`; component-partitioned layouts use `<documentation root>/components/<component-id>/`; retained or custom layouts use their mapped owner path.
- Use this Skill to author or update specifications. Documentation layout templates provide only catalog directories and `.gitkeep`; do not copy an old specification outline from them.
- Describe only current, agreed behavior and verified project constraints. Mark unknowns and proposed behavior clearly; do not guess.
- Update the same canonical specification when approved behavior or technical constraints change. Do not create per-change, per-feature, plan, or task specifications.
- Link to requirements, acceptance criteria, ADRs, HLD/LLDs, ER diagrams, API/event contracts, and other diagrams at their canonical paths. Do not duplicate their content.
- Preserve ownership: the analyst writes product behavior, scope, and acceptance criteria; the architect writes technical design, contracts, data model, and architecture constraints. Coordinate changes to the same specification through tech-lead.
- In development mode, the reviewer checks the baseline and tech-lead obtains explicit user approval before implementation. This Skill does not grant approval or authorize implementation.

## Before handoff

Use the outline and quality checklist, then return the canonical path, sources checked, sections changed, linked artifacts updated or verified unchanged, and unresolved questions to tech-lead. If a necessary fact or owner is unclear, stop and route the exact question instead of creating a speculative specification.
