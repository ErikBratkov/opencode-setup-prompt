import { createHash } from "node:crypto"
import { mkdir, readdir, readFile } from "node:fs/promises"
import { dirname, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

import {
  ANALYZER_ID,
  boolValue,
  hashText,
  integerValue,
  jsonString,
  modelReference,
  record,
  stringValue,
} from "./shared.ts"
import type {
  AnalyzerDiagnostics,
  JsonRecord,
  SafeConfigSnapshot,
  SqlDatabase,
  SqlRow,
} from "./shared.ts"
import { EVENT_TYPES, errorCategory, normalizeEvent } from "./events.ts"
import {
  createAnalyzerStore,
  normalizeAnalyzerFilters,
  safeAgentRunRow,
  safeEventRow,
  safeModelRequestRow,
  safeSessionRow,
  safeToolCallRow,
} from "./store.ts"
import type { AnalyzerStore } from "./store.ts"

export { argumentFingerprint, normalizeEvent } from "./events.ts"
export { createAnalyzerStore, normalizeAnalyzerFilters } from "./store.ts"

const DATABASE_URL = new URL("./data.sqlite", import.meta.url)
const BUSY_TIMEOUT_MS = 500
const MAX_QUEUE_SIZE = 500
const DAY_MS = 24 * 60 * 60 * 1000
const MAX_CONFIG_FILES = 250
const MAX_CONFIG_FILE_BYTES = 256 * 1024
const SKIP_CONFIG_SCAN_DIRECTORIES = new Set([
  ".cache",
  ".git",
  ".gradle",
  ".idea",
  ".mypy_cache",
  ".next",
  ".pytest_cache",
  ".ruff_cache",
  ".turbo",
  ".venv",
  "build",
  "coverage",
  "dist",
  "node_modules",
  "target",
  "vendor",
])



interface ToolDefinition {
  name: string
  description: string
  input: JsonRecord
  options: { namespace: string; codemode: false }
  execute(
    input: unknown,
    context: { agent?: string; sessionID?: string },
  ): Promise<{ content: string }>
}

interface ToolEditor {
  namespace(input: { name: string; description: string }): void
  add(tool: ToolDefinition): void
}

interface AnalyzerPluginContext {
  app?: { version?: string }
  location: {
    directory?: string
    project?: { id?: string; directory?: string; canonical?: string }
  }
  agent: { list(): Promise<unknown> }
  event: {
    subscribe(input: { types: readonly string[]; signal: AbortSignal }): AsyncIterable<unknown>
  }
  mcp: { list(): Promise<unknown> }
  model: { list(): Promise<unknown>; default(): Promise<unknown> }
  plugin: { list(): Promise<unknown> }
  skill: { list(): Promise<unknown> }
  tool: { transform(callback: (editor: ToolEditor) => void): Promise<unknown> }
}

export function getAnalyzerDatabasePath(): string {
  return fileURLToPath(DATABASE_URL)
}

async function openPersistentDatabase(): Promise<{
  db: SqlDatabase
  walEnabled: boolean
}> {
  const path = getAnalyzerDatabasePath()
  await mkdir(dirname(path), { recursive: true })
  const sqlite = (await import("bun:sqlite")) as {
    Database: new (
      path: string,
      options?: { create?: boolean; readwrite?: boolean; strict?: boolean },
    ) => SqlDatabase
  }
  const db = new sqlite.Database(path, {
    create: true,
    readwrite: true,
    strict: true,
  })
  db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`)
  db.exec("PRAGMA foreign_keys = ON")
  db.exec("PRAGMA auto_vacuum = INCREMENTAL")
  db.exec("PRAGMA journal_size_limit = 16777216")
  let walEnabled = false
  try {
    const result = db.prepare("PRAGMA journal_mode = WAL").get()
    walEnabled = stringValue(result?.journal_mode)?.toLowerCase() === "wal"
  } catch {
    walEnabled = false
  }
  return { db, walEnabled }
}

function responseData(value: unknown): unknown {
  const source = record(value)
  return Object.prototype.hasOwnProperty.call(source, "data") ? source.data : value
}

function responseArray(value: unknown): JsonRecord[] {
  const data = responseData(value)
  return Array.isArray(data) ? data.map(record) : []
}

async function safeCall<T>(operation: () => Promise<T>): Promise<T | null> {
  try {
    return await operation()
  } catch {
    return null
  }
}

function relativeSafePath(root: string, path: string): string | null {
  const fullPath = resolve(path)
  const rel = relative(root, fullPath)
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || resolve(root, rel) !== fullPath) {
    return null
  }
  return rel.split(sep).join("/")
}

async function collectConfigFiles(root: string): Promise<
  Array<{ path: string; hash: string; bytes: number; settings?: JsonRecord }>
> {
  const paths = new Set<string>([
    "AGENTS.md",
    "opencode.json",
    "opencode.jsonc",
    ".opencode/AGENTS.md",
    ".opencode/opencode.json",
    ".opencode/opencode.jsonc",
    ".opencode/plugins/analyzer/index.ts",
    ".opencode/plugins/analyzer/events.ts",
    ".opencode/plugins/analyzer/shared.ts",
    ".opencode/plugins/analyzer/store.ts",
    ".opencode/plugins/hooks/index.ts",
    ".opencode/plugins/hooks/config.ts",
    ".opencode/plugins/hooks/hooks.yml",
  ])
  let visitedDirectories = 0

  async function visit(directory: string, depth: number): Promise<void> {
    if (
      depth > 8 ||
      paths.size >= MAX_CONFIG_FILES ||
      visitedDirectories >= 2000
    ) {
      return
    }
    visitedDirectories += 1
    let entries: Awaited<ReturnType<typeof readdir>>
    try {
      entries = await readdir(directory, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (paths.size >= MAX_CONFIG_FILES) return
      const fullPath = resolve(directory, entry.name)
      if (entry.isDirectory()) {
        if (SKIP_CONFIG_SCAN_DIRECTORIES.has(entry.name)) continue
        await visit(fullPath, depth + 1)
        continue
      }
      if (!entry.isFile()) continue
      if (entry.name === "AGENTS.md") {
        const safe = relativeSafePath(root, fullPath)
        if (safe) paths.add(safe)
      }
      if (entry.name === "opencode.json" || entry.name === "opencode.jsonc") {
        const safe = relativeSafePath(root, fullPath)
        if (safe) paths.add(safe)
      }
      if (
        directory.includes(`${sep}.opencode${sep}agents`) &&
        entry.name.endsWith(".md")
      ) {
        const safe = relativeSafePath(root, fullPath)
        if (safe) paths.add(safe)
      }
      if (
        directory.includes(`${sep}.opencode${sep}skills`) &&
        entry.name.endsWith(".md")
      ) {
        const safe = relativeSafePath(root, fullPath)
        if (safe) paths.add(safe)
      }
      if (
        directory.endsWith(`${sep}.opencode${sep}plugins${sep}analyzer`) &&
        entry.name.endsWith(".ts")
      ) {
        const safe = relativeSafePath(root, fullPath)
        if (safe) paths.add(safe)
      }
      if (
        directory.endsWith(`${sep}.opencode${sep}plugins${sep}hooks`) &&
        ["index.ts", "config.ts"].includes(entry.name)
      ) {
        const safe = relativeSafePath(root, fullPath)
        if (safe) paths.add(safe)
      }
      if (
        directory.endsWith(`${sep}.opencode${sep}plugins${sep}hooks`) &&
        entry.name === "hooks.yml"
      ) {
        const safe = relativeSafePath(root, fullPath)
        if (safe) paths.add(safe)
      }
    }
  }

  await visit(resolve(root), 0)

  const result: Array<{
    path: string
    hash: string
    bytes: number
    settings?: JsonRecord
  }> = []
  for (const candidate of [...paths].slice(0, MAX_CONFIG_FILES).sort()) {
    const fullPath = resolve(root, candidate)
    try {
      const content = await readFile(fullPath)
      if (content.byteLength > MAX_CONFIG_FILE_BYTES) continue
      result.push({
        path: candidate,
        hash: createHash("sha256").update(content).digest("hex"),
        bytes: content.byteLength,
        ...(candidate === "opencode.json" ||
        candidate === "opencode.jsonc" ||
        candidate.endsWith("/opencode.json") ||
        candidate.endsWith("/opencode.jsonc")
          ? { settings: safeConfigFileSummary(content.toString("utf8")) }
          : {}),
      })
    } catch {
      continue
    }
  }
  return result
}

function safeModelSummary(model: JsonRecord): JsonRecord {
  const limit = record(model.limit)
  const capabilities = record(model.capabilities)
  return {
    provider: stringValue(model.providerID),
    id: stringValue(model.id),
    contextLimit: integerValue(limit.context),
    outputLimit: integerValue(limit.output),
    supportsTools: typeof capabilities.tools === "boolean" ? capabilities.tools : null,
    generation: safeGenerationSettings(model.settings, model.body),
  }
}

function safeGenerationSettings(...sources: unknown[]): JsonRecord {
  const numbers = [
    "temperature",
    "topP",
    "topK",
    "frequencyPenalty",
    "presencePenalty",
    "maxTokens",
    "seed",
    "reasoningBudget",
    "reasoningBudgetTokens",
  ]
  const enums: Record<string, readonly string[]> = {
    reasoningEffort: ["none", "minimal", "low", "medium", "high", "max"],
    reasoningSummary: ["auto", "concise", "detailed", "none"],
    verbosity: ["low", "medium", "high"],
    serviceTier: ["auto", "default", "flex", "priority", "scale"],
  }
  const result: JsonRecord = {}
  for (const source of sources) {
    const settings = record(source)
    for (const key of numbers) {
      const value = settings[key]
      if (typeof value === "number" && Number.isFinite(value)) {
        result[key] = value
      }
    }
    for (const [key, allowed] of Object.entries(enums)) {
      const value = settings[key]
      if (typeof value === "string" && allowed.includes(value)) result[key] = value
    }
  }
  return result
}

function stripJsonComments(source: string): string {
  let result = ""
  let quoted = false
  let escaped = false
  let lineComment = false
  let blockComment = false
  for (let index = 0; index < source.length; index += 1) {
    const current = source[index]
    const next = source[index + 1]
    if (lineComment) {
      if (current === "\n") {
        result += "\n"
        lineComment = false
      } else {
        result += " "
      }
      continue
    }
    if (blockComment) {
      if (current === "*" && next === "/") {
        result += "  "
        index += 1
        blockComment = false
      } else {
        result += current === "\n" ? "\n" : " "
      }
      continue
    }
    if (quoted) {
      result += current
      if (escaped) escaped = false
      else if (current === "\\") escaped = true
      else if (current === '"') quoted = false
      continue
    }
    if (current === '"') {
      quoted = true
      result += current
    } else if (current === "/" && next === "/") {
      result += "  "
      index += 1
      lineComment = true
    } else if (current === "/" && next === "*") {
      result += "  "
      index += 1
      blockComment = true
    } else {
      result += current
    }
  }
  return result
}

function parseJsonc(source: string): JsonRecord | null {
  const uncommented = stripJsonComments(source)
  let result = ""
  let quoted = false
  let escaped = false
  for (let index = 0; index < uncommented.length; index += 1) {
    const current = uncommented[index]
    if (quoted) {
      result += current
      if (escaped) escaped = false
      else if (current === "\\") escaped = true
      else if (current === '"') quoted = false
      continue
    }
    if (current === '"') {
      quoted = true
      result += current
      continue
    }
    if (current === ",") {
      let next = index + 1
      while (next < uncommented.length && /\s/.test(uncommented[next])) next += 1
      result += next < uncommented.length && /[}\]]/.test(uncommented[next])
        ? " "
        : current
      continue
    }
    result += current
  }
  try {
    return record(JSON.parse(result))
  } catch {
    return null
  }
}

function configModelSummary(value: unknown): JsonRecord | null {
  if (typeof value === "string") {
    const [selector, variant] = value.split("#", 2)
    const separator = selector.indexOf("/")
    if (separator < 1 || separator >= selector.length - 1) return null
    return {
      provider: selector.slice(0, separator),
      id: selector.slice(separator + 1),
      variant: variant ?? null,
    }
  }
  const model = modelReference(value)
  return model.provider && model.model
    ? { provider: model.provider, id: model.model, variant: model.variant }
    : null
}

function permissionSummary(value: unknown): JsonRecord {
  const permissions = Array.isArray(value) ? value : []
  const actionEffects: Record<string, number> = {}
  for (const permission of permissions) {
    const rule = record(permission)
    const action = stringValue(rule.action, 80)
    const effect = stringValue(rule.effect, 20)
    if (!action || !effect) continue
    const key = `${action}:${effect}`
    actionEffects[key] = (actionEffects[key] ?? 0) + 1
  }
  return { ruleCount: permissions.length, actionEffects }
}

function safeConfigFileSummary(source: string): JsonRecord {
  const config = parseJsonc(source)
  if (!config) return { parseStatus: "unavailable" }
  const compaction = record(config.compaction)
  const keep = record(compaction.keep)
  const buffer = compaction.buffer
  const safeBuffer =
    typeof buffer === "number" && Number.isFinite(buffer)
      ? buffer
      : typeof buffer === "string" &&
          /^(?:\d+(?:\.\d+)?%?|\d+(?:\.\d+)?\s?(?:ms|s|m|h|d))$/i.test(buffer)
        ? buffer
        : null
  const providerModels: JsonRecord[] = []
  const providers = record(config.providers)
  let providerModelsTruncated = Object.keys(providers).length > 100
  for (const [providerId, providerValue] of Object.entries(providers).slice(0, 100)) {
    const provider = record(providerValue)
    const models = record(provider.models)
    const entries = Object.entries(models)
    if (entries.length > 100) providerModelsTruncated = true
    for (const [modelId, modelValue] of entries.slice(0, 100)) {
      const model = record(modelValue)
      const limit = record(model.limit)
      providerModels.push({
        provider: providerId.slice(0, 100),
        id: stringValue(model.id ?? modelId, 120),
        contextLimit: integerValue(limit.context),
        outputLimit: integerValue(limit.output),
        generation: safeGenerationSettings(
          provider.settings,
          model.settings,
          model.body,
        ),
      })
    }
  }
  const agents: JsonRecord[] = []
  const agentEntries = Object.entries(record(config.agents))
  for (const [agentId, agentValue] of agentEntries.slice(0, 100)) {
    const agent = record(agentValue)
    const request = record(agent.request)
    agents.push({
      id: agentId.slice(0, 100),
      mode: stringValue(agent.mode, 20),
      model: configModelSummary(agent.model),
      steps: integerValue(agent.steps),
      generation: safeGenerationSettings(request, request.body),
      permissions: permissionSummary(agent.permissions),
    })
  }
  const mcpServerNames = Object.keys(record(record(config.mcp).servers))
    .slice(0, 100)
    .map((name) => name.slice(0, 100))
    .sort()
  const instructions = config.instructions
  const instructionSourceCount = Array.isArray(instructions)
    ? instructions.length
    : typeof instructions === "string"
      ? 1
      : 0
  return {
    parseStatus: "parsed",
    defaultAgent: stringValue(config.default_agent, 100),
    model: configModelSummary(config.model),
    compaction: {
      auto: typeof compaction.auto === "boolean" ? compaction.auto : null,
      buffer: safeBuffer,
      keepTokens: integerValue(keep.tokens),
    },
    permissions: permissionSummary(config.permissions),
    agents,
    agentsTruncated: agentEntries.length > agents.length,
    providerModels: providerModels.slice(0, 200),
    providerModelsTruncated:
      providerModelsTruncated || providerModels.length > 200,
    mcpServerNames,
    mcpServerNamesTruncated:
      Object.keys(record(record(config.mcp).servers)).length > mcpServerNames.length,
    pluginCount: Array.isArray(config.plugins) ? config.plugins.length : null,
    skillSourceCount: Array.isArray(config.skills) ? config.skills.length : null,
    instructionSourceCount,
  }
}

function safeAgentSummary(agent: JsonRecord): JsonRecord {
  const permissions = Array.isArray(agent.permissions) ? agent.permissions : []
  const request = record(agent.request)
  const counts: Record<string, number> = {}
  for (const permission of permissions) {
    const action = stringValue(record(permission).action, 60)
    if (action) counts[action] = (counts[action] ?? 0) + 1
  }
  return {
    id: stringValue(agent.id),
    mode: stringValue(agent.mode, 20),
    model: safeModelSummary(record(agent.model)),
    steps: integerValue(agent.steps),
    generation: safeGenerationSettings(request, request.body),
    permissionRuleCount: permissions.length,
    permissionActionCounts: counts,
  }
}

export async function captureConfigSnapshot(
  ctx: AnalyzerPluginContext,
  projectId: string,
  projectRoot: string,
): Promise<SafeConfigSnapshot> {
  const [agentsResult, modelsResult, defaultResult, skillsResult, mcpResult, pluginsResult] =
    await Promise.all([
      safeCall(() => ctx.agent.list()),
      safeCall(() => ctx.model.list()),
      safeCall(() => ctx.model.default()),
      safeCall(() => ctx.skill.list()),
      safeCall(() => ctx.mcp.list()),
      safeCall(() => ctx.plugin.list()),
    ])
  const agents = responseArray(agentsResult)
  const models = responseArray(modelsResult)
  const skills = responseArray(skillsResult)
  const mcp = responseArray(mcpResult)
  const plugins = responseArray(pluginsResult)
  const defaultModel = record(responseData(defaultResult))
  const safeAgents = agents
    .map(safeAgentSummary)
    .filter((item) => item.id !== null)
    .sort((left, right) => String(left.id).localeCompare(String(right.id)))
    .slice(0, 100)
  const safeModels = models
    .map(safeModelSummary)
    .filter((item) => item.id !== null)
    .sort((left, right) =>
      `${left.provider}/${left.id}`.localeCompare(`${right.provider}/${right.id}`),
    )
    .slice(0, 200)
  const safeSkills = skills
    .map((skill) => stringValue(skill.id, 100))
    .filter((item): item is string => item !== null)
    .sort()
    .slice(0, 200)
  const safeMcp = mcp
    .map((server) => ({
      name: stringValue(server.name, 100),
      status: stringValue(record(server.status).status ?? server.status, 40),
    }))
    .filter((item) => item.name !== null)
    .sort((left, right) => String(left.name).localeCompare(String(right.name)))
    .slice(0, 100)
  const safePlugins = plugins
    .map((plugin) => ({
      id: stringValue(plugin.id, 120),
      status: stringValue(record(plugin.state).status, 40),
    }))
    .filter((item) => item.id !== null)
    .sort((left, right) => String(left.id).localeCompare(String(right.id)))
    .slice(0, 100)
  const agentFingerprints = agents
    .map((agent) => ({
      id: stringValue(agent.id, 100),
      instructions: hashText(stringValue(agent.system, 200_000) ?? ""),
      permissions: hashText(jsonString(agent.permissions ?? [])),
    }))
    .filter((item) => item.id !== null)
    .sort((left, right) => String(left.id).localeCompare(String(right.id)))
    .slice(0, 100)
  const skillFingerprints = skills
    .map((skill) => ({
      id: stringValue(skill.id, 100),
      content: hashText(stringValue(skill.content, 200_000) ?? ""),
    }))
    .filter((item) => item.id !== null)
    .sort((left, right) => String(left.id).localeCompare(String(right.id)))
    .slice(0, 200)
  const files = await collectConfigFiles(projectRoot)
  const summary: JsonRecord = {
    projectId,
    openCodeVersion: stringValue(ctx.app?.version, 80),
    defaultModel: {
      provider: stringValue(defaultModel.providerID),
      id: stringValue(defaultModel.id),
      variant: stringValue(defaultModel.variant),
    },
    models: safeModels,
    agents: safeAgents,
    skills: safeSkills,
    mcp: safeMcp,
    plugins: safePlugins,
    inventoryTruncated: {
      agents: agents.length > safeAgents.length,
      models: models.length > safeModels.length,
      skills: skills.length > safeSkills.length,
      mcp: mcp.length > safeMcp.length,
      plugins: plugins.length > safePlugins.length,
      agentFingerprints: agents.length > agentFingerprints.length,
      skillFingerprints: skills.length > skillFingerprints.length,
      files: files.length >= MAX_CONFIG_FILES,
    },
    instructionFingerprints: agentFingerprints,
    skillFingerprints,
  }
  const fingerprint = hashText(jsonString({ summary, files }))
  return {
    capturedAt: Date.now(),
    fingerprint,
    version: stringValue(ctx.app?.version, 80),
    summary,
    files,
  }
}

function pathIsWithin(root: string, path: string): boolean {
  const rel = relative(resolve(root), resolve(path))
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`))
}

