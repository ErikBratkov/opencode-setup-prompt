---
name: asyncapi-spec-generation
description: "Design, generate, update, and validate AsyncAPI contracts for event-driven and message-based systems. Use when documenting or changing brokers, channels/topics, messages, producers, consumers, or event schemas."
license: MIT
compatibility: opencode
metadata:
  area: api-documentation
---

# AsyncAPI contract generation

Use this Skill to create or maintain an AsyncAPI contract for a message-based interface. The contract must describe verified project behavior or clearly mark an approved proposed design.

## When to use

- Designing a new asynchronous interface before implementation.
- Documenting existing publishers, subscribers, and message flows.
- Updating a contract after a channel, message, schema, security, or delivery behavior changes.
- Checking implementation-to-contract drift or validating a contract.

## Workflow

1. Read project instructions, requirements, accepted ADRs, existing contracts, broker configuration, producer/consumer code, message schemas, security, error handling, and generation/validation tooling.
2. Determine the project's AsyncAPI version, source of truth, file format, canonical path, naming, and design-first/code-first/hybrid workflow. Follow established conventions; if none exist, make proposals explicit and obtain required approval before implementation.
3. Verify publishers, subscribers, channels or topics, message payloads and headers, serialization, security, delivery guarantees, ordering, retries, idempotency, correlation, replies, and failure behavior from sources. Mark unknowns as unresolved; do not infer them from framework or broker choice.
4. Describe only analyst-approved requirements and verified behavior. Keep the contract consistent with the accepted architecture and ADRs. Do not invent event flows, delivery guarantees, schemas, or compatibility promises.
5. Reuse local schemas and components where supported by the selected AsyncAPI version and configured tools. Keep references resolvable and avoid duplicating another source of truth.
6. Validate with tools already configured in the project. Do not install packages, fetch remote references, publish contracts, or generate clients unless the task and external-access policy authorize it.
7. Report changed files, contract version and source of truth, validation commands/results, unverified facts, and any implementation drift.

## Core rules

- Use the project's declared AsyncAPI version and syntax. Do not silently upgrade or convert an existing contract.
- In a design-first task, produce and obtain review approval for the contract before implementation. In code-first or hybrid projects, respect the configured source of truth while still satisfying any required pre-implementation design gate; surface conflicts instead of creating competing contracts.
- Model actual message interfaces: servers, channels, operations, messages, payloads, headers, security, and relevant protocol bindings. Use the correct send/receive direction from the perspective defined by the project's AsyncAPI version.
- Document identifiers, content types, correlation, reply relationships, delivery and ordering expectations, retries, duplicate handling, and error behavior when they are part of the verified or approved interface.
- Keep message schemas aligned with the implementation and compatible local schema conventions. Do not add fields or claim guarantees without evidence or approval.
- Preserve compatibility unless the task explicitly approves a change. Call out breaking changes and versioning/migration implications.
- Keep secrets, credentials, personal data, and unverified broker addresses out of examples.
- Do not add remote references, publish contracts, or generate code unless explicitly authorized.

## References

- [Validation checklist](validation-checklist.md) — structural, semantic, compatibility, and evidence checks.
