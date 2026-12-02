import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"

const prompt = await readFile(
  new URL("../opencode-setup-prompt.md", import.meta.url),
  "utf8",
)

test("optional catalog skill selection supports multiple choices", () => {
  assert.match(prompt, /required.*must not be presented as selectable options/i)
  assert.match(prompt, /enable multi-select \(`multiple: true` or its equivalent\)/i)
  assert.match(prompt, /never use a single-choice menu of skill IDs/i)
  assert.match(prompt, /free-text or comma-separated list/i)
})

test("unknown skill relevance exposes the full optional catalog for selection", () => {
  assert.match(prompt, /mark its fit as unknown, not not applicable/i)
  assert.match(
    prompt,
    /when no optional skill can be confidently recommended.*offer every optional catalog skill as a multi-select choice/i,
  )
})

test("existing skill translation is opt-in and preserves user-owned prose by default", () => {
  const normalizedPrompt = prompt.replace(/\s+/g, " ")
  assert.match(
    normalizedPrompt,
    /preserve all pre-existing skill prose by default.*explicitly named in the current request or selected in Step 1/i,
  )
  assert.match(
    normalizedPrompt,
    /offer a separate multi-select translation choice, including "none"/i,
  )
  assert.match(
    normalizedPrompt,
    /In unattended setup, translate none unless the current request explicitly names the skill/i,
  )
  assert.match(
    normalizedPrompt,
    /In merge mode, preserve user-authored prose unless the user explicitly selected the merged skill for translation/i,
  )
  assert.doesNotMatch(
    normalizedPrompt,
    /all human-readable prose in every skill under `\.opencode\/skills\/` must be in the selected language/i,
  )
})

test("language selection locks all follow-up dialogue to the chosen language", () => {
  const normalizedPrompt = prompt.replace(/\s+/g, " ")
  assert.match(
    normalizedPrompt,
    /The very next response must acknowledge the choice in that language/,
  )
  assert.match(
    normalizedPrompt,
    /translate every human-readable part—including its heading, question text, option labels, option descriptions, confirmation text, and free-text instructions/,
  )
  assert.match(
    normalizedPrompt,
    /Use the question tool only if all user-visible text it displays can follow the selected language/,
  )
  assert.match(
    normalizedPrompt,
    /If it automatically adds an English fallback.*ask the question in a normal message/,
  )
  assert.match(
    normalizedPrompt,
    /Before sending a response or question-tool call, check that every human-readable string shown to the user is in the selected language/,
  )
  assert.match(
    normalizedPrompt,
    /Translate the visible labels and descriptions into the selected language.*keep the canonical mode values `development` and `documentation` unchanged/,
  )
})
