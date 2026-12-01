import {
  ANALYZER_ID,
  boolValue,
  hashText,
  integerValue,
  jsonString,
  modelReference,
  numberValue,
  record,
  stringValue,
} from "./shared.ts"
import type { JsonRecord, ModelReference, NormalizedEvent } from "./shared.ts"

const MAX_MEASURED_BYTES = 1024 * 1024
const MAX_MEASURE_NODES = 20_000
const MAX_MEASURE_DEPTH = 12

export const EVENT_TYPES = [
  "session.created",
  "session.forked",
  "session.agent.selected",
  "session.model.selected",
  "session.inbox.delivered",
  "session.execution.started",
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "session.idle",
  "session.step.started",
  "session.step.first-token",
  "session.step.ended",
  "session.step.failed",
  "session.tool.called",
  "session.tool.success",
  "session.tool.failed",
  "session.retry.scheduled",
  "session.compaction.started",
  "session.compaction.ended",
  "session.compaction.failed",
  "session.skill.activated",
  "session.shell.started",
  "session.shell.ended",
  "session.message.content.updated",
  "session.usage.recorded",
  "session.usage.updated",
  "filesystem.changed",
  "config.updated",
  "agent.updated",
  "model.updated",
  "skill.updated",
  "mcp.status.changed",
] as const

function tokenMetrics(value: unknown): Pick<
  NormalizedEvent,
  | "inputTokens"
  | "outputTokens"
  | "reasoningTokens"
  | "cacheReadTokens"
  | "cacheWriteTokens"
> {
  const tokens = record(value)
  const cache = record(tokens.cache)
  return {
    inputTokens: numberValue(tokens.input),
    outputTokens: numberValue(tokens.output),
    reasoningTokens: numberValue(tokens.reasoning),
    cacheReadTokens: numberValue(cache.read),
    cacheWriteTokens: numberValue(cache.write),
  }
}

function jsonByteLength(value: unknown): number | null {
  let bytes = 0
  let nodes = 0
  const seen = new WeakSet<object>()

  function addString(value: string): void {
    for (let index = 0; index < value.length && bytes < MAX_MEASURED_BYTES; index += 1) {
      const code = value.charCodeAt(index)
      if (code <= 0x7f) bytes += 1
      else if (code <= 0x7ff) bytes += 2
      else if (
        code >= 0xd800 &&
        code <= 0xdbff &&
        index + 1 < value.length &&
        value.charCodeAt(index + 1) >= 0xdc00 &&
        value.charCodeAt(index + 1) <= 0xdfff
      ) {
        bytes += 4
        index += 1
      } else bytes += 3
    }
  }

  function visit(item: unknown, depth: number): void {
    if (bytes >= MAX_MEASURED_BYTES || nodes >= MAX_MEASURE_NODES) return
    nodes += 1
    if (typeof item === "string") {
      addString(item)
      return
    }
    if (item === null || typeof item === "boolean") {
      bytes += 5
      return
    }
    if (typeof item === "number") {
      bytes += String(item).length
      return
    }
    if (!item || typeof item !== "object") {
      bytes += 8
      return
    }
    if (depth >= MAX_MEASURE_DEPTH || seen.has(item)) {
      bytes += 8
      return
    }
    seen.add(item)
    if (Array.isArray(item)) {
      bytes += 2
      const count = Math.min(item.length, 1000)
      for (let index = 0; index < count && bytes < MAX_MEASURED_BYTES; index += 1) {
        if (index > 0) bytes += 1
        visit(item[index], depth + 1)
      }
      if (item.length > count) bytes += 3
      return
    }
    bytes += 2
    const keys = Object.keys(item as JsonRecord)
    const count = Math.min(keys.length, 1000)
    for (let index = 0; index < count && bytes < MAX_MEASURED_BYTES; index += 1) {
      if (index > 0) bytes += 1
      addString(keys[index])
      bytes += 1
      visit((item as JsonRecord)[keys[index]], depth + 1)
    }
    if (keys.length > count) bytes += 3
  }

  visit(value, 0)
  return Math.min(bytes, MAX_MEASURED_BYTES)
}

function lengthBucket(length: number): string {
  if (length <= 16) return "0-16"
  if (length <= 64) return "17-64"
  if (length <= 256) return "65-256"
  if (length <= 1024) return "257-1024"
  if (length <= 4096) return "1025-4096"
  return "4097+"
}

