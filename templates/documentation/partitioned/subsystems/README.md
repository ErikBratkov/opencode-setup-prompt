# Subsystems

Create a subsystem folder under its verified owning system only when the repository or user-approved scope map establishes that subsystem boundary. Each subsystem has one canonical `spec-<short-kebab-description>.md` describing its current agreed behavior and serving as its development brief. Use the subsystem template in this setup source when creating a confirmed subsystem; do not create hypothetical or placeholder scopes.

Subsystem specifications link to their owning system's requirements, architecture, C4 views, ER model, contracts, sequence diagrams, and ADRs. Keep those artifacts with their canonical owner instead of duplicating them in the subsystem folder.
