import assert from "node:assert/strict"
import { readFile, readdir } from "node:fs/promises"
import test from "node:test"

import { parseDocument } from "yaml"

export function validateSkillFrontmatter(content, skillID) {
  const frontmatter = content.match(
    /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/,
  )
  if (!frontmatter) {
    throw new Error("frontmatter must start at the beginning and close with ---")
  }

  const document = parseDocument(frontmatter[1], { uniqueKeys: true })
  if (document.errors.length > 0) {
    throw new Error(document.errors.map((error) => error.message).join("; "))
  }

  const metadata = document.toJS()
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    throw new Error("frontmatter must be a YAML mapping")
  }
  if (typeof metadata.name !== "string" || !metadata.name.trim()) {
    throw new Error("frontmatter must contain a non-empty string `name`")
  }
  if (metadata.name !== skillID) {
    throw new Error(
      `frontmatter name ${JSON.stringify(metadata.name)} must match directory ID ${JSON.stringify(skillID)}`,
    )
  }
  if (
    typeof metadata.description !== "string" ||
    !metadata.description.trim()
  ) {
    throw new Error("frontmatter must contain a non-empty string `description`")
  }
}

test("all catalog skill frontmatter is valid YAML and matches its directory ID", async () => {
  const skillsRoot = new URL("../templates/skills/", import.meta.url)
  const skillDirectories = await readdir(skillsRoot, { withFileTypes: true })

  for (const entry of skillDirectories.filter((item) => item.isDirectory())) {
    const skillFile = new URL(`${entry.name}/SKILL.md`, skillsRoot)
    const content = await readFile(skillFile, "utf8")
    assert.doesNotThrow(
      () => validateSkillFrontmatter(content, entry.name),
      `${entry.name}/SKILL.md`,
    )
  }
})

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
