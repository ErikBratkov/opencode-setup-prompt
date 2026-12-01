import {
  ANALYZER_ID,
  boolValue,
  integerValue,
  jsonString,
  numberValue,
  record,
  stringValue,
} from "./shared.ts"
import { toolCategory, toolPartFromParts } from "./events.ts"
import type {
  ModelReference,
  NormalizedEvent,
  SafeConfigSnapshot,
  SqlDatabase,
  SqlRow,
} from "./shared.ts"

const RETENTION_DAYS = 90
const MAX_SESSIONS = 10_000
const MAX_EVENTS = 50_000
const MAX_DETAIL_ROWS = 25_000
const DAY_MS = 24 * 60 * 60 * 1000

export function createAnalyzerWriter(
  db: SqlDatabase,
  projectId: string,
  clock: () => number,
  getMcpServers: () => readonly string[],
) {
  let lastPrunedAt = 0
  let historyTruncated =
    db.prepare("SELECT value FROM metadata WHERE key = ?").get("history_truncated")
      ?.value === "1"

function recordConfig(snapshot: SafeConfigSnapshot): number {
  db.prepare(
    `INSERT OR IGNORE INTO config_versions
      (project_id, fingerprint, captured_at, opencode_version, summary_json, files_json)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    projectId,
    snapshot.fingerprint,
    snapshot.capturedAt,
    snapshot.version,
    jsonString(snapshot.summary),
    jsonString(snapshot.files),
  )
  const row = db
    .prepare("SELECT id FROM config_versions WHERE project_id = ? AND fingerprint = ?")
    .get(projectId, snapshot.fingerprint)
  const id = integerValue(row?.id)
  if (id === null) throw new Error("config_version_insert_failed")
  return id
}

function currentModel(sessionId: string): ModelReference {
  const row = db
    .prepare(
      `SELECT model_provider, model_id, model_variant
       FROM sessions WHERE session_id = ?`,
    )
    .get(sessionId)
  return {
    provider: stringValue(row?.model_provider),
    model: stringValue(row?.model_id),
    variant: stringValue(row?.model_variant),
  }
}

function isDiagnosticSession(sessionId: string): boolean {
  const row = db
    .prepare("SELECT diagnostic FROM sessions WHERE session_id = ?")
    .get(sessionId)
  return integerValue(row?.diagnostic) === 1
}

function markDiagnostic(sessionId: string): void {
  const descendants = `WITH RECURSIVE descendants(session_id) AS (
    SELECT ?
    UNION ALL
    SELECT child.session_id
    FROM sessions child
    JOIN descendants parent ON child.parent_id = parent.session_id
  )`
  db.prepare(
    `${descendants}
     UPDATE sessions SET diagnostic = 1
     WHERE session_id IN (SELECT session_id FROM descendants)`,
  ).run(sessionId)
  db.prepare(
    `${descendants}
     UPDATE events SET diagnostic = 1
     WHERE session_id IN (SELECT session_id FROM descendants)`,
  ).run(sessionId)
  db.prepare(
    `${descendants}
     UPDATE agent_runs SET diagnostic = 1
     WHERE session_id IN (SELECT session_id FROM descendants)`,
  ).run(sessionId)
  db.prepare(
    `${descendants}
     UPDATE model_requests SET diagnostic = 1
     WHERE session_id IN (SELECT session_id FROM descendants)`,
  ).run(sessionId)
  db.prepare(
    `${descendants}
     UPDATE tool_calls SET diagnostic = 1
     WHERE session_id IN (SELECT session_id FROM descendants)`,
  ).run(sessionId)
}

function ensureSession(event: NormalizedEvent, configId: number | null): boolean {
  if (!event.sessionId) return false
  const parent = event.parentId
  const parentDiagnostic = parent ? isDiagnosticSession(parent) : false
  const diagnostic =
    event.diagnostic ||
    event.agentName === ANALYZER_ID ||
    parentDiagnostic ||
    (event.toolName?.startsWith("analyzer_") ?? false)
  const model = event.model
  const sessionStatus =
    event.type === "session.created"
      ? "idle"
      : event.type === "session.execution.started" ||
          event.type === "session.step.started"
        ? "running"
        : event.type === "session.execution.failed"
          ? "failed"
          : event.type === "session.execution.interrupted"
            ? "interrupted"
            : event.type === "session.execution.succeeded" ||
                event.type === "session.idle"
              ? "idle"
              : "unknown"
  db.prepare(
    `INSERT INTO sessions (
       session_id, project_id, parent_id, created_at, last_activity_at, status,
       agent_name, model_provider, model_id, model_variant, diagnostic, config_id
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(session_id) DO UPDATE SET
       project_id = excluded.project_id,
       parent_id = COALESCE(sessions.parent_id, excluded.parent_id),
       created_at = COALESCE(sessions.created_at, excluded.created_at),
       last_activity_at = MAX(sessions.last_activity_at, excluded.last_activity_at),
       agent_name = COALESCE(excluded.agent_name, sessions.agent_name),
       model_provider = COALESCE(excluded.model_provider, sessions.model_provider),
       model_id = COALESCE(excluded.model_id, sessions.model_id),
       model_variant = COALESCE(excluded.model_variant, sessions.model_variant),
        status = CASE WHEN excluded.status = 'unknown'
          THEN sessions.status ELSE excluded.status END,
        diagnostic = MAX(sessions.diagnostic, excluded.diagnostic),
       config_id = COALESCE(excluded.config_id, sessions.config_id)`,
  ).run(
    event.sessionId,
    event.projectId ?? projectId,
    parent,
    event.type === "session.created" ? event.createdAt : null,
    event.createdAt,
    sessionStatus,
    event.agentName,
    model.provider,
    model.model,
    model.variant,
    diagnostic ? 1 : 0,
    configId,
  )
  return diagnostic || isDiagnosticSession(event.sessionId)
}

function findToolPart(
  event: Pick<NormalizedEvent, "toolName" | "sessionId" | "messageId" | "toolCallId">,
): { name: string; category: string | null } | null {
  if (event.toolName) return { name: event.toolName, category: null }
  if (!event.sessionId || !event.messageId || !event.toolCallId) return null
  const rows = db
    .prepare(
      `SELECT details_json FROM events
       WHERE session_id = ? AND message_id = ?
         AND type = 'session.message.content.updated'
       ORDER BY event_at DESC`,
    )
    .all(event.sessionId, event.messageId)
  for (const row of rows) {
    try {
      const details = record(JSON.parse(String(row.details_json)))
      const part = toolPartFromParts(details.tools, event.toolCallId, true)
      const name = stringValue(part?.name)
      if (name) return { name, category: stringValue(part?.category, 40) }
    } catch {
      continue
    }
  }
  return null
}

function findToolName(
  event: Pick<NormalizedEvent, "toolName" | "sessionId" | "messageId" | "toolCallId">,
): string | null {
  return findToolPart(event)?.name ?? null
}

function updateToolName(
  sessionId: string,
  messageId: string,
  toolCallId: string,
  name: string,
  category?: string | null,
): void {
  const resolvedCategory = category ?? toolCategory(name, getMcpServers())
  const diagnostic = name.startsWith("analyzer_")
  db.prepare(
    `UPDATE tool_calls SET tool_name = ?, category = ?,
       diagnostic = MAX(diagnostic, ?)
     WHERE session_id = ? AND message_id = ? AND tool_call_id = ?`,
  ).run(name, resolvedCategory, diagnostic ? 1 : 0, sessionId, messageId, toolCallId)
  db.prepare(
    `UPDATE events SET tool_name = ?, action_category = ?,
       diagnostic = MAX(diagnostic, ?)
     WHERE session_id = ? AND message_id = ? AND tool_call_id = ?
       AND type IN ('session.tool.called', 'session.tool.success', 'session.tool.failed')`,
  ).run(name, resolvedCategory, diagnostic ? 1 : 0, sessionId, messageId, toolCallId)
  if (diagnostic) markDiagnostic(sessionId)
}

function updateToolNamesFromEvent(event: NormalizedEvent): void {
  if (!event.sessionId || !event.messageId) return
  const tools = Array.isArray(event.details.tools) ? event.details.tools : []
  for (const part of tools) {
    const item = record(part)
    const id = stringValue(item.id)
    const name = stringValue(item.name)
    if (id && name) {
      updateToolName(
        event.sessionId,
        event.messageId,
        id,
        name,
        stringValue(item.category, 40),
      )
    }
  }
}

function backfillToolNames(): void {
  const completed = db
    .prepare("SELECT value FROM metadata WHERE key = ?")
    .get("tool_name_backfill_v1")
  if (completed?.value === "1") return

  const unresolved = db
    .prepare(
      `SELECT session_id, message_id, tool_call_id
       FROM tool_calls WHERE tool_name IS NULL
       ORDER BY COALESCE(ended_at, started_at) DESC LIMIT ?`,
    )
    .all(MAX_DETAIL_ROWS)
  for (const row of unresolved) {
    const sessionId = stringValue(row.session_id)
    const messageId = stringValue(row.message_id)
    const toolCallId = stringValue(row.tool_call_id)
    if (!sessionId || !messageId || !toolCallId) continue
    const part = findToolPart({
      sessionId,
      messageId,
      toolCallId,
      toolName: null,
    })
    if (part) {
      updateToolName(sessionId, messageId, toolCallId, part.name, part.category)
    }
  }
  db.prepare(
    `INSERT INTO metadata(key, value) VALUES ('tool_name_backfill_v1', '1')
     ON CONFLICT(key) DO UPDATE SET value = '1'`,
  ).run()
}

function findAgentName(event: NormalizedEvent): string | null {
  if (event.agentName) return event.agentName
  if (!event.sessionId || !event.messageId) return null
  const row = db
    .prepare(
      `SELECT agent_name FROM agent_runs
       WHERE session_id = ? AND message_id = ?`,
    )
    .get(event.sessionId, event.messageId)
  return stringValue(row?.agent_name)
}

function upsertToolCall(event: NormalizedEvent, configId: number | null): void {
  if (!event.sessionId || !event.messageId || !event.toolCallId) return
  const name = findToolName(event)
  const argsFingerprint = stringValue(event.details.argsFingerprint, 64)
  const inputBytes = integerValue(event.details.inputBytes)
  const inputSizeCapped = boolValue(event.details.inputSizeCapped) ? 1 : 0
  const category =
    event.actionCategory &&
    event.actionCategory !== "tool_call" &&
    event.actionCategory !== "unknown"
      ? event.actionCategory
      : toolCategory(name, getMcpServers())
  const isToolStart = event.type === "session.tool.called"
  const isFailure = event.type === "session.tool.failed"
  const status = isToolStart
    ? event.status ?? "running"
    : isFailure
      ? "failed"
      : event.type === "session.tool.success"
        ? "succeeded"
        : "unknown"
  const outputBytes = integerValue(event.details.outputBytes)
  const outputSizeCapped = boolValue(event.details.outputSizeCapped) ? 1 : 0
  const sessionDiagnostic =
    isDiagnosticSession(event.sessionId) ||
    name?.startsWith("analyzer_") === true
  const startedAt = isToolStart ? event.createdAt : null
  const endedAt = isToolStart ? null : event.createdAt
  const existing = db
    .prepare(
      `SELECT started_at, status FROM tool_calls
       WHERE session_id = ? AND message_id = ? AND tool_call_id = ?`,
    )
    .get(event.sessionId, event.messageId, event.toolCallId)
  const existingStart = integerValue(existing?.started_at)
  const duration =
    existingStart !== null && endedAt !== null
      ? Math.max(0, endedAt - existingStart)
      : null
  db.prepare(
    `INSERT INTO tool_calls (
       session_id, message_id, tool_call_id, tool_name, category, agent_name,
       started_at, ended_at, duration_ms, status, error_category,
       args_fingerprint, input_bytes, output_bytes, input_size_capped,
       output_size_capped, diagnostic, config_id
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(session_id, message_id, tool_call_id) DO UPDATE SET
       tool_name = COALESCE(excluded.tool_name, tool_calls.tool_name),
       category = CASE WHEN excluded.category = 'unknown'
         THEN tool_calls.category ELSE excluded.category END,
       agent_name = COALESCE(excluded.agent_name, tool_calls.agent_name),
       started_at = COALESCE(tool_calls.started_at, excluded.started_at),
       ended_at = COALESCE(excluded.ended_at, tool_calls.ended_at),
       duration_ms = COALESCE(excluded.duration_ms, tool_calls.duration_ms),
        status = CASE WHEN excluded.status = 'running'
          AND tool_calls.status IN ('unknown', 'running')
          THEN 'running'
          WHEN excluded.status = 'unknown' THEN tool_calls.status
          ELSE excluded.status END,
       error_category = COALESCE(excluded.error_category, tool_calls.error_category),
       args_fingerprint = COALESCE(excluded.args_fingerprint, tool_calls.args_fingerprint),
       input_bytes = COALESCE(excluded.input_bytes, tool_calls.input_bytes),
       output_bytes = COALESCE(excluded.output_bytes, tool_calls.output_bytes),
       input_size_capped = MAX(tool_calls.input_size_capped, excluded.input_size_capped),
       output_size_capped = MAX(tool_calls.output_size_capped, excluded.output_size_capped),
       diagnostic = MAX(tool_calls.diagnostic, excluded.diagnostic),
       config_id = COALESCE(excluded.config_id, tool_calls.config_id)`,
  ).run(
    event.sessionId,
    event.messageId,
    event.toolCallId,
    name,
    category,
    event.agentName,
    startedAt,
    endedAt,
    duration,
    status,
    event.errorCategory,
    argsFingerprint,
    inputBytes,
    outputBytes,
    inputSizeCapped,
    outputSizeCapped,
    sessionDiagnostic ? 1 : 0,
    configId,
  )

  if (isToolStart) {
    db.prepare(
      `UPDATE sessions SET tool_count = tool_count + 1
       WHERE session_id = ?`,
    ).run(event.sessionId)
    db.prepare(
      `UPDATE agent_runs SET tool_calls = tool_calls + 1
       WHERE session_id = ? AND message_id = ?`,
    ).run(event.sessionId, event.messageId)
  }
  if (isFailure) {
    db.prepare(
      `UPDATE sessions SET error_count = error_count + 1
       WHERE session_id = ?`,
    ).run(event.sessionId)
    db.prepare(
      `UPDATE agent_runs SET error_count = error_count + 1
       WHERE session_id = ? AND message_id = ?`,
    ).run(event.sessionId, event.messageId)
  }
}

function saveAgentRun(event: NormalizedEvent, configId: number | null): void {
  if (!event.sessionId || !event.messageId) return
  const model = event.model
  const sessionModel = currentModel(event.sessionId)
  const provider = model.provider ?? sessionModel.provider
  const modelId = model.model ?? sessionModel.model
  const variant = model.variant ?? sessionModel.variant
  if (event.type === "session.step.started") {
    const startedAt = integerValue(event.details.startedAt) ?? event.createdAt
    db.prepare(
      `INSERT INTO agent_runs (
         session_id, message_id, agent_name, model_provider, model_id, model_variant,
         started_at, status, diagnostic, config_id
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, 'running', ?, ?)
       ON CONFLICT(session_id, message_id) DO UPDATE SET
         agent_name = COALESCE(excluded.agent_name, agent_runs.agent_name),
         model_provider = COALESCE(excluded.model_provider, agent_runs.model_provider),
         model_id = COALESCE(excluded.model_id, agent_runs.model_id),
         model_variant = COALESCE(excluded.model_variant, agent_runs.model_variant),
         started_at = COALESCE(agent_runs.started_at, excluded.started_at),
         diagnostic = MAX(agent_runs.diagnostic, excluded.diagnostic),
         config_id = COALESCE(excluded.config_id, agent_runs.config_id)`,
    ).run(
      event.sessionId,
      event.messageId,
      event.agentName,
      provider,
      modelId,
      variant,
      startedAt,
      event.diagnostic ? 1 : 0,
      configId,
    )
    const requestId = `step:${event.sessionId}:${event.messageId}`
    db.prepare(
      `INSERT INTO model_requests (
         request_id, session_id, message_id, source, agent_name, provider,
         model, variant, started_at, status, diagnostic, config_id
       )
       VALUES (?, ?, ?, 'agent_step', ?, ?, ?, ?, ?, 'running', ?, ?)
       ON CONFLICT(request_id) DO UPDATE SET
         agent_name = COALESCE(excluded.agent_name, model_requests.agent_name),
         provider = COALESCE(excluded.provider, model_requests.provider),
         model = COALESCE(excluded.model, model_requests.model),
         variant = COALESCE(excluded.variant, model_requests.variant),
         started_at = COALESCE(model_requests.started_at, excluded.started_at),
         diagnostic = MAX(model_requests.diagnostic, excluded.diagnostic),
         config_id = COALESCE(excluded.config_id, model_requests.config_id)`,
    ).run(
      requestId,
      event.sessionId,
      event.messageId,
      event.agentName,
      provider,
      modelId,
      variant,
      startedAt,
      event.diagnostic ? 1 : 0,
      configId,
    )
    db.prepare(
      `UPDATE sessions SET message_count = message_count + 1
       WHERE session_id = ?`,
    ).run(event.sessionId)
    return
  }

  if (event.type === "session.step.first-token") {
    db.prepare(
      `UPDATE agent_runs SET first_token_at = ?
       WHERE session_id = ? AND message_id = ?`,
    ).run(event.createdAt, event.sessionId, event.messageId)
    return
  }

  if (
    event.type === "session.step.ended" ||
    event.type === "session.step.failed"
  ) {
    const status = event.type === "session.step.failed" ? "failed" : "completed"
    const details = record(event.details)
    const finish = stringValue(details.finish, 40)
    const row = db
      .prepare(
        `SELECT started_at FROM agent_runs
         WHERE session_id = ? AND message_id = ?`,
      )
      .get(event.sessionId, event.messageId)
    const startedAt = integerValue(row?.started_at)
    const duration =
      startedAt === null ? null : Math.max(0, event.createdAt - startedAt)
    const fields = [
      event.inputTokens,
      event.outputTokens,
      event.reasoningTokens,
      event.cacheReadTokens,
      event.cacheWriteTokens,
      event.cost,
    ]
    db.prepare(
      `UPDATE agent_runs SET
         ended_at = ?, duration_ms = ?, status = ?,
         input_tokens = COALESCE(?, input_tokens),
         output_tokens = COALESCE(?, output_tokens),
         reasoning_tokens = COALESCE(?, reasoning_tokens),
         cache_read_tokens = COALESCE(?, cache_read_tokens),
         cache_write_tokens = COALESCE(?, cache_write_tokens),
         cost = COALESCE(?, cost)
       WHERE session_id = ? AND message_id = ?`,
    ).run(
      event.createdAt,
      duration,
      finish === "error" || finish === "content-filter" ? "failed" : status,
      ...fields,
      event.sessionId,
      event.messageId,
    )
    const requestId = `step:${event.sessionId}:${event.messageId}`
    db.prepare(
      `UPDATE model_requests SET
         ended_at = ?, duration_ms = ?, status = ?,
         input_tokens = COALESCE(?, input_tokens),
         output_tokens = COALESCE(?, output_tokens),
         reasoning_tokens = COALESCE(?, reasoning_tokens),
         cache_read_tokens = COALESCE(?, cache_read_tokens),
         cache_write_tokens = COALESCE(?, cache_write_tokens),
         cost = COALESCE(?, cost)
       WHERE request_id = ?`,
    ).run(
      event.createdAt,
      duration,
      finish === "error" || finish === "content-filter" ? "failed" : status,
      ...fields,
      requestId,
    )
    if (event.type === "session.step.failed") {
      db.prepare(
        `UPDATE sessions SET error_count = error_count + 1
         WHERE session_id = ?`,
      ).run(event.sessionId)
      db.prepare(
        `UPDATE agent_runs SET error_count = error_count + 1
         WHERE session_id = ? AND message_id = ?`,
      ).run(event.sessionId, event.messageId)
    }
    return
  }

  if (event.type === "session.retry.scheduled") {
    db.prepare(
      `UPDATE agent_runs SET retry_count = retry_count + 1
       WHERE session_id = ? AND message_id = ?`,
    ).run(event.sessionId, event.messageId)
    db.prepare(
      `UPDATE model_requests SET retry_count = retry_count + 1
       WHERE request_id = ?`,
    ).run(`step:${event.sessionId}:${event.messageId}`)
  }
}

function recordAuxiliaryUsage(event: NormalizedEvent, configId: number | null): void {
  if (!event.sessionId) return
  const source = stringValue(event.details.source, 40) ?? "unknown"
  db.prepare(
    `INSERT OR IGNORE INTO model_requests (
       request_id, session_id, source, provider, model,
       started_at, ended_at, status, input_tokens, output_tokens,
       reasoning_tokens, cache_read_tokens, cache_write_tokens, cost,
       diagnostic, config_id
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, 'recorded', ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    `usage:${event.id}`,
    event.sessionId,
    source,
    null,
    null,
    event.createdAt,
    event.createdAt,
    event.inputTokens,
    event.outputTokens,
    event.reasoningTokens,
    event.cacheReadTokens,
    event.cacheWriteTokens,
    event.cost,
    event.diagnostic ? 1 : 0,
    configId,
  )
}

function finishExecution(
  event: NormalizedEvent,
  status: "idle" | "failed" | "interrupted",
): void {
  if (!event.sessionId) return
  db.prepare(
    `UPDATE sessions SET
       active_ms = active_ms +
         CASE WHEN active_started_at IS NULL THEN 0
         ELSE MAX(0, ? - active_started_at) END,
       active_started_at = NULL,
       status = ?
     WHERE session_id = ?`,
  ).run(event.createdAt, status, event.sessionId)
  if (status === "interrupted") {
    db.prepare(
      `UPDATE sessions SET interruption_count = interruption_count + 1
       WHERE session_id = ?`,
    ).run(event.sessionId)
  }
  if (status === "failed") {
    db.prepare(
      `UPDATE sessions SET error_count = error_count + 1
       WHERE session_id = ?`,
    ).run(event.sessionId)
  }
  if (status !== "idle") {
    db.prepare(
      `UPDATE agent_runs SET ended_at = ?, status = ?
       WHERE session_id = ? AND status = 'running'`,
    ).run(event.createdAt, status, event.sessionId)
    db.prepare(
      `UPDATE model_requests SET ended_at = ?, status = ?
       WHERE session_id = ? AND status = 'running'`,
    ).run(event.createdAt, status, event.sessionId)
  }
}

function writeEvent(event: NormalizedEvent, configId: number | null): boolean {
  const isDiagnostic = event.sessionId
    ? ensureSession(event, configId)
    : event.diagnostic
  event.agentName = findAgentName(event)
  if (event.agentName === ANALYZER_ID && event.sessionId) {
    markDiagnostic(event.sessionId)
  }
  const toolName = findToolName(event) ?? event.toolName
  if (
    event.type.startsWith("session.tool.") &&
    event.actionCategory === "unknown"
  ) {
    event.actionCategory = toolCategory(toolName, getMcpServers())
  }
  const diagnostic =
    isDiagnostic ||
    event.diagnostic ||
    toolName?.startsWith("analyzer_") === true
  event.diagnostic = diagnostic
  if (diagnostic && event.sessionId) markDiagnostic(event.sessionId)
  const resourceName =
    event.type === "session.skill.activated"
      ? stringValue(event.details.skillId, 100)
      : event.type === "mcp.status.changed"
        ? stringValue(event.details.server, 100)
        : null
  const result = db
    .prepare(
      `INSERT OR IGNORE INTO events (
         event_id, event_at, type, session_id, message_id, agent_name,
         provider, model, tool_call_id, tool_name, action_category,
         resource_name, status, error_category, details_json, diagnostic, config_id
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      event.id,
      event.createdAt,
      event.type,
      event.sessionId,
      event.messageId,
      event.agentName,
      event.model.provider,
      event.model.model,
      event.toolCallId,
      toolName,
      event.actionCategory,
      resourceName,
      event.status,
      event.errorCategory,
      jsonString(event.details),
      diagnostic ? 1 : 0,
      configId,
    )
  if (result.changes === 0) {
    if (event.type === "session.message.content.updated") {
      updateToolNamesFromEvent(event)
    }
    return false
  }

  if (!event.sessionId) return true
  db.prepare(
    `UPDATE sessions SET last_activity_at = MAX(last_activity_at, ?),
       config_id = COALESCE(?, config_id)
     WHERE session_id = ?`,
  ).run(event.createdAt, configId, event.sessionId)

  switch (event.type) {
    case "session.forked":
      db.prepare("UPDATE sessions SET parent_id = ? WHERE session_id = ?").run(
        event.parentId,
        event.sessionId,
      )
      if (event.parentId && isDiagnosticSession(event.parentId)) {
        markDiagnostic(event.sessionId)
      }
      break
    case "session.agent.selected":
      db.prepare("UPDATE sessions SET agent_name = ? WHERE session_id = ?").run(
        event.agentName,
        event.sessionId,
      )
      if (event.agentName === ANALYZER_ID) markDiagnostic(event.sessionId)
      break
    case "session.model.selected":
      db.prepare(
        `UPDATE sessions SET model_provider = ?, model_id = ?, model_variant = ?
         WHERE session_id = ?`,
      ).run(
        event.model.provider,
        event.model.model,
        event.model.variant,
        event.sessionId,
      )
      break
    case "session.execution.started":
      db.prepare(
        `UPDATE sessions SET active_started_at = COALESCE(active_started_at, ?),
           status = 'running'
         WHERE session_id = ?`,
      ).run(event.createdAt, event.sessionId)
      break
    case "session.execution.succeeded":
    case "session.idle":
      finishExecution(event, "idle")
      break
    case "session.execution.failed":
      finishExecution(event, "failed")
      break
    case "session.execution.interrupted":
      finishExecution(event, "interrupted")
      break
    case "session.inbox.delivered":
      db.prepare(
        `UPDATE sessions SET message_count = message_count + 1
         WHERE session_id = ?`,
      ).run(event.sessionId)
      break
    case "session.step.started":
    case "session.step.first-token":
    case "session.step.ended":
    case "session.step.failed":
    case "session.retry.scheduled":
      if (event.type === "session.step.started") {
        db.prepare(
          `UPDATE sessions SET active_started_at = COALESCE(active_started_at, ?),
             status = 'running'
           WHERE session_id = ?`,
        ).run(event.createdAt, event.sessionId)
      }
      saveAgentRun(event, configId)
      if (event.type === "session.retry.scheduled" && event.errorCategory) {
        db.prepare(
          `UPDATE sessions SET error_count = error_count + 1
           WHERE session_id = ?`,
        ).run(event.sessionId)
      }
      break
    case "session.tool.called":
    case "session.tool.success":
    case "session.tool.failed":
      upsertToolCall(event, configId)
      break
    case "session.message.content.updated": {
      updateToolNamesFromEvent(event)
      if (diagnostic) markDiagnostic(event.sessionId)
      break
    }
    case "session.compaction.started":
      db.prepare(
        `UPDATE sessions SET compaction_count = compaction_count + 1
         WHERE session_id = ?`,
      ).run(event.sessionId)
      break
    case "session.compaction.failed":
      db.prepare(
        `UPDATE sessions SET error_count = error_count + 1
         WHERE session_id = ?`,
      ).run(event.sessionId)
      break
    case "session.shell.ended":
      if (event.errorCategory) {
        db.prepare(
          `UPDATE sessions SET error_count = error_count + 1
           WHERE session_id = ?`,
        ).run(event.sessionId)
      }
      break
    case "session.usage.recorded":
      recordAuxiliaryUsage(event, configId)
      break
    default:
      break
  }

  return true
}

function recordEvent(event: NormalizedEvent, configId: number | null): boolean {
  db.exec("BEGIN IMMEDIATE")
  try {
    const inserted = writeEvent(event, configId)
    db.exec("COMMIT")
    return inserted
  } catch (error) {
    try {
      db.exec("ROLLBACK")
    } catch {
      // Preserve the original write error if SQLite already rolled back.
    }
    throw error
  }
}

function prune(now = clock()): void {
  if (now - lastPrunedAt < DAY_MS) return
  const cutoff = now - RETENTION_DAYS * DAY_MS
  db.exec("BEGIN IMMEDIATE")
  try {
    let removedRows = db
      .prepare("DELETE FROM sessions WHERE last_activity_at < ?")
      .run(cutoff).changes
    removedRows += db
      .prepare(
        `DELETE FROM sessions WHERE rowid IN (
           SELECT rowid FROM sessions ORDER BY last_activity_at DESC
           LIMIT -1 OFFSET ?
         )`,
      )
      .run(MAX_SESSIONS).changes
    removedRows += db.prepare("DELETE FROM events WHERE event_at < ?").run(cutoff).changes
    removedRows += db
      .prepare(
        `DELETE FROM events WHERE rowid IN (
           SELECT rowid FROM events ORDER BY event_at DESC
           LIMIT -1 OFFSET ?
         )`,
      )
      .run(MAX_EVENTS).changes
    removedRows += db
      .prepare(
        `DELETE FROM model_requests WHERE rowid IN (
           SELECT rowid FROM model_requests
           ORDER BY COALESCE(ended_at, started_at) DESC
           LIMIT -1 OFFSET ?
         )`,
      )
      .run(MAX_DETAIL_ROWS).changes
    removedRows += db
      .prepare(
        `DELETE FROM agent_runs WHERE rowid IN (
           SELECT rowid FROM agent_runs
           ORDER BY COALESCE(ended_at, started_at) DESC
           LIMIT -1 OFFSET ?
         )`,
      )
      .run(MAX_DETAIL_ROWS).changes
    removedRows += db
      .prepare(
        `DELETE FROM tool_calls WHERE rowid IN (
           SELECT rowid FROM tool_calls
           ORDER BY COALESCE(ended_at, started_at) DESC
           LIMIT -1 OFFSET ?
         )`,
      )
      .run(MAX_DETAIL_ROWS).changes
    const retainedConfigs = `SELECT id FROM config_versions
      ORDER BY captured_at DESC LIMIT 64`
    removedRows += db
      .prepare(
        `UPDATE sessions SET config_id = NULL
         WHERE config_id IS NOT NULL AND config_id NOT IN (${retainedConfigs})`,
      )
      .run().changes
    removedRows += db
      .prepare(
        `UPDATE events SET config_id = NULL
         WHERE config_id IS NOT NULL AND config_id NOT IN (${retainedConfigs})`,
      )
      .run().changes
    removedRows += db
      .prepare(
        `UPDATE model_requests SET config_id = NULL
         WHERE config_id IS NOT NULL AND config_id NOT IN (${retainedConfigs})`,
      )
      .run().changes
    removedRows += db
      .prepare(
        `UPDATE agent_runs SET config_id = NULL
         WHERE config_id IS NOT NULL AND config_id NOT IN (${retainedConfigs})`,
      )
      .run().changes
    removedRows += db
      .prepare(
        `UPDATE tool_calls SET config_id = NULL
         WHERE config_id IS NOT NULL AND config_id NOT IN (${retainedConfigs})`,
      )
      .run().changes
    removedRows += db
      .prepare(
        `DELETE FROM config_versions
         WHERE id NOT IN (${retainedConfigs})`,
      )
      .run().changes
    if (removedRows > 0) {
      db.prepare(
        `INSERT INTO metadata(key, value) VALUES ('history_truncated', '1')
         ON CONFLICT(key) DO UPDATE SET value = '1'`,
      ).run()
    }
    db.exec("COMMIT")
    if (removedRows > 0) historyTruncated = true
  } catch (error) {
    try {
      db.exec("ROLLBACK")
    } catch {
      // Preserve the original pruning error if SQLite already rolled back.
    }
    lastPrunedAt = now
    throw error
  }
  try {
    db.exec("PRAGMA incremental_vacuum(100)")
  } catch {
    // Incremental vacuum is best-effort on SQLite builds without support.
  }
  lastPrunedAt = now
}
  backfillToolNames()

  function getStatus(): { historyTruncated: boolean } {
    return { historyTruncated }
  }

  return { recordConfig, recordEvent, prune, getStatus }
}