function argumentShape(value: unknown, depth = 0): unknown {
  if (depth >= 4) return { type: "depth_limit" }
  if (value === null) return { type: "null" }
  if (typeof value === "string") {
    return { type: "string", length: lengthBucket(value.length) }
  }
  if (typeof value === "number") return { type: "number" }
  if (typeof value === "boolean") return { type: "boolean" }
  if (Array.isArray(value)) {
    return {
      type: "array",
      length: lengthBucket(value.length),
      items: value.slice(0, 5).map((item) => argumentShape(item, depth + 1)),
    }
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as JsonRecord)
      .sort(([left], [right]) => left.localeCompare(right))
      .slice(0, 50)
      .map(([key, item]) => [key.slice(0, 80), argumentShape(item, depth + 1)])
    return {
      type: "object",
      fields: entries,
      truncated: Object.keys(value as JsonRecord).length > entries.length,
    }
  }
  return { type: "unknown" }
}

export function argumentFingerprint(value: unknown): {
  fingerprint: string
  bytes: number | null
} {
  const shape = jsonString(argumentShape(value))
  return {
    fingerprint: hashText(shape),
    bytes: jsonByteLength(value),
  }
}

export function errorCategory(value: unknown): string | null {
  if (!value) return null
  const error = record(value)
  const type = stringValue(error.type, 100)?.toLowerCase() ?? ""
  const message = stringValue(error.message, 500)?.toLowerCase() ?? ""
  const status = integerValue(error.status)

  if (status === 401 || status === 403 || /auth|credential/.test(type)) {
    return "authorization"
  }
  if (status === 429 || /rate.?limit|quota/.test(type + " " + message)) {
    return "rate_limit"
  }
  if (status === 408 || /timeout|timed out/.test(type + " " + message)) {
    return "timeout"
  }
  if (/interrupt|cancel|abort/.test(type + " " + message)) {
    return "interrupted"
  }
  if (/permission|denied/.test(type)) return "permission"
  if (/provider|model/.test(type)) return "provider"
  if (/invalid|schema|validation/.test(type)) return "invalid_input"
  if (/not.?found/.test(type)) return "not_found"
  return "other"
}

function commandCategory(value: unknown): string {
  const shell = record(value)
  const command = stringValue(shell.command, 2048)?.toLowerCase() ?? ""
  if (/\b(test|tests|pytest|vitest|jest|spec)\b/.test(command)) {
    return "test"
  }
  if (/\b(lint|ruff|eslint|prettier|format|typecheck|tsc)\b/.test(command)) {
    return "lint_or_typecheck"
  }
  if (/\b(build|compile|package)\b/.test(command)) return "build"
  if (/\bgit\b/.test(command)) return "version_control"
  if (/\b(npm|pnpm|yarn|bun|pip|uv|cargo)\b/.test(command)) return "package_manager"
  return "other"
}

export function toolCategory(name: string | null, mcpServers: readonly string[]): string {
  if (!name) return "unknown"
  if (name.startsWith("analyzer_")) return "analyzer"
  if (name === "subagent") return "delegation"
  if (
    mcpServers.some((server) => {
      const prefix = server.replace(/[^a-z0-9]/gi, "_") + "_"
      return name.startsWith(prefix)
    })
  ) {
    return "mcp"
  }
  if (["read", "glob", "grep", "list"].includes(name)) return "file_read"
  return "tool"
}

function toolParts(
  value: unknown,
  mcpServers: readonly string[],
): Array<JsonRecord> {
  if (!Array.isArray(value)) return []
  return value.flatMap((part) => {
    const item = record(part)
    if (item.type !== "tool") return []
    const state = record(item.state)
    const time = record(item.time)
    const id = stringValue(item.id)
    const name = stringValue(item.name)
    if (!id || !name) return []
    return [
      {
        id,
        name,
        category: toolCategory(name, mcpServers),
        status: stringValue(state.status, 40) ?? "unknown",
        executed: boolValue(item.executed),
        createdAt: numberValue(time.created),
        startedAt: numberValue(time.ran),
        endedAt: numberValue(time.completed),
      },
    ]
  })
}

export function toolPartFromParts(
  value: unknown,
  toolCallId: string | null,
  normalizedTools = false,
): JsonRecord | null {
  if (!toolCallId || !Array.isArray(value)) return null
  for (const part of value) {
    const item = record(part)
    if (
      (!normalizedTools && item.type !== "tool") ||
      stringValue(item.id) !== toolCallId
    ) {
      continue
    }
    if (stringValue(item.name)) return item
  }
  return null
}

