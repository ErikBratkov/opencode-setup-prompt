# AsyncAPI validation checklist

Apply checks that fit the contract version and the project's configured toolchain. Distinguish checks that ran from checks that were unavailable or not applicable.

## Structure and references

- The declared AsyncAPI version matches the project workflow and the document parses with the configured parser.
- Required document metadata, servers, channels, operations, and messages are present for the selected version.
- Operations refer to existing channels and messages; message and schema references resolve without unintended remote access.
- The send/receive direction is correct from the perspective defined by the contract version.
- Protocol bindings and security schemes are valid for the declared protocol and supported by the configured validator.

## Behavior and compatibility

- Producers, consumers, channels/topics, message names, payloads, headers, content types, and serialization match verified source or approved design.
- Correlation identifiers, reply relationships, delivery guarantees, ordering, retries, duplicate handling, and error behavior are documented only when verified or explicitly approved.
- Examples validate against their schemas and contain no secrets or real personal data.
- Existing compatibility and versioning conventions are preserved; breaking changes and required consumer migrations are identified.
- The contract is consistent with relevant requirements, accepted ADRs, implementation, and other canonical contracts.

## Evidence and reporting

- Use only configured validators, generators, and tests; do not install tools or access remote references without authorization.
- Report exact commands, results, limitations, and checks not run.
- Compare changed message behavior against the approved pre-implementation contract; report drift rather than editing the contract after implementation to conceal it.