function isRelevantConfigPath(root: string, path: string): boolean {
  const safe = relativeSafePath(root, path)
  if (!safe) return false
  return (
    safe === "AGENTS.md" ||
    safe.endsWith("/AGENTS.md") ||
    safe === "opencode.json" ||
    safe === "opencode.jsonc" ||
    safe.endsWith("/opencode.json") ||
    safe.endsWith("/opencode.jsonc") ||
    safe === ".opencode/AGENTS.md" ||
    safe === ".opencode/opencode.json" ||
    safe === ".opencode/opencode.jsonc" ||
      safe.startsWith(".opencode/agents/") ||
      safe.startsWith(".opencode/skills/") ||
      safe.startsWith(".opencode/plugins/analyzer/") ||
      safe === ".opencode/plugins/hooks/index.ts" ||
      safe === ".opencode/plugins/hooks/config.ts" ||
      safe === ".opencode/plugins/hooks/hooks.yml"
  )
}

function eventInProject(
  value: unknown,
  projectId: string,
  projectRoots: readonly string[],
): boolean {
  const source = record(value)
  const data = record(source.data)
  const eventProjectId = stringValue(data.projectID)
  if (eventProjectId) return eventProjectId === projectId
  const location = stringValue(record(source.location).directory, 2000)
  if (!location) return false
  return projectRoots.some((root) => pathIsWithin(root, location))
}

