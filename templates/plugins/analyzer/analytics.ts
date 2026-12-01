import {
  integerValue,
  record,
  stringValue,
} from "./shared.ts"
import type {
  AnalyzerDiagnostics,
  AnalyzerFilters,
  JsonRecord,
  SqlDatabase,
  SqlRow,
} from "./shared.ts"

const DAY_MS = 24 * 60 * 60 * 1000

function boundedLimit(value: unknown, fallback = 50, maximum = 100): number {
  const number = integerValue(value)
  if (number === null) return fallback
  return Math.max(1, Math.min(maximum, number))
}

function safeFilterString(value: unknown): string | null {
  return stringValue(value, 200)
}

export function normalizeAnalyzerFilters(input: unknown, now = Date.now()): AnalyzerFilters {
  const source = record(input)
  const periodDays = Math.max(1, Math.min(365, integerValue(source.period_days) ?? 7))
  const defaultFrom = now - periodDays * DAY_MS
  const from = integerValue(source.from) ?? defaultFrom
  const to = Math.min(integerValue(source.to) ?? now, now)
  const fromBounded = Math.max(0, Math.min(from, to))
  const configId = integerValue(source.config_id)
  return {
    from: fromBounded,
    to: Math.max(fromBounded, to),
    periodDays,
    sessionId: safeFilterString(source.session_id),
    agent: safeFilterString(source.agent),
    provider: safeFilterString(source.provider),
    model: safeFilterString(source.model),
    tool: safeFilterString(source.tool),
    errorCategory: safeFilterString(source.error_category),
    configId,
    limit: boundedLimit(source.limit),
  }
}

function queryWhere(
  filters: AnalyzerFilters,
  fields: {
    time: string
    session?: string
    agent?: string
    provider?: string
    model?: string
    tool?: string
    error?: string
    config?: string
    diagnostic?: string
  },
): { sql: string; parameters: unknown[] } {
  const clauses = [`${fields.time} >= ?`, `${fields.time} <= ?`]
  const parameters: unknown[] = [filters.from, filters.to]
  if (fields.diagnostic) clauses.push(`${fields.diagnostic} = 0`)
  const optional: Array<[string | null, string | undefined]> = [
    [filters.sessionId, fields.session],
    [filters.agent, fields.agent],
    [filters.provider, fields.provider],
    [filters.model, fields.model],
    [filters.tool, fields.tool],
    [filters.errorCategory, fields.error],
  ]
  for (const [value, field] of optional) {
    if (value !== null && field) {
      clauses.push(`${field} = ?`)
      parameters.push(value)
    }
  }
  if (filters.configId !== null && fields.config) {
    clauses.push(`${fields.config} = ?`)
    parameters.push(filters.configId)
  }
  return { sql: clauses.join(" AND "), parameters }
}

function nullableNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

function publicTokenTotals(row: SqlRow): JsonRecord {
  const totalRequests = integerValue(row.request_count) ?? 0
  const metric = (name: string): JsonRecord => ({
    observedTotal: nullableNumber(row[`${name}_total`]),
    observedRequests: integerValue(row[`${name}_known`]) ?? 0,
    totalRequests,
  })
  return {
    input: metric("input_tokens"),
    output: metric("output_tokens"),
    reasoning: metric("reasoning_tokens"),
    cacheRead: metric("cache_read_tokens"),
    cacheWrite: metric("cache_write_tokens"),
    cost: {
      observedTotal: nullableNumber(row.cost_total),
      observedRequests: integerValue(row.cost_known) ?? 0,
      totalRequests,
    },
    durationMs: {
      observedAverage: nullableNumber(row.duration_average),
      observedRequests: integerValue(row.duration_known) ?? 0,
      totalRequests,
    },
  }
}

