import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { DatabaseSync } from "node:sqlite"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

import { createAnalyzerStore, createAnalyzerToolDefinitions, normalizeAnalyzerFilters, normalizeEvent } from "../templates/plugins/analyzer/index.ts"
import { DIAGNOSTICS, memoryStore, PROJECT_ID, RANGE, rawEvent, save, startSession } from "./analyzer-helpers.mjs"

test("empty database returns bounded empty results and unknown metrics", (t) => {
  const { store } = memoryStore(t)
  const summary = store.summary(RANGE, DIAGNOSTICS)
  assert.equal(summary.sessions.count, 0)
  assert.equal(summary.requests.count, 0)
  assert.deepEqual(summary.toolNameCoverage, {
    totalCalls: 0,
    namedCalls: 0,
    unnamedCalls: 0,
  })
  assert.equal(summary.requests.metrics.input.observedTotal, null)
  assert.equal(summary.requests.metrics.input.observedRequests, 0)
  assert.deepEqual(summary.tools, [])
  assert.deepEqual(summary.errors, [])
  assert.deepEqual(store.patterns(RANGE).possibleCycles, [])
  assert.deepEqual(store.details({ ...RANGE, kind: "session", id: "missing" }).events, [])
})
test("registered Analyzer tools are bounded, read-only, and agent-scoped", async (t) => {
  const { store, db } = memoryStore(t)
  startSession(store)
  const tools = createAnalyzerToolDefinitions(() => store, DIAGNOSTICS, () => {})
  assert.deepEqual(
    tools.map((tool) => tool.name),
    ["summary", "patterns", "details"],
  )
  for (const tool of tools) {
    assert.equal(tool.options.namespace, "analyzer")
    assert.equal(tool.options.codemode, false)
    assert.equal(tool.input.additionalProperties, false)
  }

  const before = db.prepare("SELECT COUNT(*) AS count FROM events").get().count
  const denied = await tools[0].execute(RANGE, { agent: "developer" })
  assert.equal(JSON.parse(denied.content).error, "analyzer_agent_only")
  const empty = await tools[0].execute(RANGE, { agent: "analyzer" })
  assert.equal(JSON.parse(empty.content).sessions.count, 1)
  const detail = await tools[2].execute(
    { ...RANGE, kind: "session", id: "session-1" },
    { agent: "analyzer" },
  )
  assert.equal(JSON.parse(detail.content).session.sessionId, "session-1")
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM events").get().count, before)

  const unavailable = createAnalyzerToolDefinitions(() => null, {
    ...DIAGNOSTICS,
    database: "unavailable",
  }, () => {})
  const result = await unavailable[0].execute(RANGE, { agent: "analyzer" })
  assert.equal(JSON.parse(result.content).error, "analyzer_database_unavailable")
})
test("filters are clamped and result limits are bounded", () => {
  const filters = normalizeAnalyzerFilters(
    {
      period_days: 100_000,
      from: 10_000,
      to: 100_000,
      limit: 10_000,
      agent: "developer",
    },
    20_000,
  )
  assert.equal(filters.periodDays, 365)
  assert.equal(filters.from, 10_000)
  assert.equal(filters.to, 20_000)
  assert.equal(filters.limit, 100)
  assert.equal(filters.agent, "developer")
})
test("concurrent Node processes can migrate and write to one WAL database", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "analyzer-concurrency-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const databasePath = join(directory, "data.sqlite")
  const setup = new DatabaseSync(databasePath)
  setup.exec("PRAGMA busy_timeout = 2500")
  setup.exec("PRAGMA journal_mode = WAL")
  setup.exec("PRAGMA foreign_keys = ON")
  createAnalyzerStore(setup, PROJECT_ID)
  setup.close()

  const analyzerUrl = import.meta.resolve("../templates/plugins/analyzer/index.ts")
  const childSource = `
    import { DatabaseSync } from "node:sqlite";
    const plugin = await import(${JSON.stringify(analyzerUrl)});
    const db = new DatabaseSync(process.argv[1]);
    db.exec("PRAGMA busy_timeout = 2500");
    db.exec("PRAGMA journal_mode = WAL");
    db.exec("PRAGMA foreign_keys = ON");
    const store = plugin.createAnalyzerStore(db, ${JSON.stringify(PROJECT_ID)});
    for (let i = 0; i < 40; i++) {
      const event = plugin.normalizeEvent({
        id: process.argv[2] + "-" + i,
        created: Date.now() + i,
        type: "config.updated",
        data: {},
      });
      store.recordEvent(event, null);
    }
    db.close();
  `

  function runWriter(label) {
    return new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        ["--experimental-strip-types", "--input-type=module", "-e", childSource, databasePath, label],
        { env: { ...process.env, NODE_NO_WARNINGS: "1" }, stdio: "ignore" },
      )
      child.once("error", reject)
      child.once("exit", (code) => {
        if (code === 0) resolve()
        else reject(new Error(`Analyzer test writer exited with ${code}`))
      })
    })
  }

  await Promise.all([runWriter("writer-a"), runWriter("writer-b")])
  const result = new DatabaseSync(databasePath)
  assert.equal(result.prepare("SELECT COUNT(*) AS count FROM events").get().count, 80)
  result.close()
})
