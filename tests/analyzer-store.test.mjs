import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import test from "node:test"

import {
  createAnalyzerStore,
  normalizeEvent,
} from "../templates/plugins/analyzer/index.ts"
import { DIAGNOSTICS, memoryStore, PROJECT_ID, RANGE, rawEvent, save, startSession } from "./analyzer-helpers.mjs"

test("migrations are repeatable and model metrics are not double-counted", (t) => {
  const { db, store } = memoryStore(t)
  assert.equal(db.prepare("PRAGMA user_version").get().user_version, 1)
  db.exec("DROP INDEX idx_events_session_message_type_time")
  createAnalyzerStore(db, PROJECT_ID, () => 10_000)
  assert.equal(
    db
      .prepare(
        `SELECT COUNT(*) AS count FROM sqlite_master
         WHERE type = 'index' AND name = ?`,
      )
      .get("idx_events_session_message_type_time").count,
    1,
  )

  startSession(store)
  save(store, rawEvent("session.execution.started", "execution-start", 1_100, {
    sessionID: "session-1",
  }))
  save(store, rawEvent("session.step.started", "step-start-1", 1_200, {
    sessionID: "session-1",
    assistantMessageID: "message-1",
    agent: "developer",
    model: { providerID: "local", id: "coder" },
    started: 1_200,
  }))
  const completed = rawEvent("session.step.ended", "step-end-1", 1_400, {
    sessionID: "session-1",
    assistantMessageID: "message-1",
    finish: "stop",
    cost: 0.1,
    tokens: {
      input: 10,
      output: 2,
      reasoning: 0,
      cache: { read: 1, write: 0 },
    },
  })
  assert.equal(save(store, completed), true)
  assert.equal(save(store, completed), false)
  save(store, { ...completed, id: "step-end-duplicate-delivery" })

  save(store, rawEvent("session.step.started", "step-start-2", 1_500, {
    sessionID: "session-1",
    assistantMessageID: "message-2",
    agent: "developer",
    model: { providerID: "local", id: "coder" },
    started: 1_500,
  }))
  save(store, rawEvent("session.step.ended", "step-end-2", 1_600, {
    sessionID: "session-1",
    assistantMessageID: "message-2",
    finish: "stop",
  }))
  save(store, rawEvent("session.usage.recorded", "usage-generate", 1_650, {
    sessionID: "session-1",
    source: "generate",
    cost: 0.02,
    tokens: {
      input: 4,
      output: 1,
      reasoning: 0,
      cache: { read: 0, write: 0 },
    },
  }))
  save(store, rawEvent("session.usage.updated", "usage-total", 1_660, {
    sessionID: "session-1",
    cost: 500,
    tokens: {
      input: 999,
      output: 999,
      reasoning: 999,
      cache: { read: 999, write: 999 },
    },
  }))

  const retry = rawEvent("session.retry.scheduled", "retry-1", 1_670, {
    sessionID: "session-1",
    assistantMessageID: "message-1",
    attempt: 2,
    error: { type: "provider.timeout", message: "private error detail" },
  })
  save(store, retry)
  save(store, retry)
  save(store, rawEvent("session.execution.succeeded", "execution-end", 1_800, {
    sessionID: "session-1",
  }))

  const refreshedStore = createAnalyzerStore(db, PROJECT_ID, () => 10_000)
  assert.equal(refreshedStore.summary(RANGE, DIAGNOSTICS).requests.count, 3)
  const summary = store.summary(RANGE, DIAGNOSTICS)
  assert.equal(summary.sessions.count, 1)
  assert.equal(summary.sessions.messages, 2)
  assert.equal(summary.sessions.byStatus[0].status, "idle")
  assert.equal(summary.sessions.observedActiveMs, 700)
  assert.equal(summary.requests.count, 3)
  assert.equal(summary.requests.retries, 1)
  assert.deepEqual(summary.requests.metrics.input, {
    observedTotal: 14,
    observedRequests: 2,
    totalRequests: 3,
  })
  assert.equal(summary.requests.metrics.durationMs.observedRequests, 2)

  const modelDetails = store.details({
    ...RANGE,
    kind: "model",
    id: "local/coder",
  })
  assert.equal(modelDetails.provider, "local")
  assert.equal(modelDetails.model, "coder")
  assert.equal(modelDetails.requests.length, 2)

  const detail = store.details({ ...RANGE, kind: "session", id: "session-1" })
  assert.equal(detail.session.status, "idle")
  assert.ok(detail.events.every((event) => event.sessionId === "session-1"))
  assert.doesNotMatch(JSON.stringify(detail), /private error detail/)
})
test("a database from a newer schema version is preserved", (t) => {
  const db = new DatabaseSync(":memory:")
  t.after(() => db.close())
  db.exec("PRAGMA user_version = 2")
  assert.throws(() => createAnalyzerStore(db, PROJECT_ID), /database_schema_newer/)
  assert.equal(db.prepare("PRAGMA user_version").get().user_version, 2)
  assert.equal(
    db
      .prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE name = 'sessions'")
      .get().count,
    0,
  )
})

