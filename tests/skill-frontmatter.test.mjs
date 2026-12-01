import assert from "node:assert/strict"
import test from "node:test"

import { validateSkillFrontmatter } from "../scripts/validate-skill-frontmatter.mjs"

test("accepts valid YAML frontmatter with nested metadata", () => {
  assert.doesNotThrow(() =>
    validateSkillFrontmatter(
      `---
name: demo
description: "Use this skill when validating frontmatter."
metadata:
  category: tests
---
# Demo
`,
      "demo",
    ),
  )
})

test("rejects malformed YAML", () => {
  assert.throws(
    () =>
      validateSkillFrontmatter(
        `---
name: demo
description: [unfinished
---
`,
        "demo",
      ),
    /Flow sequence|Unexpected|Missing|YAML/i,
  )
})

test("rejects duplicate YAML keys", () => {
  assert.throws(
    () =>
      validateSkillFrontmatter(
        `---
name: demo
name: another
description: "A skill."
---
`,
        "demo",
      ),
    /unique|duplicate/i,
  )
})

test("rejects missing frontmatter delimiters", () => {
  assert.throws(
    () => validateSkillFrontmatter("# Demo\n", "demo"),
    /frontmatter must start at the beginning/,
  )
})

test("requires the frontmatter name to match the directory ID", () => {
  assert.throws(
    () =>
      validateSkillFrontmatter(
        `---
name: another
description: "A skill."
---
`,
        "demo",
      ),
    /must match directory ID/,
  )
})

test("requires a non-empty description", () => {
  assert.throws(
    () =>
      validateSkillFrontmatter(
        `---
name: demo
description: ""
---
`,
        "demo",
      ),
    /non-empty string `description`/,
  )
})