function errorLabel(error: unknown): string {
  const value = record(error)
  return errorCategory({ type: value.name, message: value.message }) ?? "unknown"
}

function toolInputSchema(properties: JsonRecord): JsonRecord {
  return {
    type: "object",
    properties,
    additionalProperties: false,
  }
}

const commonProperties = {
  period_days: { type: "integer", minimum: 1, maximum: 365 },
  from: { type: "integer", minimum: 0 },
  to: { type: "integer", minimum: 0 },
  session_id: { type: "string", maxLength: 200 },
  agent: { type: "string", maxLength: 100 },
  provider: { type: "string", maxLength: 100 },
  model: { type: "string", maxLength: 200 },
  tool: { type: "string", maxLength: 120 },
  error_category: { type: "string", maxLength: 40 },
  config_id: { type: "integer", minimum: 1 },
  limit: { type: "integer", minimum: 1, maximum: 100 },
}

function jsonToolResult(value: unknown): { content: string } {
  return { content: jsonString(value) }
}

export function createAnalyzerToolDefinitions(
  getStore: () => AnalyzerStore | null,
  diagnostics: AnalyzerDiagnostics,
  onFailure: (category: string) => void,
): ToolDefinition[] {
  return [
    {
      name: "summary",
      description:
        "Read aggregated Analyzer metrics for a period. Returns counts, observed token, cost, duration, tool, error, compaction, and delegation data, including tool-name coverage.",
      input: toolInputSchema(commonProperties),
      options: { namespace: "analyzer", codemode: false },
      execute: async (input, context) => {
        if (context.agent !== ANALYZER_ID) {
          return jsonToolResult({ error: "analyzer_agent_only" })
        }
        const store = getStore()
        if (!store) {
          return jsonToolResult({
            error: "analyzer_database_unavailable",
            capture: diagnostics,
          })
        }
        try {
          diagnostics.historyTruncated = store.getStatus().historyTruncated
          return jsonToolResult(store.summary(input, diagnostics))
        } catch (error) {
          onFailure(errorLabel(error))
          return jsonToolResult({
            error: "analyzer_query_failed",
            category: diagnostics.lastErrorCategory,
            capture: diagnostics,
          })
        }
      },
    },
    {
      name: "patterns",
      description:
        "Read bounded, SQL-aggregated behavior patterns such as repeated argument shapes, tool cycles, repeated failures, compactions, and delegation.",
      input: toolInputSchema(commonProperties),
      options: { namespace: "analyzer", codemode: false },
      execute: async (input, context) => {
        if (context.agent !== ANALYZER_ID) {
          return jsonToolResult({ error: "analyzer_agent_only" })
        }
        const store = getStore()
        if (!store) {
          return jsonToolResult({
            error: "analyzer_database_unavailable",
            capture: diagnostics,
          })
        }
        try {
          return jsonToolResult(store.patterns(input))
        } catch (error) {
          onFailure(errorLabel(error))
          return jsonToolResult({
            error: "analyzer_query_failed",
            category: diagnostics.lastErrorCategory,
            capture: diagnostics,
          })
        }
      },
    },
    {
      name: "details",
      description:
        "Read limited, redacted event details for a session, agent, model, tool, error, configuration version, or pattern. Never returns prompts, responses, arguments, source contents, or raw errors.",
      input: toolInputSchema({
        ...commonProperties,
        kind: {
          type: "string",
          enum: ["session", "agent", "model", "tool", "error", "config", "pattern"],
        },
        id: { type: "string", maxLength: 200 },
      }),
      options: { namespace: "analyzer", codemode: false },
      execute: async (input, context) => {
        if (context.agent !== ANALYZER_ID) {
          return jsonToolResult({ error: "analyzer_agent_only" })
        }
        const store = getStore()
        if (!store) {
          return jsonToolResult({
            error: "analyzer_database_unavailable",
            capture: diagnostics,
          })
        }
        try {
          return jsonToolResult(store.details(input))
        } catch (error) {
          onFailure(errorLabel(error))
          return jsonToolResult({
            error: "analyzer_query_failed",
            category: diagnostics.lastErrorCategory,
            capture: diagnostics,
          })
        }
      },
    },
  ]
}