test("failed schema migration rolls back tables created earlier in the transaction", (t) => {
  const db = new DatabaseSync(":memory:")
  t.after(() => db.close())
  db.exec("CREATE TABLE events (id TEXT)")

  assert.throws(() => createAnalyzerStore(db, PROJECT_ID), /no such column: session_id/)

  assert.equal(db.prepare("PRAGMA user_version").get().user_version, 0)
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name = 'sessions'").get()
      .count,
    0,
  )
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'").get()
      .count,
    0,
  )
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name = 'events'").get()
      .count,
    1,
  )
})

test("failed event inserts roll back session creation and earlier event writes", (t) => {
  const db = new DatabaseSync(":memory:")
  t.after(() => db.close())
  db.exec("PRAGMA foreign_keys = ON")
  let failEventInsert = false
  const transactionalDb = {
    exec: (sql) => db.exec(sql),
    prepare(sql) {
      const statement = db.prepare(sql)
      return {
        all: (...parameters) => statement.all(...parameters),
        get: (...parameters) => statement.get(...parameters),
        run: (...parameters) => {
          if (failEventInsert && sql.includes("INSERT OR IGNORE INTO events")) {
            failEventInsert = false
            throw new Error("injected_event_insert_failure")
          }
          return statement.run(...parameters)
        },
      }
    },
  }
  const store = createAnalyzerStore(transactionalDb, PROJECT_ID, () => 10_000)
  const initialEvent = normalizeEvent(
    rawEvent("session.created", "initial-created", 1_000, {
      sessionID: "session-initial",
      projectID: PROJECT_ID,
      agent: "developer",
    }),
  )
  assert.ok(initialEvent)
  store.recordEvent(initialEvent, null)

  const failedEvent = normalizeEvent(
    rawEvent("session.created", "failed-created", 2_000, {
      sessionID: "session-failed",
      projectID: PROJECT_ID,
      agent: "developer",
    }),
  )
  assert.ok(failedEvent)
  failEventInsert = true
  assert.throws(
    () => store.recordEvent(failedEvent, null),
    /injected_event_insert_failure/,
  )

  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM sessions WHERE session_id = ?")
      .get("session-failed").count,
    0,
  )
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM events WHERE event_id = ?")
      .get("failed-created").count,
    0,
  )
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM sessions").get().count,
    1,
  )
})
test("tool calls are deduplicated, summarized, and never persist raw arguments or results", (t) => {
  const { db, store } = memoryStore(t)
  startSession(store)
  save(store, rawEvent("session.step.started", "start-read", 1_100, {
    sessionID: "session-1",
    assistantMessageID: "message-1",
    agent: "developer",
    model: { providerID: "local", id: "coder" },
    started: 1_100,
  }))
  save(store, rawEvent("session.message.content.updated", "tool-name", 1_150, {
    sessionID: "session-1",
    messageID: "message-1",
    content: [{
      type: "tool",
      id: "call-1",
      name: "read",
      executed: true,
      state: { status: "running", input: { path: "private-marker" }, metadata: {} },
    }],
  }))
  const called = rawEvent("session.tool.called", "tool-called", 1_200, {
    sessionID: "session-1",
    assistantMessageID: "message-1",
    id: "call-1",
    input: { path: "private-marker", token: "secret-marker" },
    executed: true,
  })
  assert.equal(save(store, called), true)
  assert.equal(save(store, called), false)
  save(store, rawEvent("session.tool.success", "tool-success", 1_300, {
    sessionID: "session-1",
    assistantMessageID: "message-1",
    id: "call-1",
    content: [{ type: "text", text: "private-result-marker" }],
    executed: true,
  }))

  const summary = store.summary(RANGE, DIAGNOSTICS)
  assert.equal(summary.sessions.toolCalls, 1)
  assert.equal(summary.tools[0].name, "read")
  assert.equal(summary.tools[0].calls, 1)
  assert.equal(summary.tools[0].succeeded, 1)
  assert.deepEqual(summary.toolNameCoverage, {
    totalCalls: 1,
    namedCalls: 1,
    unnamedCalls: 0,
  })

  const tables = [
    "metadata",
    "config_versions",
    "sessions",
    "agent_runs",
    "model_requests",
    "tool_calls",
    "events",
  ]
  const serialized = JSON.stringify(
    tables.map((table) => db.prepare(`SELECT * FROM ${table}`).all()),
  )
  assert.doesNotMatch(serialized, /private-marker|secret-marker|private-result-marker/)
  assert.doesNotMatch(JSON.stringify(store.details({ ...RANGE, kind: "tool", id: "read" })), /marker/)
})
test("tool names are resolved when message content arrives after the call event", (t) => {
  const { store } = memoryStore(t)
  startSession(store)
  save(store, rawEvent("session.tool.called", "tool-called-late-name", 1_200, {
    sessionID: "session-1",
    assistantMessageID: "message-1",
    id: "call-1",
    input: {},
    executed: true,
  }))

  const beforeName = store.summary(RANGE, DIAGNOSTICS)
  assert.equal(beforeName.tools[0].name, null)
  assert.deepEqual(beforeName.toolNameCoverage, {
    totalCalls: 1,
    namedCalls: 0,
    unnamedCalls: 1,
  })

  save(store, rawEvent("session.message.content.updated", "tool-name-late", 1_250, {
    sessionID: "session-1",
    messageID: "message-1",
    content: [
      {
        type: "tool",
        id: "other-call",
        name: "grep",
        executed: true,
        state: { status: "running" },
      },
      {
        type: "tool",
        id: "call-1",
        name: "read",
        executed: true,
        state: { status: "running" },
      },
    ],
  }))

  const summary = store.summary(RANGE, DIAGNOSTICS)
  assert.equal(summary.tools.length, 1)
  assert.equal(summary.tools[0].name, "read")
  assert.deepEqual(summary.toolNameCoverage, {
    totalCalls: 1,
    namedCalls: 1,
    unnamedCalls: 0,
  })
  const toolDetail = store.details({ ...RANGE, kind: "tool", id: "read" })
  assert.equal(toolDetail.calls[0].tool, "read")
  const sessionDetail = store.details({ ...RANGE, kind: "session", id: "session-1" })
  const callEvent = sessionDetail.events.find((event) => event.type === "session.tool.called")
  assert.equal(callEvent.tool, "read")
})
test("previously collected tool names are backfilled from message events on startup", (t) => {
  const { db, store } = memoryStore(t)
  startSession(store)
  save(store, rawEvent("session.message.content.updated", "tool-name-before-call", 1_150, {
    sessionID: "session-1",
    messageID: "message-1",
    content: [{
      type: "tool",
      id: "call-1",
      name: "read",
      executed: true,
      state: { status: "running" },
    }],
  }))
  save(store, rawEvent("session.tool.called", "tool-called-before-backfill", 1_200, {
    sessionID: "session-1",
    assistantMessageID: "message-1",
    id: "call-1",
    input: {},
    executed: true,
  }))

  db.prepare(
    `UPDATE tool_calls SET tool_name = NULL, category = 'unknown'
     WHERE session_id = ? AND message_id = ? AND tool_call_id = ?`,
  ).run("session-1", "message-1", "call-1")
  db.prepare(
    `UPDATE events SET tool_name = NULL, action_category = 'unknown'
     WHERE session_id = ? AND message_id = ? AND tool_call_id = ?
       AND type = 'session.tool.called'`,
  ).run("session-1", "message-1", "call-1")
  db.prepare("DELETE FROM metadata WHERE key = ?").run("tool_name_backfill_v1")

  const reopened = createAnalyzerStore(db, PROJECT_ID, () => 10_000)
  const summary = reopened.summary(RANGE, DIAGNOSTICS)
  assert.equal(summary.tools[0].name, "read")
  assert.deepEqual(summary.toolNameCoverage, {
    totalCalls: 1,
    namedCalls: 1,
    unnamedCalls: 0,
  })
  const detail = reopened.details({ ...RANGE, kind: "session", id: "session-1" })
  const callEvent = detail.events.find((event) => event.type === "session.tool.called")
  assert.equal(callEvent.tool, "read")
})
test("patterns aggregate repeated shapes, cycles, errors, compaction, and delegation", (t) => {
  const { store } = memoryStore(t)
  startSession(store)
  const sequence = ["read", "grep", "read", "grep", "read"]
  sequence.forEach((name, index) => {
    const messageId = `message-${index}`
    const callId = `call-${index}`
    const at = 1_100 + index * 100
    save(store, rawEvent("session.step.started", `step-${index}`, at, {
      sessionID: "session-1",
      assistantMessageID: messageId,
      agent: "developer",
      model: { providerID: "local", id: "coder" },
      started: at,
    }))
    save(store, rawEvent("session.message.content.updated", `content-${index}`, at + 1, {
      sessionID: "session-1",
      messageID: messageId,
      content: [{
        type: "tool",
        id: callId,
        name,
        executed: true,
        state: { status: "running", input: {}, metadata: {} },
      }],
    }))
    save(store, rawEvent("session.tool.called", `called-${index}`, at + 2, {
      sessionID: "session-1",
      assistantMessageID: messageId,
      id: callId,
      input: { path: `/src/${index}` },
      executed: true,
    }))
    const failed = name === "grep" ? "session.tool.failed" : "session.tool.success"
    save(store, rawEvent(failed, `finished-${index}`, at + 50, {
      sessionID: "session-1",
      assistantMessageID: messageId,
      id: callId,
      content: [{ type: "text", text: "not persisted" }],
      executed: true,
      ...(failed === "session.tool.failed"
        ? { error: { type: "permission.denied", message: "not persisted" } }
        : {}),
    }))
  })
  save(store, rawEvent("session.compaction.started", "compact-1", 1_700, {
    sessionID: "session-1",
    reason: "auto",
  }))
  save(store, rawEvent("session.skill.activated", "skill-activation", 1_650, {
    sessionID: "session-1",
    id: "python-skills",
    name: "Python",
    text: "skill-content-secret",
  }))
  save(store, rawEvent("session.shell.started", "test-command", 1_675, {
    sessionID: "session-1",
    shell: { command: "npm run test -- token=command-secret", cwd: "/private/project" },
  }))
  save(store, rawEvent("session.compaction.started", "compact-2", 1_800, {
    sessionID: "session-1",
    reason: "auto",
  }))
  save(store, rawEvent("session.created", "child-session", 1_900, {
    sessionID: "child-1",
    projectID: PROJECT_ID,
    parentID: "session-1",
    agent: "reviewer",
  }))

  const patterns = store.patterns(RANGE)
  const summary = store.summary(RANGE, DIAGNOSTICS)
  assert.ok(patterns.repeatedArgumentShapes.some((item) => item.tool === "read" && item.occurrences === 3))
  assert.ok(patterns.possibleCycles.some((item) => item.sequence.join(",") === "read,grep,read"))
  assert.ok(patterns.repeatedFailures.some((item) => item.category === "permission"))
  assert.equal(patterns.frequentCompaction[0].occurrences, 2)
  assert.equal(patterns.repeatedDelegation.length, 0)
  assert.equal(summary.skills[0].id, "python-skills")
  assert.equal(summary.checks[0].category, "test")
  assert.doesNotMatch(
    JSON.stringify(store.details({ ...RANGE, kind: "session", id: "session-1" })),
    /skill-content-secret|command-secret|private\/project/,
  )

  save(store, rawEvent("session.created", "child-session-2", 1_950, {
    sessionID: "child-2",
    projectID: PROJECT_ID,
    parentID: "session-1",
    agent: "reviewer",
  }))
  const afterDelegation = store.patterns(RANGE)
  assert.equal(afterDelegation.repeatedDelegation[0].childSessions, 2)
})
test("Analyzer diagnostic sessions and their descendants are excluded from normal metrics", (t) => {
  const { store } = memoryStore(t)
  startSession(store, "analyzer-session", "analyzer")
  save(store, rawEvent("session.step.started", "analyzer-step", 1_100, {
    sessionID: "analyzer-session",
    assistantMessageID: "analyzer-message",
    agent: "analyzer",
    model: { providerID: "local", id: "coder" },
    started: 1_100,
  }))
  save(store, rawEvent("session.step.ended", "analyzer-step-end", 1_200, {
    sessionID: "analyzer-session",
    assistantMessageID: "analyzer-message",
    finish: "stop",
    cost: 1,
    tokens: {
      input: 100,
      output: 100,
      reasoning: 0,
      cache: { read: 0, write: 0 },
    },
  }))
  save(store, rawEvent("session.forked", "analyzer-fork", 1_300, {
    sessionID: "analyzer-child",
    parentID: "analyzer-session",
    boundary: { type: "tool" },
  }))
  save(store, rawEvent("session.step.started", "child-step", 1_400, {
    sessionID: "analyzer-child",
    assistantMessageID: "child-message",
    agent: "reviewer",
    model: { providerID: "local", id: "coder" },
    started: 1_400,
  }))

  const summary = store.summary(RANGE, DIAGNOSTICS)
  assert.equal(summary.sessions.count, 0)
  assert.equal(summary.requests.count, 0)
  assert.deepEqual(summary.tools, [])

  const detail = store.details({ ...RANGE, kind: "session", id: "analyzer-session" })
  assert.equal(detail.session.diagnostic, true)
})
test("retention prunes old rows and reports truncated history", (t) => {
  const now = 1_000_000_000_000
  const { db, store } = memoryStore(t, () => now)
  const old = now - 100 * 24 * 60 * 60 * 1000
  save(store, rawEvent("session.created", "old-session", old, {
    sessionID: "old-session",
    projectID: PROJECT_ID,
    agent: "developer",
  }))
  save(store, rawEvent("session.execution.started", "old-event", old + 1, {
    sessionID: "old-session",
  }))

  store.prune(now)
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM sessions").get().count, 0)
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM events").get().count, 0)
  assert.equal(store.getStatus().historyTruncated, true)
})