function buildRequestAggregates(
  db: SqlDatabase,
  filters: AnalyzerFilters,
  groupBy: "agent_name" | "provider, model",
): JsonRecord[] {
  const where = queryWhere(filters, {
    time: "COALESCE(started_at, ended_at)",
    agent: "agent_name",
    provider: "provider",
    model: "model",
    session: "session_id",
    config: "config_id",
    diagnostic: "diagnostic",
  })
  const groupColumns = groupBy
  const rows = db
    .prepare(
      `SELECT ${groupColumns},
        COUNT(*) AS request_count,
        SUM(input_tokens) AS input_tokens_total,
        COUNT(input_tokens) AS input_tokens_known,
        SUM(output_tokens) AS output_tokens_total,
        COUNT(output_tokens) AS output_tokens_known,
        SUM(reasoning_tokens) AS reasoning_tokens_total,
        COUNT(reasoning_tokens) AS reasoning_tokens_known,
        SUM(cache_read_tokens) AS cache_read_tokens_total,
        COUNT(cache_read_tokens) AS cache_read_tokens_known,
        SUM(cache_write_tokens) AS cache_write_tokens_total,
        COUNT(cache_write_tokens) AS cache_write_tokens_known,
        SUM(cost) AS cost_total,
        COUNT(cost) AS cost_known,
        AVG(duration_ms) AS duration_average,
        COUNT(duration_ms) AS duration_known,
        SUM(retry_count) AS retries
       FROM model_requests
       WHERE ${where.sql}
       GROUP BY ${groupColumns}
       ORDER BY request_count DESC
       LIMIT ?`,
    )
    .all(...where.parameters, filters.limit)
  return rows.map((row) => ({
    ...(groupBy === "agent_name"
      ? { agent: stringValue(row.agent_name) }
      : {
          provider: stringValue(row.provider),
          model: stringValue(row.model),
        }),
    requests: integerValue(row.request_count) ?? 0,
    retries: integerValue(row.retries) ?? 0,
    metrics: publicTokenTotals(row),
  }))
}

