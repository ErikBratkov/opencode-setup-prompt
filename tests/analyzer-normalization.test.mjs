import assert from "node:assert/strict"
import test from "node:test"
import { fileURLToPath } from "node:url"

import { getAnalyzerDatabasePath, normalizeEvent } from "../templates/plugins/analyzer/index.ts"
import { rawEvent } from "./analyzer-helpers.mjs"

test("database location is relative to the installed plugin file", () => {
  const expected = fileURLToPath(
    new URL("../templates/plugins/analyzer/data.sqlite", import.meta.url),
  )
  assert.equal(getAnalyzerDatabasePath(), expected)
})
test("normalization keeps only safe metrics and marks missing values unknown", () => {
  const tool = normalizeEvent(
    rawEvent("session.tool.called", "tool-event", 1_000, {
      sessionID: "session-1",
      assistantMessageID: "message-1",
      id: "call-1",
      input: {
        api_key: "secret-marker",
        path: "/private/source.ts",
      },
      executed: true,
    }),
  )
  assert.ok(tool)
  assert.equal(tool.details.inputBytes > 0, true)
  assert.equal(typeof tool.details.argsFingerprint, "string")
  assert.doesNotMatch(JSON.stringify(tool), /secret-marker|private\/source\.ts/)

  const failure = normalizeEvent(
    rawEvent("session.step.failed", "failed-step", 1_100, {
      sessionID: "session-1",
      assistantMessageID: "message-1",
      error: { type: "provider.error", message: "secret-marker" },
    }),
  )
  assert.ok(failure)
  assert.equal(failure.errorCategory, "provider")
  assert.equal(failure.inputTokens, null)
  assert.equal(failure.outputTokens, null)
  assert.doesNotMatch(JSON.stringify(failure), /secret-marker/)

  const content = normalizeEvent(
    rawEvent("session.message.content.updated", "content-event", 1_200, {
      sessionID: "session-1",
      messageID: "message-1",
      content: [
        { type: "text", text: "secret-marker" },
        {
          type: "tool",
          id: "call-1",
          name: "read",
          state: {
            status: "running",
            input: { path: "secret-marker" },
            metadata: { output: "secret-marker" },
          },
        },
      ],
    }),
  )
  assert.ok(content)
  assert.deepEqual(content.details.tools[0].name, "read")
  assert.doesNotMatch(JSON.stringify(content), /secret-marker/)

  const skill = normalizeEvent(
    rawEvent("session.skill.activated", "skill-event", 1_300, {
      sessionID: "session-1",
      id: "private-skill",
      name: "Private Skill",
      text: "secret-marker",
    }),
  )
  assert.ok(skill)
  assert.doesNotMatch(JSON.stringify(skill), /secret-marker/)
})
