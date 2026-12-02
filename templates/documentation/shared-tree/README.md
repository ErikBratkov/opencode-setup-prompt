# Documentation

This is the shared docs-as-code tree. Organize documents by type at this root; when a page covers multiple services, label its scope and link to authoritative service contracts and designs rather than copying them.

## Directory guide

- `requirements/` — approved product/business requirements, scope, and testable acceptance criteria.
- `adr/` — architectural decisions with status, scope, context, decision, alternatives, and consequences.
- `architecture/` — system HLD and concise architecture descriptions; create `components/<component>.md` LLDs only for substantial component designs.
- `diagrams/c4/` — system context/container/component views in the project's chosen notation.
- `diagrams/sequence/` — process, API, and cross-component interaction flows.
- `diagrams/er/` — readable database schema/entity-relationship views.
- `contracts/` — canonical OpenAPI and AsyncAPI contracts; identify the owning service in filenames or page metadata.
- `specifications/` — one living `spec-<short-kebab-description>.md` per verified component, linking to its canonical requirements and technical artifacts. Include enough component scope in the description to keep filenames unique.

Keep one canonical document per subject. Revise the same component specification when approved behavior changes; implement and test the change against it in the same task. Do not create per-change spec, plan, or task files; use Git history and review for change history. Use links and navigation instead of duplicate copies. Follow `.opencode/AGENTS.md` for language, naming, source-of-truth, and validation rules.
