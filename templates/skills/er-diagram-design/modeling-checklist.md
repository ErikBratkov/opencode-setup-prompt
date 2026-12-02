# ER diagram modeling checklist

Use checks appropriate to the database type and the repository's tooling.

## Before design

- Read accepted ADRs, requirements, the existing ER diagram, schema definitions, and the complete relevant migration history.
- Confirm the diagram's canonical path, notation, renderer, naming, and scope.
- Establish whether the requested work changes persisted structure or only queries/configuration. If the schema is unchanged, record why the existing diagram remains accurate.

## Model and readability

- Every relevant table, collection, or logical entity is represented, or explicitly referenced in a scoped companion diagram.
- Entity and attribute names/types match verified project sources.
- Primary keys, foreign keys, uniqueness, required/optional attributes, and relationship cardinality are clear.
- Important constraints, indexes, lifecycle/deletion rules, and ownership boundaries are documented in the diagram or a linked data dictionary when needed.
- Layout, labels, and scale remain readable to a user; large models are split without hiding relationships.
- The heading or note says whether this is the current repository schema or a planned target, including the migration/schema version when known.
- No production deployment state is claimed without authorized evidence.

## Change ordering and validation

- For schema changes, the ER target model is updated and reviewer-approved before migration implementation.
- Migration changes are derived from that approved model; no unapproved columns, entities, constraints, or relationships are introduced in migration code.
- Apply and roll back migrations only against isolated, project-approved test databases.
- Compare the resulting schema to the approved ER model and report missing, extra, or mismatched entities, fields, keys, constraints, and relationships.
- If validation reveals a mismatch, stop acceptance and route it to the architect before changing either the migration or model.
- Report the exact diagram/schema sources, commands, results, limitations, and whether a live database was not checked.
