---
name: er-diagram-design
description: "Design, update, and review readable entity-relationship diagrams for database schemas. Use when a task introduces or changes persisted entities, fields, keys, constraints, or relationships, and when deriving or validating migrations."
license: MIT
compatibility: opencode
metadata:
  area: database-documentation
---

# Entity-relationship diagrams

Use this Skill to keep the database model understandable to people and consistent with schema changes. The canonical ER diagram is the human-readable model for the repository's current schema; during a change it may temporarily show an explicitly labeled, reviewer-approved target model.

## When to use

- Designing or changing persisted entities, fields, relationships, keys, or constraints.
- Reviewing database migrations or validating the schema after applying migrations.
- Documenting existing relational or document-oriented data models.
- Explaining the current repository schema to users or maintainers.

## Workflow

1. Read project instructions, requirements, accepted ADRs, the canonical ER diagram, schema definitions, migration history, and configured database tooling.
2. Verify model facts from repository sources. Use a live database only when explicitly authorized and safe; never infer production state from local migrations or claim a deployment was inspected when it was not.
3. Use the project's established notation, renderer, file format, naming, and canonical location. By default, keep editable ER sources in `<documentation root>/diagrams/er/`. If no notation is established, prefer Mermaid `erDiagram` only when the project documentation renderer supports it; do not install a renderer or invent an incompatible format. If no filename convention exists, use a lowercase kebab-case name such as `er-<service-or-domain>.mmd` for Mermaid, with exactly one hyphen after `er` and no duplicate `er-` prefix or leading/repeated hyphens in the slug.
4. For a database schema change, first update the ER diagram to the proposed target model, mark it clearly as planned/pending migration, and obtain reviewer approval before implementation. The developer derives the migration from this approved model. After applying migrations in a safe test database, compare the resulting schema with the approved diagram; once it matches, update the diagram's status/version to "current repository schema through migration `<id>`" and remove the pending label. The architect resolves any mismatch and the reviewer approves the final model before work is accepted.
5. Label the diagram's scope and schema version clearly, for example "Current repository schema through migration `<id>`" or "Target model — migration pending". Repository migration head is not proof of a live environment's deployed schema.
6. Report the source evidence, changed diagram files, schema/migration version represented, validation performed, and any unverified environment state.

## Modeling rules

- Show entities/tables or collections, their important attributes, primary and foreign keys, uniqueness, nullability where relevant, and relationship names, optionality, and cardinality.
- Use actual project names and types. Do not invent fields, constraints, relationships, defaults, or deletion behavior.
- Keep diagrams legible: split large models by bounded context or ownership boundary, and make cross-diagram references explicit. Do not omit entities silently.
- Include important indexes, checks, lifecycle rules, or database-specific constraints in concise notes or a nearby data dictionary when the notation cannot express them clearly. Keep implementation details readable rather than crowding the diagram.
- For document, key-value, or graph databases, distinguish logical entity relationships from physical storage structures. Do not imply relational constraints or joins that the database does not enforce.
- Treat ER diagrams as a readable, reviewed model, not an executable migration or a replacement for migrations/schema definitions. The migration must implement the approved target model; the final diagram must accurately describe the repository schema after the migration.
- Use schema-only examples. Never include real records, credentials, personal data, or sensitive values.
- Do not connect to, query, or modify shared/production databases without explicit authorization. Use isolated test databases for migration validation.

## References

- [Modeling checklist](modeling-checklist.md) — readability, schema coverage, migration ordering, and safe validation.
- [Illustrative Mermaid ER diagram](examples/er-orders.mmd) — syntax and presentation only; not a project schema.
