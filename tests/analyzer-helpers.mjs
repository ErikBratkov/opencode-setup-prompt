import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { createAnalyzerStore, normalizeEvent } from "../templates/plugins/analyzer/index.ts"

export const PROJECT_ID = "test-project"
export const RANGE = { period_days: 7, from: 0, to: 10_000 }
export const DIAGNOSTICS = {
  database: "ready",
  capture: "healthy",
  lostEvents: 0,
  lastErrorCategory: null,
  walEnabled: true,
  startedAt: 1,
  historyTruncated: false,
}

export function rawEvent(type, id, created, data = {}) {
  return { id, created, type, data }
}

export function save(store, event, mcpServers) {
  const normalized = normalizeEvent(event, mcpServers)
  assert.ok(normalized, `Expected ${event.type} to be normalized`)
  return store.recordEvent(normalized, null)
}

export function memoryStore(t, clock = () => 10_000, mcpServers = []) {
  const db = new DatabaseSync(":memory:")
  db.exec("PRAGMA foreign_keys = ON")
  const store = createAnalyzerStore(db, PROJECT_ID, clock, () => mcpServers)
  t.after(() => db.close())
  return { db, store }
}

export function startSession(store, sessionId = "session-1", agent = "developer") {
  save(
    store,
    rawEvent("session.created", `${sessionId}-created`, 1_000, {
      sessionID: sessionId,
      projectID: PROJECT_ID,
      agent,
      model: { providerID: "local", id: "coder" },
    }),
  )
}
