import assert from "node:assert/strict"
import test from "node:test"

import {
  enabledHookEvents,
  eventTypesForHooks,
  parseHooksYaml,
} from "../templates/plugins/hooks/index.ts"

test("parses the hook-list YAML shape with a real OpenCode V2 event name", () => {
  const config = parseHooksYaml(`
hooks:
  session.idle:
    - enabled: true
      skills:
        - security-review
        - code-review
      prompt: Review the current changes and report findings.
`)

  assert.deepEqual(config.hooks["session.idle"], [{
    enabled: true,
    skills: ["security-review", "code-review"],
    commands: [],
    agents: [],
    prompt: "Review the current changes and report findings.",
  }])
  assert.deepEqual(enabledHookEvents(config), ["session.idle"])
  assert.throws(
    () => parseHooksYaml("hooks:\n  stop:\n    - enabled: true\n      skills: [security-review]\n"),
    /Unsupported OpenCode V2 session event/,
  )
  assert.throws(
    () => parseHooksYaml("hooks:\n  session.status:\n    - enabled: true\n      prompt: Unsupported on OpenCode 2.4.x.\n"),
    /Unsupported OpenCode V2 session event/,
  )
})
test("maps session.idle hooks to the emitted completion event on OpenCode 2.4.x", () => {
  const config = parseHooksYaml(`
hooks:
  session.idle:
    - enabled: true
      prompt: Ask the user how they are.
`)

  assert.deepEqual(eventTypesForHooks(config, "2.4.1"), [
    "session.execution.succeeded",
    "session.execution.failed",
    "session.execution.interrupted",
    "session.deleted",
  ])
  assert.ok(eventTypesForHooks(config, "2.5.0").includes("session.idle"))
})
test("supports multiple hooks for an event and OpenCode commands and agents", () => {
  const config = parseHooksYaml(`
hooks:
  session.execution.failed:
    - enabled: true
      skills: [security-review]
      prompt: "Check the failure: explain the likely cause."
    - enabled: true
      commands:
        - test
    - enabled: true
      agents:
        - reviewer
`)

  assert.equal(config.hooks["session.execution.failed"].length, 3)
  assert.deepEqual(config.hooks["session.execution.failed"][1].commands, ["test"])
  assert.deepEqual(config.hooks["session.execution.failed"][2].agents, ["reviewer"])
})
test("parses literal and folded multiline prompts", () => {
  const config = parseHooksYaml(`
hooks:
  session.idle:
    - enabled: true
      prompt: |
        Review the current changes.
        List the important findings.
        Preserve #markers inside the prompt.

        Include the evidence.
    - enabled: true
      prompt: >
        Summarize the changes
        and report any risks.

        Keep the answer concise.
    - enabled: true
      prompt: >
        Start the report.
          Keep this indented line separate.
        Continue the report.
`)

  assert.equal(
    config.hooks["session.idle"][0].prompt,
    "Review the current changes.\nList the important findings.\nPreserve #markers inside the prompt.\n\nInclude the evidence.\n",
  )
  assert.equal(
    config.hooks["session.idle"][1].prompt,
    "Summarize the changes and report any risks.\n\nKeep the answer concise.\n",
  )
  assert.equal(
    config.hooks["session.idle"][2].prompt,
    "Start the report.\n  Keep this indented line separate.\nContinue the report.\n",
  )
})
test("rejects duplicate YAML mapping keys and unsupported block scalar options", () => {
  assert.throws(
    () => parseHooksYaml(`
hooks:
  session.idle:
    - enabled: true
  session.idle:
    - enabled: false
`),
    /Duplicate event key/,
  )
  assert.throws(
    () => parseHooksYaml(`
hooks:
  session.idle:
    - enabled: true
      enabled: false
`),
    /Duplicate hook field/,
  )
  assert.throws(
    () => parseHooksYaml(`
hooks:
  session.idle:
    - enabled: true
      prompt: |-
        This block indicator is outside the supported subset.
`),
    /Unsupported prompt block scalar indicator/,
  )
  assert.throws(
    () => parseHooksYaml(`
hooks:
  session.idle:
    - enabled: true
      prompt: &shared text
`),
    /anchors, aliases, and tags are not supported/,
  )
})
test("disables hooks with no actions and rejects unsupported events or fields", () => {
  const disabled = parseHooksYaml(`
hooks:
  session.idle:
    - enabled: true
      skills: []
`)
  assert.deepEqual(enabledHookEvents(disabled), [])
  assert.throws(
    () => parseHooksYaml("hooks:\n  session.idle:\n    enabled: true\n    skills: [security-review]\n"),
    /must contain a YAML list of hooks/,
  )

  assert.throws(
    () => parseHooksYaml("hooks:\n  tool.execute.before:\n    enabled: true\n"),
    /Unsupported OpenCode V2 session event/,
  )
  assert.throws(
    () => parseHooksYaml("hooks:\n  session.idle:\n    - enabled: true\n      shell: [echo]\n"),
    /Unknown hook field/,
  )
})