function safeJsonParse(value: unknown): unknown {
  if (typeof value !== "string") return null
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

export function safeSessionRow(row: SqlRow): JsonRecord {
  return {
    sessionId: stringValue(row.session_id),
    projectId: stringValue(row.project_id),
    parentId: stringValue(row.parent_id),
    createdAt: integerValue(row.created_at),
    lastActivityAt: integerValue(row.last_activity_at),
    activeMs: integerValue(row.active_ms),
    status: stringValue(row.status),
    agent: stringValue(row.agent_name),
    model: {
      provider: stringValue(row.model_provider),
      id: stringValue(row.model_id),
      variant: stringValue(row.model_variant),
    },
    messages: integerValue(row.message_count) ?? 0,
    toolCalls: integerValue(row.tool_count) ?? 0,
    failureEvents: integerValue(row.error_count) ?? 0,
    compactions: integerValue(row.compaction_count) ?? 0,
    interruptions: integerValue(row.interruption_count) ?? 0,
    diagnostic: integerValue(row.diagnostic) === 1,
    configId: integerValue(row.config_id),
  }
}

export function safeEventRow(row: SqlRow): JsonRecord {
  return {
    eventId: stringValue(row.event_id),
    timestamp: integerValue(row.event_at),
    type: stringValue(row.type),
    sessionId: stringValue(row.session_id),
    messageId: stringValue(row.message_id),
    agent: stringValue(row.agent_name),
    provider: stringValue(row.provider),
    model: stringValue(row.model),
    toolCallId: stringValue(row.tool_call_id),
    tool: stringValue(row.tool_name),
    category: stringValue(row.action_category),
    resource: stringValue(row.resource_name),
    status: stringValue(row.status),
    errorCategory: stringValue(row.error_category),
    details: safeJsonParse(row.details_json),
    configId: integerValue(row.config_id),
  }
}

export function safeAgentRunRow(row: SqlRow): JsonRecord {
  return {
    sessionId: stringValue(row.session_id),
    messageId: stringValue(row.message_id),
    agent: stringValue(row.agent_name),
    model: {
      provider: stringValue(row.model_provider),
      id: stringValue(row.model_id),
    },
    startedAt: integerValue(row.started_at),
    firstTokenAt: integerValue(row.first_token_at),
    endedAt: integerValue(row.ended_at),
    durationMs: integerValue(row.duration_ms),
    status: stringValue(row.status),
    retries: integerValue(row.retry_count) ?? 0,
    toolCalls: integerValue(row.tool_calls) ?? 0,
    failureEvents: integerValue(row.error_count) ?? 0,
    metrics: {
      inputTokens: nullableNumber(row.input_tokens),
      outputTokens: nullableNumber(row.output_tokens),
      reasoningTokens: nullableNumber(row.reasoning_tokens),
      cacheReadTokens: nullableNumber(row.cache_read_tokens),
      cacheWriteTokens: nullableNumber(row.cache_write_tokens),
      cost: nullableNumber(row.cost),
    },
    configId: integerValue(row.config_id),
  }
}

export function safeModelRequestRow(row: SqlRow): JsonRecord {
  return {
    source: stringValue(row.source),
    sessionId: stringValue(row.session_id),
    messageId: stringValue(row.message_id),
    agent: stringValue(row.agent_name),
    provider: stringValue(row.provider),
    model: stringValue(row.model),
    variant: stringValue(row.variant),
    startedAt: integerValue(row.started_at),
    endedAt: integerValue(row.ended_at),
    durationMs: integerValue(row.duration_ms),
    status: stringValue(row.status),
    retries: integerValue(row.retry_count) ?? 0,
    metrics: {
      inputTokens: nullableNumber(row.input_tokens),
      outputTokens: nullableNumber(row.output_tokens),
      reasoningTokens: nullableNumber(row.reasoning_tokens),
      cacheReadTokens: nullableNumber(row.cache_read_tokens),
      cacheWriteTokens: nullableNumber(row.cache_write_tokens),
      cost: nullableNumber(row.cost),
    },
    configId: integerValue(row.config_id),
  }
}

export function safeToolCallRow(row: SqlRow): JsonRecord {
  return {
    sessionId: stringValue(row.session_id),
    messageId: stringValue(row.message_id),
    callId: stringValue(row.tool_call_id),
    tool: stringValue(row.tool_name),
    category: stringValue(row.category),
    agent: stringValue(row.agent_name),
    startedAt: integerValue(row.started_at),
    endedAt: integerValue(row.ended_at),
    durationMs: integerValue(row.duration_ms),
    status: stringValue(row.status),
    errorCategory: stringValue(row.error_category),
    retryCount: integerValue(row.retry_count),
    argumentShapeFingerprint: stringValue(row.args_fingerprint, 64),
    inputBytes: integerValue(row.input_bytes),
    outputBytes: integerValue(row.output_bytes),
    inputSizeCapped: integerValue(row.input_size_capped) === 1,
    outputSizeCapped: integerValue(row.output_size_capped) === 1,
    configId: integerValue(row.config_id),
  }
}

export function createAnalyzerAnalytics(
  db: SqlDatabase,
  projectId: string,
  clock: () => number,
  getHistoryTruncated: () => boolean,
) {
  function summary(input: unknown, diagnostics: AnalyzerDiagnostics): JsonRecord {
    const filters = normalizeAnalyzerFilters(input, clock())
    const sessionWhere = queryWhere(filters, {
      time: "last_activity_at",
      session: "session_id",
      agent: "agent_name",
      provider: "model_provider",
      model: "model_id",
      diagnostic: "diagnostic",
    })
    const requestWhere = queryWhere(filters, {
      time: "COALESCE(started_at, ended_at)",
      session: "session_id",
      agent: "agent_name",
      provider: "provider",
      model: "model",
      config: "config_id",
      diagnostic: "diagnostic",
    })
    const toolWhere = queryWhere(filters, {
      time: "COALESCE(started_at, ended_at)",
      session: "session_id",
      agent: "agent_name",
      tool: "tool_name",
      config: "config_id",
      diagnostic: "diagnostic",
    })
    const eventWhere = queryWhere(filters, {
      time: "event_at",
      session: "session_id",
      agent: "agent_name",
      error: "error_category",
      config: "config_id",
      diagnostic: "diagnostic",
    })
    const activityWhere = queryWhere(filters, {
      time: "event_at",
      session: "session_id",
      agent: "agent_name",
      config: "config_id",
      diagnostic: "diagnostic",
    })
    const sessionStats = db
      .prepare(
        `SELECT COUNT(*) AS sessions,
           SUM(message_count) AS messages,
           SUM(tool_count) AS tool_calls,
           SUM(error_count) AS errors,
           SUM(compaction_count) AS compactions,
           SUM(interruption_count) AS interruptions,
           SUM(active_ms + CASE WHEN active_started_at IS NULL THEN 0
             ELSE MAX(0, ? - active_started_at) END) AS active_ms,
           SUM(CASE WHEN created_at IS NULL THEN NULL
             ELSE MAX(0, last_activity_at - created_at) END) AS observed_span_ms
         FROM sessions WHERE ${sessionWhere.sql}`,
      )
      .get(clock(), ...sessionWhere.parameters)
    const statusRows = db
      .prepare(
        `SELECT status, COUNT(*) AS count FROM sessions
         WHERE ${sessionWhere.sql} GROUP BY status`,
      )
      .all(...sessionWhere.parameters)
    const requestTotal = db
      .prepare(
        `SELECT COUNT(*) AS request_count,
           SUM(input_tokens) AS input_tokens_total,
           COUNT(input_tokens) AS input_tokens_known,
           SUM(output_tokens) AS output_tokens_total,
           COUNT(output_tokens) AS output_tokens_known,
           SUM(reasoning_tokens) AS reasoning_tokens_total,
           COUNT(reasoning_tokens) AS reasoning_tokens_known,
           SUM(cache_read_tokens) AS cache_read_tokens_total,
           COUNT(cache_read_tokens) AS cache_read_tokens_known,
           SUM(cache_write_tokens) AS cache_write_tokens_total,
           COUNT(cache_write_tokens) AS cache_write_tokens_known,
           SUM(cost) AS cost_total,
           COUNT(cost) AS cost_known,
           AVG(duration_ms) AS duration_average,
           COUNT(duration_ms) AS duration_known,
           SUM(retry_count) AS retries
         FROM model_requests WHERE ${requestWhere.sql}`,
      )
      .get(...requestWhere.parameters)
    const toolRows = db
      .prepare(
        `SELECT tool_name, category, COUNT(*) AS calls,
           SUM(CASE WHEN status = 'succeeded' THEN 1 ELSE 0 END) AS succeeded,
           SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
           SUM(CASE WHEN status IN ('running', 'unknown') THEN 1 ELSE 0 END) AS unfinished,
           AVG(duration_ms) AS duration_average,
           COUNT(duration_ms) AS duration_known,
           AVG(input_bytes) AS input_bytes_average,
           AVG(output_bytes) AS output_bytes_average,
           SUM(input_size_capped) AS input_size_capped_calls,
           SUM(output_size_capped) AS output_size_capped_calls
         FROM tool_calls WHERE ${toolWhere.sql}
         GROUP BY tool_name, category ORDER BY calls DESC LIMIT ?`,
      )
      .all(...toolWhere.parameters, Math.min(filters.limit, 50))
    const toolNameCoverage = db
      .prepare(
        `SELECT COUNT(*) AS total_calls, COUNT(tool_name) AS named_calls
         FROM tool_calls WHERE ${toolWhere.sql}`,
      )
      .get(...toolWhere.parameters)
    const totalToolCalls = integerValue(toolNameCoverage?.total_calls) ?? 0
    const namedToolCalls = integerValue(toolNameCoverage?.named_calls) ?? 0
    const modelRows = buildRequestAggregates(db, filters, "provider, model")
    const agentRows = buildRequestAggregates(db, filters, "agent_name")
    const errorRows = db
      .prepare(
        `SELECT error_category, COUNT(*) AS occurrences,
           COUNT(DISTINCT session_id) AS sessions
         FROM events WHERE ${eventWhere.sql} AND error_category IS NOT NULL
         GROUP BY error_category ORDER BY occurrences DESC LIMIT ?`,
      )
      .all(...eventWhere.parameters, Math.min(filters.limit, 50))
    const skillRows = db
      .prepare(
        `SELECT resource_name, COUNT(*) AS activations,
           COUNT(DISTINCT session_id) AS sessions
         FROM events
         WHERE ${activityWhere.sql}
           AND type = 'session.skill.activated'
           AND resource_name IS NOT NULL
         GROUP BY resource_name ORDER BY activations DESC LIMIT ?`,
      )
      .all(...activityWhere.parameters, Math.min(filters.limit, 50))
    const checkStartRows = db
      .prepare(
        `SELECT action_category, COUNT(*) AS commands,
           COUNT(DISTINCT session_id) AS sessions
         FROM events
         WHERE ${activityWhere.sql}
           AND type = 'session.shell.started'
           AND action_category IN ('test', 'lint_or_typecheck', 'build')
         GROUP BY action_category ORDER BY commands DESC`,
      )
      .all(...activityWhere.parameters)
    const checkEndRows = db
      .prepare(
        `SELECT action_category, COUNT(*) AS completed,
           SUM(CASE WHEN error_category IS NOT NULL THEN 1 ELSE 0 END) AS failed,
           SUM(CASE WHEN status = 'timeout' THEN 1 ELSE 0 END) AS timeouts,
           SUM(CASE WHEN status = 'killed' THEN 1 ELSE 0 END) AS killed
         FROM events
         WHERE ${activityWhere.sql}
           AND type = 'session.shell.ended'
           AND action_category IN ('test', 'lint_or_typecheck', 'build')
         GROUP BY action_category`,
      )
      .all(...activityWhere.parameters)
    const delegationRows = db
      .prepare(
        `SELECT parent_id, COUNT(*) AS child_sessions,
           SUM(active_ms) AS child_active_ms
         FROM sessions
         WHERE parent_id IS NOT NULL AND last_activity_at >= ?
           AND last_activity_at <= ? AND diagnostic = 0
         GROUP BY parent_id ORDER BY child_sessions DESC LIMIT ?`,
      )
      .all(filters.from, filters.to, Math.min(filters.limit, 50))
    return {
      period: { from: filters.from, to: filters.to, days: filters.periodDays },
      filters: {
        sessionId: filters.sessionId,
        agent: filters.agent,
        provider: filters.provider,
        model: filters.model,
        tool: filters.tool,
        configId: filters.configId,
      },
      capture: {
        ...diagnostics,
        liveEventsOnly: true,
        historyTruncated: getHistoryTruncated(),
        observedCoverage: getCoverage(),
      },
      sessions: {
        count: integerValue(sessionStats?.sessions) ?? 0,
        messages: integerValue(sessionStats?.messages) ?? 0,
        toolCalls: integerValue(sessionStats?.tool_calls) ?? 0,
        failureEvents: integerValue(sessionStats?.errors) ?? 0,
        compactions: integerValue(sessionStats?.compactions) ?? 0,
        interruptions: integerValue(sessionStats?.interruptions) ?? 0,
        observedActiveMs: nullableNumber(sessionStats?.active_ms),
        observedSpanMs: nullableNumber(sessionStats?.observed_span_ms),
        byStatus: statusRows.map((row) => ({
          status: stringValue(row.status) ?? "unknown",
          count: integerValue(row.count) ?? 0,
        })),
      },
      requests: {
        count: integerValue(requestTotal?.request_count) ?? 0,
        retries: integerValue(requestTotal?.retries) ?? 0,
        metrics: publicTokenTotals(requestTotal ?? {}),
      },
      agents: agentRows,
      models: modelRows,
      tools: toolRows.map((row) => ({
        name: stringValue(row.tool_name),
        category: stringValue(row.category),
        calls: integerValue(row.calls) ?? 0,
        succeeded: integerValue(row.succeeded) ?? 0,
        failed: integerValue(row.failed) ?? 0,
        unfinished: integerValue(row.unfinished) ?? 0,
        durationMs: {
          observedAverage: nullableNumber(row.duration_average),
          observedCalls: integerValue(row.duration_known) ?? 0,
        },
        inputBytesObservedAverage: nullableNumber(row.input_bytes_average),
        outputBytesObservedAverage: nullableNumber(row.output_bytes_average),
        sizeCappedCalls:
          (integerValue(row.input_size_capped_calls) ?? 0) +
          (integerValue(row.output_size_capped_calls) ?? 0),
      })),
      toolNameCoverage: {
        totalCalls: totalToolCalls,
        namedCalls: namedToolCalls,
        unnamedCalls: Math.max(0, totalToolCalls - namedToolCalls),
      },
      errors: errorRows.map((row) => ({
        category: stringValue(row.error_category),
        occurrences: integerValue(row.occurrences) ?? 0,
        sessions: integerValue(row.sessions) ?? 0,
      })),
      skills: skillRows.map((row) => ({
        id: stringValue(row.resource_name),
        activations: integerValue(row.activations) ?? 0,
        sessions: integerValue(row.sessions) ?? 0,
      })),
      checks: checkStartRows.map((row) => {
        const outcome = checkEndRows.find(
          (item) => item.action_category === row.action_category,
        )
        return {
        category: stringValue(row.action_category),
        observedCommands: integerValue(row.commands) ?? 0,
        sessions: integerValue(row.sessions) ?? 0,
        observedEnds: integerValue(outcome?.completed) ?? 0,
        failures: integerValue(outcome?.failed) ?? 0,
        timeouts: integerValue(outcome?.timeouts) ?? 0,
        killed: integerValue(outcome?.killed) ?? 0,
        }
      }),
      delegation: delegationRows.map((row) => ({
        parentSessionId: stringValue(row.parent_id),
        childSessions: integerValue(row.child_sessions) ?? 0,
        observedChildActiveMs: nullableNumber(row.child_active_ms),
      })),
    }
  }

  function patterns(input: unknown): JsonRecord {
    const filters = normalizeAnalyzerFilters(input, clock())
    const toolWhere = queryWhere(filters, {
      time: "COALESCE(started_at, ended_at)",
      session: "session_id",
      agent: "agent_name",
      tool: "tool_name",
      config: "config_id",
      diagnostic: "diagnostic",
    })
    const eventWhere = queryWhere(filters, {
      time: "event_at",
      session: "session_id",
      agent: "agent_name",
      error: "error_category",
      config: "config_id",
      diagnostic: "diagnostic",
    })
    const repeated = db
      .prepare(
        `SELECT tool_name, agent_name, args_fingerprint,
           COUNT(*) AS calls, COUNT(DISTINCT session_id) AS sessions,
           MIN(started_at) AS first_at, MAX(started_at) AS last_at,
           GROUP_CONCAT(DISTINCT session_id) AS session_ids
         FROM tool_calls
         WHERE ${toolWhere.sql} AND args_fingerprint IS NOT NULL
         GROUP BY tool_name, agent_name, args_fingerprint
         HAVING COUNT(*) >= 3
         ORDER BY calls DESC LIMIT ?`,
      )
      .all(...toolWhere.parameters, Math.min(filters.limit, 50))
    const failures = db
      .prepare(
        `SELECT tool_name, agent_name, error_category,
           COUNT(*) AS failures, COUNT(DISTINCT session_id) AS sessions,
           GROUP_CONCAT(DISTINCT session_id) AS session_ids
         FROM tool_calls
         WHERE ${toolWhere.sql} AND status = 'failed'
         GROUP BY tool_name, agent_name, error_category
         HAVING COUNT(*) >= 2
         ORDER BY failures DESC LIMIT ?`,
      )
      .all(...toolWhere.parameters, Math.min(filters.limit, 50))
    const cycles = db
      .prepare(
        `WITH ordered AS (
           SELECT session_id, tool_name, agent_name, started_at,
             LAG(tool_name, 1) OVER (
               PARTITION BY session_id ORDER BY started_at, message_id, tool_call_id
             ) AS previous_tool,
             LAG(tool_name, 2) OVER (
               PARTITION BY session_id ORDER BY started_at, message_id, tool_call_id
             ) AS before_previous_tool
           FROM tool_calls
           WHERE ${toolWhere.sql} AND tool_name IS NOT NULL
         )
         SELECT session_id, agent_name, before_previous_tool, previous_tool,
           tool_name, COUNT(*) AS occurrences
         FROM ordered
         WHERE before_previous_tool = tool_name
           AND previous_tool IS NOT NULL
           AND previous_tool != tool_name
         GROUP BY session_id, agent_name, before_previous_tool, previous_tool, tool_name
         ORDER BY occurrences DESC LIMIT ?`,
      )
      .all(...toolWhere.parameters, Math.min(filters.limit, 50))
    const compactions = db
      .prepare(
        `SELECT session_id, COUNT(*) AS occurrences,
           MIN(event_at) AS first_at, MAX(event_at) AS last_at
         FROM events WHERE ${eventWhere.sql}
           AND type = 'session.compaction.started'
         GROUP BY session_id HAVING COUNT(*) >= 2
         ORDER BY occurrences DESC LIMIT ?`,
      )
      .all(...eventWhere.parameters, Math.min(filters.limit, 50))
    const errors = db
      .prepare(
        `SELECT error_category, COUNT(*) AS occurrences,
           COUNT(DISTINCT session_id) AS sessions,
           GROUP_CONCAT(DISTINCT session_id) AS session_ids
         FROM events WHERE ${eventWhere.sql} AND error_category IS NOT NULL
         GROUP BY error_category HAVING COUNT(*) >= 2
         ORDER BY occurrences DESC LIMIT ?`,
      )
      .all(...eventWhere.parameters, Math.min(filters.limit, 50))
    const delegations = db
      .prepare(
        `SELECT parent_id, COUNT(*) AS child_sessions,
           GROUP_CONCAT(session_id) AS child_ids
         FROM sessions
         WHERE parent_id IS NOT NULL AND last_activity_at >= ?
           AND last_activity_at <= ? AND diagnostic = 0
         GROUP BY parent_id HAVING COUNT(*) >= 2
         ORDER BY child_sessions DESC LIMIT ?`,
      )
      .all(filters.from, filters.to, Math.min(filters.limit, 50))
    return {
      period: { from: filters.from, to: filters.to, days: filters.periodDays },
      repeatedArgumentShapes: repeated.map((row) => ({
        tool: stringValue(row.tool_name),
        agent: stringValue(row.agent_name),
        occurrences: integerValue(row.calls) ?? 0,
        sessions: integerValue(row.sessions) ?? 0,
        firstAt: integerValue(row.first_at),
        lastAt: integerValue(row.last_at),
        sessionIds: stringValue(row.session_ids, 500)?.split(",").slice(0, 10) ?? [],
        fingerprint: stringValue(row.args_fingerprint, 64),
        note: "The fingerprint covers argument structure, not argument values.",
      })),
      repeatedFailures: failures.map((row) => ({
        tool: stringValue(row.tool_name),
        agent: stringValue(row.agent_name),
        category: stringValue(row.error_category),
        occurrences: integerValue(row.failures) ?? 0,
        sessions: integerValue(row.sessions) ?? 0,
        sessionIds: stringValue(row.session_ids, 500)?.split(",").slice(0, 10) ?? [],
      })),
      possibleCycles: cycles.map((row) => ({
        sessionId: stringValue(row.session_id),
        agent: stringValue(row.agent_name),
        sequence: [
          stringValue(row.before_previous_tool),
          stringValue(row.previous_tool),
          stringValue(row.tool_name),
        ],
        occurrences: integerValue(row.occurrences) ?? 0,
      })),
      frequentCompaction: compactions.map((row) => ({
        sessionId: stringValue(row.session_id),
        occurrences: integerValue(row.occurrences) ?? 0,
        firstAt: integerValue(row.first_at),
        lastAt: integerValue(row.last_at),
      })),
      repeatedErrorCategories: errors.map((row) => ({
        category: stringValue(row.error_category),
        occurrences: integerValue(row.occurrences) ?? 0,
        sessions: integerValue(row.sessions) ?? 0,
        sessionIds: stringValue(row.session_ids, 500)?.split(",").slice(0, 10) ?? [],
      })),
      repeatedDelegation: delegations.map((row) => ({
        parentSessionId: stringValue(row.parent_id),
        childSessions: integerValue(row.child_sessions) ?? 0,
        childSessionIds: stringValue(row.child_ids, 500)?.split(",").slice(0, 10) ?? [],
      })),
      limits: {
        exactToolArgumentsStored: false,
        exactToolOutputStored: false,
        exactPromptOrResponseStored: false,
      },
    }
  }

  function details(input: unknown): JsonRecord {
    const source = record(input)
    const filters = normalizeAnalyzerFilters(input, clock())
    const kind = stringValue(source.kind, 40) ?? "session"
    const id = safeFilterString(source.id)
    const limit = filters.limit

    if (kind === "config") {
      const rows = id
        ? db
            .prepare(
              `SELECT id, fingerprint, captured_at, opencode_version,
                 summary_json, files_json
               FROM config_versions
               WHERE project_id = ? AND captured_at >= ? AND captured_at <= ?
                 AND (fingerprint = ? OR CAST(id AS TEXT) = ?)
               ORDER BY captured_at DESC LIMIT ?`,
            )
            .all(projectId, filters.from, filters.to, id, id, limit)
        : db
            .prepare(
              `SELECT id, fingerprint, captured_at, opencode_version,
                 summary_json, files_json
               FROM config_versions
               WHERE project_id = ? AND captured_at >= ? AND captured_at <= ?
               ORDER BY captured_at DESC LIMIT ?`,
            )
            .all(projectId, filters.from, filters.to, limit)
      return {
        kind,
        versions: rows.map((row) => ({
          id: integerValue(row.id),
          fingerprint: stringValue(row.fingerprint, 64),
          capturedAt: integerValue(row.captured_at),
          openCodeVersion: stringValue(row.opencode_version),
          summary: safeJsonParse(row.summary_json),
          files: safeJsonParse(row.files_json),
        })),
      }
    }

    if (kind === "session") {
      const sessionId = filters.sessionId ?? id
      if (!sessionId) return { kind, session: null, events: [] }
      const session = db
        .prepare(
          `SELECT session_id, project_id, parent_id, created_at, last_activity_at,
             active_ms, status, agent_name, model_provider, model_id, model_variant,
             message_count, tool_count, error_count, compaction_count,
             interruption_count, diagnostic, config_id
           FROM sessions WHERE session_id = ?`,
        )
        .get(sessionId)
      const events = db
        .prepare(
          `SELECT event_id, event_at, type, session_id, message_id, agent_name, provider, model,
             tool_call_id, tool_name, action_category, resource_name, status, error_category,
             details_json, config_id
           FROM events WHERE session_id = ? AND event_at >= ? AND event_at <= ?
             AND diagnostic = 0
           ORDER BY event_at DESC LIMIT ?`,
        )
        .all(sessionId, filters.from, filters.to, limit)
      return {
        kind,
        session: session ? safeSessionRow(session) : null,
        events: events.map(safeEventRow),
      }
    }

    if (kind === "agent") {
      const agent = filters.agent ?? id
      if (!agent) return { kind, agent: null, runs: [] }
      const where = queryWhere({ ...filters, agent }, {
        time: "COALESCE(started_at, ended_at)",
        session: "session_id",
        agent: "agent_name",
        config: "config_id",
        diagnostic: "diagnostic",
      })
      const rows = db
        .prepare(
          `SELECT session_id, message_id, agent_name, model_provider, model_id,
             started_at, first_token_at, ended_at, duration_ms, status, retry_count,
             tool_calls, error_count, input_tokens, output_tokens, reasoning_tokens,
             cache_read_tokens, cache_write_tokens, cost, config_id
           FROM agent_runs WHERE ${where.sql}
           ORDER BY started_at DESC LIMIT ?`,
        )
        .all(...where.parameters, limit)
      return { kind, agent, runs: rows.map(safeAgentRunRow) }
    }

    if (kind === "model") {
      const requestedModel = filters.model ?? id
      const separator = requestedModel?.indexOf("/") ?? -1
      const provider =
        filters.provider ??
        (separator > 0 ? requestedModel?.slice(0, separator) ?? null : null)
      const model =
        separator > 0 && filters.provider === null
          ? requestedModel?.slice(separator + 1) ?? null
          : requestedModel
      const where = queryWhere({ ...filters, model, provider }, {
        time: "COALESCE(started_at, ended_at)",
        session: "session_id",
        agent: "agent_name",
        provider: "provider",
        model: "model",
        config: "config_id",
        diagnostic: "diagnostic",
      })
      const rows = db
        .prepare(
          `SELECT request_id, session_id, message_id, source, agent_name, provider,
             model, variant, started_at, ended_at, duration_ms, status, retry_count,
             input_tokens, output_tokens, reasoning_tokens, cache_read_tokens,
             cache_write_tokens, cost, config_id
           FROM model_requests WHERE ${where.sql}
           ORDER BY COALESCE(started_at, ended_at) DESC LIMIT ?`,
        )
        .all(...where.parameters, limit)
      return { kind, provider, model, requests: rows.map(safeModelRequestRow) }
    }

    if (kind === "tool") {
      const tool = filters.tool ?? id
      const where = queryWhere({ ...filters, tool }, {
        time: "COALESCE(started_at, ended_at)",
        session: "session_id",
        agent: "agent_name",
        tool: "tool_name",
        config: "config_id",
        diagnostic: "diagnostic",
      })
      const rows = db
        .prepare(
          `SELECT session_id, message_id, tool_call_id, tool_name, category,
             agent_name, started_at, ended_at, duration_ms, status, error_category,
              retry_count, args_fingerprint, input_bytes, output_bytes,
              input_size_capped, output_size_capped, config_id
           FROM tool_calls WHERE ${where.sql}
           ORDER BY COALESCE(started_at, ended_at) DESC LIMIT ?`,
        )
        .all(...where.parameters, limit)
      return { kind, tool, calls: rows.map(safeToolCallRow) }
    }

    if (kind === "error") {
      const category = filters.errorCategory ?? id
      const where = queryWhere({ ...filters, errorCategory: category }, {
        time: "event_at",
        session: "session_id",
        agent: "agent_name",
        error: "error_category",
        config: "config_id",
        diagnostic: "diagnostic",
      })
      const rows = db
        .prepare(
          `SELECT event_id, event_at, type, session_id, message_id, agent_name,
             tool_name, action_category, resource_name, status, error_category,
             details_json, config_id
           FROM events WHERE ${where.sql}
           ORDER BY event_at DESC LIMIT ?`,
        )
        .all(...where.parameters, limit)
      return { kind, category, events: rows.map(safeEventRow) }
    }

    if (kind === "pattern") return { kind, patterns: patterns(input) }
    return { kind, error: "unsupported_detail_kind" }
  }

  function getCoverage(): JsonRecord {
    const row = db
      .prepare(
        `SELECT MIN(event_at) AS first_event_at, MAX(event_at) AS last_event_at,
           COUNT(*) AS event_count
         FROM events WHERE diagnostic = 0`,
      )
      .get()
    return {
      firstEventAt: integerValue(row?.first_event_at),
      lastEventAt: integerValue(row?.last_event_at),
      eventCount: integerValue(row?.event_count) ?? 0,
    }
  }

  return { summary, patterns, details, getCoverage }
}
