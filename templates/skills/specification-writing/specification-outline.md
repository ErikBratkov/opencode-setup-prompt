# <Component name> specification

Recommended filename: `spec-<short-kebab-description>.md` in the component's canonical owner directory.

## Purpose and boundaries

Describe the verified component kind, purpose, responsibilities, ownership, and boundaries within the system.

## Current agreed behavior

Describe observable behavior, important workflows, inputs and outputs, error handling, and relevant non-functional constraints. State only behavior supported by approved requirements or verified project evidence.

## Requirements and acceptance criteria

Link to canonical requirements and identify applicable requirement and acceptance-criterion IDs. Keep requirements in their canonical source; do not copy them here.

## Development brief

Describe the current agreed behavior and constraints the implementation must satisfy. For a requested change, update this same specification before implementation, then bring implementation and tests into conformance in the same task. Do not implement behavior that is not specified or approved.

## Constraints and decisions

Record concise, component-specific constraints. Link to accepted ADRs for significant decisions; do not duplicate their rationale.

## Related canonical documents

Link to owning requirements and acceptance criteria, parent/system context, HLD/LLD, C4 and sequence diagrams, ER model, OpenAPI/AsyncAPI contracts, and relevant ADRs. Keep each linked artifact at its own canonical path.

## Conformance

Identify the implementation and tests that realize this specification, and the project checks used to verify conformance. Do not claim conformance without evidence.