export default {
  id: ANALYZER_ID,
  async setup(ctx: AnalyzerPluginContext) {
    const startedAt = Date.now()
    const projectId = stringValue(ctx.location.project?.id, 200) ?? "unknown-project"
    const pluginDirectory = dirname(fileURLToPath(import.meta.url))
    const projectRoot =
      stringValue(ctx.location.project?.canonical, 2000) ??
      stringValue(ctx.location.project?.directory, 2000) ??
      resolve(pluginDirectory, "..", "..", "..")
    const projectRoots = [
      projectRoot,
      stringValue(ctx.location.directory, 2000),
    ].filter((item): item is string => item !== null)
    const diagnostics: AnalyzerDiagnostics = {
      database: "unavailable",
      capture: "starting",
      lostEvents: 0,
      lastErrorCategory: null,
      walEnabled: false,
      startedAt,
      historyTruncated: false,
    }
    let db: SqlDatabase | null = null
    let store: ReturnType<typeof createAnalyzerStore> | null = null
    let configId: number | null = null
    let mcpServers: string[] = []
    let configRefreshTimer: ReturnType<typeof setTimeout> | undefined
    let configRefreshTask: Promise<void> | null = null
    let lastLoggedFailure: string | null = null
    const controller = new AbortController()

    function reportFailure(category: string): void {
      diagnostics.lastErrorCategory = category
      diagnostics.capture = "degraded"
      if (lastLoggedFailure === category) return
      lastLoggedFailure = category
      console.warn(
        "[Analyzer] Local telemetry is degraded; OpenCode continues normally.",
        category,
      )
    }

    try {
      const opened = await openPersistentDatabase()
      db = opened.db
      diagnostics.walEnabled = opened.walEnabled
      store = createAnalyzerStore(db, projectId, Date.now, () => mcpServers)
      store.prune()
      diagnostics.database = "ready"
      const snapshot = await captureConfigSnapshot(ctx, projectId, projectRoot)
      configId = store.recordConfig(snapshot)
      mcpServers = responseArray(await safeCall(() => ctx.mcp.list()))
        .map((server) => stringValue(server.name, 100))
        .filter((name): name is string => name !== null)
      diagnostics.historyTruncated = store.getStatus().historyTruncated
      db.prepare(
        `INSERT INTO metadata(key, value) VALUES ('collector_status', 'running')
         ON CONFLICT(key) DO UPDATE SET value = 'running'`,
      ).run()
      db.prepare(
        `INSERT INTO metadata(key, value) VALUES ('collector_started_at', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      ).run(String(startedAt))
    } catch (error) {
      reportFailure(errorLabel(error))
      try {
        db?.close?.()
      } catch {
        // A partially opened database is not allowed to interrupt OpenCode.
      }
      db = null
      store = null
    }

    const tools = createAnalyzerToolDefinitions(
      () => store,
      diagnostics,
      reportFailure,
    )

    try {
      await ctx.tool.transform((editor) => {
        editor.namespace({
          name: "analyzer",
          description: "Read-only local OpenCode usage analytics",
        })
        for (const tool of tools) {
          editor.add(tool)
        }
      })
    } catch (error) {
      reportFailure(errorLabel(error))
    }

    if (!store) {
      diagnostics.capture = "degraded"
      return () => {
        diagnostics.capture = "stopped"
      }
    }

    let queue: NormalizedEvent[] = []
    let draining = false
    let worker: Promise<void> | null = null
    let acceptingEvents = true

    async function drainQueue(): Promise<void> {
      if (draining) {
        await worker
        return
      }
      draining = true
      worker = (async () => {
        while (queue.length > 0) {
          const event = queue.shift()
          if (!event) continue
          try {
            const configurationChanged =
              event.type === "filesystem.changed" ||
              event.type === "config.updated" ||
              event.type === "agent.updated" ||
              event.type === "model.updated" ||
              event.type === "skill.updated" ||
              event.type === "mcp.status.changed"
            if (configurationChanged) {
              const file = event.configPath
              const relevant =
                !file ||
                isRelevantConfigPath(projectRoot, resolve(projectRoot, file))
              if (relevant) {
                configId = null
                scheduleConfigRefresh()
              }
            }
            store?.recordEvent(event, configId)
            if (Date.now() - startedAt > DAY_MS) store?.prune()
          } catch (error) {
            diagnostics.lostEvents += 1
            reportFailure(errorLabel(error))
          }
        }
      })()
      try {
        await worker
      } finally {
        draining = false
        worker = null
      }
    }

    function enqueue(event: NormalizedEvent): void {
      if (!acceptingEvents) return
      if (queue.length >= MAX_QUEUE_SIZE) {
        diagnostics.lostEvents += 1
        diagnostics.capture = "degraded"
        diagnostics.lastErrorCategory = "event_queue_full"
        return
      }
      queue.push(event)
      if (!draining) void drainQueue()
    }

    async function refreshConfig(): Promise<void> {
      if (!store) return
      try {
        const snapshot = await captureConfigSnapshot(ctx, projectId, projectRoot)
        configId = store.recordConfig(snapshot)
        mcpServers = responseArray(await safeCall(() => ctx.mcp.list()))
          .map((server) => stringValue(server.name, 100))
          .filter((name): name is string => name !== null)
        diagnostics.historyTruncated = store.getStatus().historyTruncated
      } catch (error) {
        reportFailure(errorLabel(error))
      }
    }

    function scheduleConfigRefresh(): void {
      if (configRefreshTimer) clearTimeout(configRefreshTimer)
      configRefreshTimer = setTimeout(() => {
        configRefreshTimer = undefined
        const task = refreshConfig()
        configRefreshTask = task
        void task.finally(() => {
          if (configRefreshTask === task) configRefreshTask = null
        })
      }, 300)
    }

    diagnostics.capture = "healthy"
    const subscription = (async () => {
      try {
        for await (const rawEvent of ctx.event.subscribe({
          types: EVENT_TYPES,
          signal: controller.signal,
        })) {
          if (!eventInProject(rawEvent, projectId, projectRoots)) continue
          const normalized = normalizeEvent(rawEvent, mcpServers)
          if (normalized) enqueue(normalized)
        }
        if (!controller.signal.aborted) {
          diagnostics.capture = "degraded"
          diagnostics.lastErrorCategory = "event_stream_ended"
        }
      } catch (error) {
        if (!controller.signal.aborted) reportFailure(errorLabel(error))
      }
    })()

    return async () => {
      acceptingEvents = false
      diagnostics.capture = "stopped"
      if (configRefreshTimer) clearTimeout(configRefreshTimer)
      controller.abort()
      try {
        await subscription
        await drainQueue()
        if (configRefreshTask) await configRefreshTask
      } catch {
        diagnostics.lostEvents += queue.length
        queue = []
      }
      try {
        db?.prepare(
          `INSERT INTO metadata(key, value) VALUES ('collector_status', 'stopped')
           ON CONFLICT(key) DO UPDATE SET value = 'stopped'`,
        ).run()
        db?.prepare(
          `INSERT INTO metadata(key, value) VALUES ('collector_stopped_at', ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        ).run(String(Date.now()))
        db?.close?.()
      } catch (error) {
        reportFailure(errorLabel(error))
      }
    }
  },
}
