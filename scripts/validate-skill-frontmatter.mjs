import { readFile } from "node:fs/promises"
import { basename, dirname, resolve } from "node:path"
import { pathToFileURL } from "node:url"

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

async function main(filenames) {
  let failures = 0
  for (const filename of filenames) {
    try {
      const content = await readFile(filename, "utf8")
      validateSkillFrontmatter(content, basename(dirname(filename)))
    } catch (error) {
      console.error(`${filename}: ${error.message}`)
      failures += 1
    }
  }
  return failures === 0 ? 0 : 1
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  process.exitCode = await main(process.argv.slice(2))
}