function toolNameFromParts(
  value: unknown,
  toolCallId: string | null,
  normalizedTools = false,
): string | null {
  return stringValue(toolPartFromParts(value, toolCallId, normalizedTools)?.name)
}

export function normalizeEvent(
  value: unknown,
  mcpServers: readonly string[] = [],
): NormalizedEvent | null {
  const source = record(value)
  const data = record(source.data)
  const type = stringValue(source.type, 100)
  const id = stringValue(source.id, 200)
  const createdAt = numberValue(source.created)
  if (!type || !id || createdAt === null) return null

  const event: NormalizedEvent = {
    id,
    createdAt,
    type,
    sessionId: stringValue(data.sessionID),
    projectId: stringValue(data.projectID),
    parentId: stringValue(data.parentID),
    messageId: stringValue(data.assistantMessageID ?? data.messageID ?? data.inboxID),
    agentName: stringValue(data.agent),
    model: modelReference(data.model),
    toolCallId: stringValue(data.id),
    toolName: null,
    actionCategory: null,
    status: null,
    errorCategory: null,
    inputTokens: null,
    outputTokens: null,
    reasoningTokens: null,
    cacheReadTokens: null,
    cacheWriteTokens: null,
    cost: null,
    durationMs: null,
    details: {},
    diagnostic: false,
    configPath: null,
  }

  switch (type) {
    case "session.created":
      event.agentName = stringValue(data.agent)
      event.details = { created: true }
      break
    case "session.forked":
      event.details = {
        boundary: stringValue(record(data.boundary).type, 60),
      }
      break
    case "session.agent.selected":
      event.agentName = stringValue(data.agent)
      event.details = { agentChanged: true }
      break
    case "session.model.selected":
      event.model = modelReference(data.model)
      event.details = { modelChanged: true }
      break
    case "session.inbox.delivered":
      event.details = { messageDelivered: true }
      break
    case "session.execution.started":
      event.status = "running"
      event.details = { execution: "started" }
      break
    case "session.execution.succeeded":
      event.status = "idle"
      event.details = { execution: "ended" }
      break
    case "session.execution.failed":
      event.status = "failed"
      event.errorCategory = errorCategory(data.error)
      event.details = { execution: "failed" }
      break
    case "session.execution.interrupted":
      event.status = "interrupted"
      event.details = {
        execution: "interrupted",
        reason: stringValue(data.reason, 40),
      }
      break
    case "session.idle":
      event.status = "idle"
      event.details = { idle: true }
      break
    case "session.step.started":
      event.agentName = stringValue(data.agent)
      event.model = modelReference(data.model)
      event.status = "running"
      event.details = {
        startedAt: numberValue(data.started),
      }
      break
    case "session.step.first-token":
      event.details = { firstToken: true }
      break
    case "session.step.ended": {
      const metrics = tokenMetrics(data.tokens)
      event.status = "completed"
      event.cost = numberValue(data.cost)
      event.details = {
        finish: stringValue(data.finish, 40),
        rawFinish: stringValue(data.rawFinish, 80),
      }
      Object.assign(event, metrics)
      break
    }
    case "session.step.failed": {
      const metrics = tokenMetrics(data.tokens)
      event.status = "failed"
      event.errorCategory = errorCategory(data.error)
      event.cost = numberValue(data.cost)
      event.details = { finish: stringValue(data.finish, 40) }
      Object.assign(event, metrics)
      break
    }
    case "session.tool.called": {
      const input = data.input
      const args = argumentFingerprint(input)
      event.status = boolValue(data.executed) ? "running" : "not_executed"
      event.actionCategory = "tool_call"
      event.details = {
        executed: boolValue(data.executed),
        inputBytes: args.bytes,
        inputSizeCapped: args.bytes === MAX_MEASURED_BYTES,
        argsFingerprint: args.fingerprint,
      }
      break
    }
    case "session.tool.success": {
      const outputBytes = jsonByteLength(data.content)
      event.status = "succeeded"
      event.actionCategory = "tool_call"
      event.details = {
        executed: boolValue(data.executed),
        outputBytes,
        outputSizeCapped: outputBytes === MAX_MEASURED_BYTES,
      }
      break
    }
    case "session.tool.failed": {
      const outputBytes = jsonByteLength(data.content)
      event.status = "failed"
      event.errorCategory = errorCategory(data.error)
      event.actionCategory = "tool_call"
      event.details = {
        executed: boolValue(data.executed),
        outputBytes,
        outputSizeCapped: outputBytes === MAX_MEASURED_BYTES,
      }
      break
    }
    case "session.retry.scheduled":
      event.status = "retry_scheduled"
      event.errorCategory = errorCategory(data.error)
      event.details = { attempt: integerValue(data.attempt) }
      break
    case "session.compaction.started":
      event.status = "started"
      event.actionCategory = "compaction"
      event.details = { reason: stringValue(data.reason, 40) }
      break
    case "session.compaction.ended": {
      const metrics = tokenMetrics(data.tokens)
      event.status = "completed"
      event.model = modelReference(data.model)
      event.cost = numberValue(data.cost)
      event.details = {
        reason: stringValue(data.reason, 40),
        tokens: metrics,
        model: event.model,
        cost: event.cost,
      }
      break
    }
    case "session.compaction.failed":
      event.status = "failed"
      event.errorCategory = errorCategory(data.error)
      event.actionCategory = "compaction"
      event.details = { reason: stringValue(data.reason, 40) }
      break
    case "session.skill.activated":
      event.actionCategory = "skill"
      event.details = {
        skillId: stringValue(data.id, 100),
        skillName: stringValue(data.name, 120),
      }
      break
    case "session.shell.started": {
      const shell = record(data.shell)
      event.status = "running"
      event.toolCallId = stringValue(shell.id)
      event.actionCategory = commandCategory(shell)
      event.details = { commandCategory: event.actionCategory }
      break
    }
    case "session.shell.ended": {
      const shell = record(data.shell)
      const output = record(data.output)
      const status = stringValue(shell.status, 40)
      const exitCode = numberValue(shell.exit)
      const outputSize = integerValue(output.size)
      const outputBytes = outputSize ?? jsonByteLength(output.output)
      event.toolCallId = stringValue(shell.id)
      event.status = status ?? "completed"
      event.actionCategory = commandCategory(shell)
      if (status === "timeout") event.errorCategory = "timeout"
      else if (status === "killed") event.errorCategory = "interrupted"
      else if (exitCode !== null && exitCode !== 0) {
        event.errorCategory = "command_failed"
      }
      event.details = {
        commandCategory: event.actionCategory,
        exitCode,
        signal: stringValue(shell.signal, 40),
        outputBytes,
        outputSizeCapped:
          outputSize === null && outputBytes === MAX_MEASURED_BYTES,
        truncated: boolValue(output.truncated),
      }
      break
    }
    case "session.message.content.updated":
      event.details = {
        tools: toolParts(data.content, mcpServers),
      }
      break
    case "session.usage.recorded": {
      const metrics = tokenMetrics(data.tokens)
      event.actionCategory = "auxiliary_usage"
      event.status = "recorded"
      event.cost = numberValue(data.cost)
      event.details = {
        source: stringValue(data.source, 40),
        tokens: metrics,
      }
      Object.assign(event, metrics)
      break
    }
    case "session.usage.updated":
      event.actionCategory = "cumulative_usage"
      event.status = "updated"
      event.details = { cumulative: true }
      break
    case "filesystem.changed": {
      event.configPath = stringValue(data.file, 2000)
      event.actionCategory = "configuration_file"
      event.details = { operation: stringValue(data.event, 20) }
      break
    }
    case "config.updated":
    case "agent.updated":
    case "model.updated":
    case "skill.updated":
      event.actionCategory = "configuration"
      event.details = { configurationChanged: true }
      break
    case "mcp.status.changed":
      event.actionCategory = "mcp_status"
      event.details = { server: stringValue(data.server, 100) }
      break
    default:
      return null
  }

  if (type.startsWith("session.tool.")) {
    const called = type === "session.tool.called"
    const success = type === "session.tool.success"
    const details = record(event.details)
    event.toolName = toolNameFromParts(data.content, event.toolCallId)
    event.actionCategory = toolCategory(event.toolName, mcpServers)
    event.diagnostic =
      event.toolName?.startsWith("analyzer_") === true ||
      (called && boolValue(details.executed) && event.toolName === ANALYZER_ID)
    if (!called && !success && !event.errorCategory) {
      event.errorCategory = "other"
    }
  }

  if (type === "session.message.content.updated") {
    const parts = record(event.details).tools
    if (Array.isArray(parts)) {
      event.diagnostic = parts.some(
        (part) => stringValue(record(part).name)?.startsWith("analyzer_") === true,
      )
    }
  }

  if (event.agentName === ANALYZER_ID) event.diagnostic = true
  return event
}
