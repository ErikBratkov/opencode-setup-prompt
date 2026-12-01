import assert from "node:assert/strict"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

import { captureConfigSnapshot } from "../templates/plugins/analyzer/index.ts"
import { memoryStore, PROJECT_ID } from "./analyzer-helpers.mjs"

test("configuration snapshots store safe metadata and fingerprints only", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "analyzer-config-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  await mkdir(join(directory, ".opencode", "agents"), { recursive: true })
  await mkdir(join(directory, ".opencode", "skills", "private-skill"), { recursive: true })
  await mkdir(join(directory, ".opencode", "plugins", "hooks"), { recursive: true })
  await writeFile(
    join(directory, ".opencode", "opencode.jsonc"),
    `{
      // Public model selection and context settings are safe to summarize.
      "apiKey": "database-secret-marker",
      "default_agent": "tech-lead",
      "model": "local/coder#high",
      "compaction": {
        "auto": true,
        "buffer": "15%",
        "keep": { "tokens": 15000, },
      },
      "permissions": [
        { "action": "shell", "resource": "secret-command-marker", "effect": "ask", },
      ],
      "providers": {
        "local": {
          "settings": { "apiKey": "provider-secret-marker", "temperature": 0.3 },
          "models": {
            "coder": {
              "limit": { "context": 32000, "output": 8000 },
              "settings": { "apiKey": "model-secret-marker", "reasoningEffort": "high" },
            },
          },
        },
      },
      "mcp": {
        "servers": {
          "private-mcp": {
            "type": "remote",
            "url": "https://private.example",
            "headers": { "Authorization": "mcp-secret-marker" },
          },
        },
      },
      "plugins": ["private-plugin-source"],
      "skills": ["https://private-skill.example"],
      "instructions": ["private-instruction-path"],
    }`,
  )
  await writeFile(
    join(directory, ".opencode", "agents", "developer.md"),
    "instruction-secret-marker",
  )
  const hooksConfigPath = join(directory, ".opencode", "plugins", "hooks", "hooks.yml")
  await writeFile(
    hooksConfigPath,
    `hooks:\n  session.idle:\n    - enabled: true\n      prompt: "hooks-prompt-secret-marker"\n`,
  )

  const context = {
    app: { version: "2.4.0" },
    agent: {
      list: async () => ({
        data: [{
          id: "developer",
          mode: "subagent",
          system: "instruction-secret-marker",
          permissions: [{ action: "read", resource: "private-path-marker", effect: "allow" }],
        }],
      }),
    },
    model: {
      list: async () => ({
        data: [{
          id: "coder",
          providerID: "local",
          limit: { context: 32_000, output: 8_000 },
          settings: { apiKey: "model-secret-marker", temperature: 0.2 },
        }],
      }),
      default: async () => ({ data: { id: "coder", providerID: "local" } }),
    },
    skill: {
      list: async () => ({
        data: [{
          id: "private-skill",
          content: "skill-secret-marker",
        }],
      }),
    },
    mcp: {
      list: async () => ({
        data: [{
          name: "private-mcp",
          status: { status: "connected", token: "mcp-secret-marker" },
          url: "https://private.example",
        }],
      }),
    },
    plugin: {
      list: async () => ({
        data: [{
          id: "private-plugin",
          state: { status: "active" },
          source: "private-source-marker",
        }],
      }),
    },
  }

  const snapshot = await captureConfigSnapshot(context, PROJECT_ID, directory)
  const output = JSON.stringify(snapshot)
  assert.match(output, /local/)
  assert.match(output, /32000/)
  assert.match(output, /temperature/)
  assert.match(output, /0\.2/)
  assert.match(output, /private-mcp/)
  assert.doesNotMatch(
    output,
    /database-secret-marker|instruction-secret-marker|private-path-marker|model-secret-marker|skill-secret-marker|mcp-secret-marker|private\.example|private-source-marker|hooks-prompt-secret-marker/,
  )
  assert.ok(snapshot.files.some((file) => file.path === ".opencode/opencode.jsonc"))
  const hooksFile = snapshot.files.find((file) => file.path === ".opencode/plugins/hooks/hooks.yml")
  assert.ok(hooksFile)
  assert.ok(snapshot.files.every((file) => /^[a-f0-9]{64}$/.test(file.hash)))
  const configFile = snapshot.files.find((file) => file.path === ".opencode/opencode.jsonc")
  assert.equal(configFile.settings.defaultAgent, "tech-lead")
  assert.equal(configFile.settings.model.id, "coder")
  assert.equal(configFile.settings.model.variant, "high")
  assert.equal(configFile.settings.compaction.keepTokens, 15000)
  assert.equal(configFile.settings.permissions.actionEffects["shell:ask"], 1)
  assert.equal(configFile.settings.providerModels[0].generation.temperature, 0.3)

  const { db, store } = memoryStore(t, () => Date.now())
  const id = store.recordConfig(snapshot)
  assert.equal(store.recordConfig(snapshot), id)
  const detail = store.details({
    kind: "config",
    id: String(id),
    from: 0,
    to: Date.now(),
  })
  assert.equal(detail.versions.length, 1)
  assert.doesNotMatch(
    JSON.stringify(detail),
    /database-secret-marker|provider-secret-marker|model-secret-marker|secret-command-marker|mcp-secret-marker|private\.example|private-plugin-source|private-skill\.example|private-instruction-path/,
  )
  const saved = db.prepare("SELECT * FROM config_versions").all()
  assert.doesNotMatch(
    JSON.stringify(saved),
    /database-secret-marker|provider-secret-marker|model-secret-marker|secret-command-marker|mcp-secret-marker|private\.example|private-plugin-source|private-skill\.example|private-instruction-path|instruction-secret-marker|hooks-prompt-secret-marker/,
  )

  await writeFile(
    hooksConfigPath,
    `hooks:\n  session.idle:\n    - enabled: true\n      prompt: "a different private prompt"\n`,
  )
  const changedHooksSnapshot = await captureConfigSnapshot(context, PROJECT_ID, directory)
  const changedHooksFile = changedHooksSnapshot.files.find(
    (file) => file.path === ".opencode/plugins/hooks/hooks.yml",
  )
  assert.ok(changedHooksFile)
  assert.notEqual(changedHooksFile.hash, hooksFile.hash)
  assert.notEqual(changedHooksSnapshot.fingerprint, snapshot.fingerprint)
  assert.doesNotMatch(JSON.stringify(changedHooksSnapshot), /a different private prompt/)
})
