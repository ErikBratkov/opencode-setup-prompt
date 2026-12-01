import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"

import { SUPPORTED_EVENT_TYPES } from "../templates/plugins/hooks/index.ts"

test("plugin config and README remain YAML-only and document OpenCode V2 events", async () => {
  const config = await readFile(new URL("../templates/plugins/hooks/config.ts", import.meta.url), "utf8")
  const index = await readFile(new URL("../templates/plugins/hooks/index.ts", import.meta.url), "utf8")
  const yaml = await readFile(new URL("../templates/plugins/hooks/hooks.yml", import.meta.url), "utf8")
  const readme = await readFile(new URL("../templates/plugins/hooks/README.md", import.meta.url), "utf8")
  const setupPrompt = await readFile(new URL("../opencode-setup-prompt.md", import.meta.url), "utf8")
  const normalizedPrompt = setupPrompt.replace(/\s+/g, " ")
  assert.doesNotMatch(yaml, /^\s*\{/m)
  assert.match(yaml, /^hooks:/m)
  assert.match(readme, /session\.idle/)
  assert.match(readme, /`index\.ts`.*imports the strict YAML parser from\s*`config\.ts`/i)
  assert.match(index, /from "\.\/config\.ts"/)
  assert.match(config, /export function parseHooksYaml/)
  assert.match(readme, /Each event value must be a YAML list/i)
  assert.match(readme, /Entries run sequentially in the order listed/i)
  assert.match(readme, /registered OpenCode command names/i)
  assert.match(readme, /in the session that produced the\s+event/i)
  assert.match(readme, /assistant's response appears there/i)
  assert.match(readme, /prevent recursive hooks/i)
  assert.match(
    readme,
    /For OpenCode 2\.4\.x,\s*a `session\.idle` hook is dispatched from\s*`session\.execution\.succeeded`/i,
  )
  assert.match(readme, /A `prompt` can be the only field/i)
  assert.match(readme, /commands receive empty arguments/i)
  assert.match(readme, /strict YAML subset/i)
  assert.match(readme, /Duplicate event or hook-field\s+keys are errors/i)
  assert.match(readme, /literal `\|` or\s+folded `>` block style/i)
  assert.match(readme, /queued and run in arrival order/i)
  assert.match(readme, /refreshes the available Skills,\s*commands, and agents for each dispatched event/i)
  assert.match(readme, /waiting queue is bounded to 256 events\s+overall and 32 per session/i)
  assert.match(readme, /\|\s*Event\s*\|\s*When it occurs\s*\|/)
  assert.doesNotMatch(readme, /\bstop\b/)
  assert.match(setupPrompt, /Will you use the optional Hooks plugin/)
  assert.match(setupPrompt, /translate human-readable prose in all installed plugin files/i)
  assert.match(normalizedPrompt, /send a prompt as a normal turn in the triggering session/)
  assert.match(normalizedPrompt, /loop prevention for hook-generated turns/)
  assert.match(normalizedPrompt, /On OpenCode 2\.4\.x, `session\.idle` configuration is dispatched on `session\.execution\.succeeded`/)
  assert.match(normalizedPrompt, /no duplicate event or hook-field keys, no anchors\/aliases\/tags, and single-line or `\|`\/`>` prompts/i)
  assert.match(normalizedPrompt, /queues events in order per session, caps concurrent hook processing at four sessions/)
  assert.match(normalizedPrompt, /Refresh Skills, commands, and agents before each dispatched hook event/)
  assert.match(normalizedPrompt, /per-session event queuing\/backpressure, catalog refresh after additions\/removals/)
  assert.match(normalizedPrompt, /\.opencode\/plugins\/hooks\/config\.ts/)
  for (const event of SUPPORTED_EVENT_TYPES) {
    assert.ok(readme.includes(`\`${event}\``), `README documents ${event}`)
  }
})
