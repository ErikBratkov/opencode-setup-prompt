import assert from "node:assert/strict"
import { access, readdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const skillsRoot = fileURLToPath(new URL("../templates/skills/", import.meta.url))
const skillDirectories = (await readdir(skillsRoot, { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort()

test("every skill template has a unique ID, frontmatter, license, and valid references", async () => {
  const skillIDs = new Set()

  for (const id of skillDirectories) {
    const skillDirectory = join(skillsRoot, id)
    const entrypoint = await readFile(join(skillDirectory, "SKILL.md"), "utf8")
    const frontmatter = entrypoint.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
    assert.ok(frontmatter, `${id}/SKILL.md starts with YAML frontmatter`)
    assert.match(id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, `${id} is lowercase kebab-case`)

    const name = frontmatter[1].match(/^name:\s*([^\r\n]+?)\s*$/m)?.[1]
    assert.equal(name, id, `${id}/SKILL.md name matches its directory`)
    assert.equal(skillIDs.has(name), false, `skill ID ${name} is unique`)
    skillIDs.add(name)

    const description = frontmatter[1].match(
      /^description:\s*(?:"([^"]*)"|'([^']*)'|([^\r\n]+))\s*$/m,
    )
    assert.ok(
      (description?.[1] ?? description?.[2] ?? description?.[3] ?? "").trim(),
      `${id}/SKILL.md has a non-empty description`,
    )

    const license = await readFile(join(skillDirectory, "LICENSE"), "utf8")
    assert.match(license, /^MIT License\n/, `${id} includes its MIT license`)

    const references = new Set()
    for (const match of entrypoint.matchAll(/^\s*-\s+`([^`]+\.md)`\s*[—-]/gm)) {
      references.add(match[1])
    }
    for (const match of entrypoint.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
      const target = match[1].split(/[?#]/, 1)[0]
      if (target && !/^[a-z][a-z\d+.-]*:/i.test(target) && !target.startsWith("/")) {
        references.add(target)
      }
    }
    for (const reference of references) {
      await access(join(skillDirectory, reference)).catch((error) => {
        assert.fail(`${id}/SKILL.md references missing file ${reference}: ${error.message}`)
      })
    }
  }
})

test("Flutter and Vue 3 skill templates contain no external links", async () => {
  for (const id of ["flutter-skills", "vue3-skills"]) {
    const skillDirectory = join(skillsRoot, id)
    const files = await readdir(skillDirectory, { withFileTypes: true })
    for (const file of files) {
      if (!file.isFile() || !file.name.endsWith(".md")) continue
      const content = await readFile(join(skillDirectory, file.name), "utf8")
      assert.doesNotMatch(content, /https?:\/\/|www\./i, `${id}/${file.name}`)
    }
  }
})

test("commit-review and review-fixes share the review file location and markers", async () => {
  const [review, fixes] = await Promise.all(
    ["commit-review", "review-fixes"].map((id) => readFile(join(skillsRoot, id, "SKILL.md"), "utf8")),
  )
  const pathRule = (content) => content.split("\n").filter((line) => /^(SHA|REPO|DIR)=/.test(line))
  assert.equal(pathRule(review).length, 3, "commit-review defines SHA, REPO, and DIR once")
  assert.deepEqual(pathRule(fixes), pathRule(review), "both skills use the same review directory")

  const search = (content) => content.split("\n").filter((line) => line.startsWith('if [ -d "$DIR" ]'))
  assert.equal(search(review).length, 1, "commit-review has one review file search")
  assert.deepEqual(search(fixes), search(review), "both skills search for review files the same way")
  assert.match(search(review)[0], /-name "\$SHA-\*\.md"/, "the search matches files named after the commit")

  assert.match(review, /^FILE="\$DIR\/\$SHA-[^"]*\.md"$/m, "commit-review names files $SHA-<time>.md")
  assert.match(review, /`\*\.done\.md`/, "commit-review recognizes processed files by .done.md")
  assert.match(fixes, /\$\{FILE%\.md\}\.done\.md/, "review-fixes marks processed files with .done.md")

  assert.match(review, /^## Unlikely scenarios$/m, "commit-review writes an Unlikely scenarios section")
  assert.match(fixes, /"Unlikely scenarios"/, "review-fixes recognizes the Unlikely scenarios section")
})
