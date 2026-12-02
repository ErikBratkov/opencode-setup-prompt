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

test("setup always creates shared rules and documentation skeletons", () => {
  const normalizedPrompt = prompt.replace(/\s+/g, " ")
  assert.match(
    normalizedPrompt,
    /\.opencode\/AGENTS\.md` is required in every setup.*including an empty repository and documentation-only mode/i,
  )
  assert.match(
    normalizedPrompt,
    /If Step 0 found an empty documentation set, use the chosen root as the canonical source and create the standard documentation structure there, regardless of whether option \(a\), \(b\), or \(c\) was selected/i,
  )
  assert.match(
    normalizedPrompt,
    /Ensure every required documentation directory that is empty after setup contains `\.gitkeep`/,
  )
  assert.match(
    normalizedPrompt,
    /planned application or docs-site scaffold does not defer these documentation folders/i,
  )
  assert.match(
    normalizedPrompt,
    /If the catalog lacks `security-review` or `technical-writing`.*still create the mandatory `\.opencode\/AGENTS\.md` and selected documentation skeleton/i,
  )
  assert.match(
    normalizedPrompt,
    /`.opencode\/AGENTS\.md` records the chosen canonical local documentation root.*every required directory that is empty has `.gitkeep`/i,
  )
  assert.match(
    normalizedPrompt,
    /Separately verify that `.opencode\/AGENTS\.md`, the chosen documentation root, and the standard documentation directories were created/i,
  )
})

test("AGENTS.md rules are rechecked dynamically and nearest scope takes precedence", () => {
  const normalizedPrompt = prompt.replace(/\s+/g, " ")
  assert.match(
    normalizedPrompt,
    /record the root file as present or absent at inventory time/i,
  )
  assert.match(
    normalizedPrompt,
    /Before any operation on files in a directory, recheck every `AGENTS\.md` from the project root through that directory/i,
  )
  assert.match(
    normalizedPrompt,
    /If an instruction file appears or changes while work is in progress, pause work in its scope and reread it before continuing/i,
  )
  assert.match(
    normalizedPrompt,
    /for conflicts within a nested file's scope, follow the closest applicable file/i,
  )
  assert.match(
    normalizedPrompt,
    /Never let a nested rule weaken system\/user instructions, safety requirements, or native permissions and hard-deny policies/i,
  )
  assert.match(
    normalizedPrompt,
    /Verify that `.opencode\/AGENTS\.md` requires discovery of the project-root and all applicable nested `AGENTS\.md` files/i,
  )
})

test("update mode reconciles existing template-derived setup files", () => {
  const normalizedPrompt = prompt.replace(/\s+/g, " ")
  assert.match(
    normalizedPrompt,
    /Every update run reconciles existing files with the current source.*Do not treat file existence as proof that a file is current/i,
  )
  assert.match(
    normalizedPrompt,
    /Refresh `.opencode\/AGENTS\.md`, generated core-agent template content, and generated permission structure to the current rules while preserving project facts, `## Project rules`, custom `model`\/frontmatter fields/i,
  )
  assert.match(
    normalizedPrompt,
    /In interactive mode, present the complete update plan and get the Step 2\/Step 1 confirmation before writing/i,
  )
  assert.match(
    normalizedPrompt,
    /honor any explicit "keep" choice and do not refresh that file/i,
  )
  assert.match(
    normalizedPrompt,
    /carry forward the previously installed optional catalog-skill set by default/i,
  )
  assert.match(
    normalizedPrompt,
    /mark the previously installed optional catalog Skills as the recommended multi-select choices and carry them forward if the user gives no new selection/i,
  )
  assert.match(
    normalizedPrompt,
    /An explicit "none" means add no optional Skills; it does not uninstall existing ones/i,
  )
  assert.match(
    normalizedPrompt,
    /refresh previously installed required and carried-forward optional catalog Skills from the current source when their catalog-derived core and supporting files are demonstrably unedited/i,
  )
  assert.match(
    normalizedPrompt,
    /For an already-installed Analyzer or Hooks component, preserve the opt-in state and compare every component file to the current source/i,
  )
  assert.match(
    normalizedPrompt,
    /Do not claim "already up to date" while a managed file is stale or an update was skipped/i,
  )
})
