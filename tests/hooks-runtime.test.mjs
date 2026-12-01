import assert from "node:assert/strict"
import test from "node:test"

import hooksPlugin, {
  createHookRuntimeState,
  enqueueHooksForEvent,
  parseHooksYaml,
  runHooksForEvent,
} from "../templates/plugins/hooks/index.ts"

test("hook actions run in the triggering session and keep agent mentions there", async () => {
  const calls = []
  const userMessages = []
  const config = parseHooksYaml(`
hooks:
  session.idle:
    - enabled: true
      skills: [security-review]
      agents: [reviewer]
      commands: [test]
      prompt: Review the current changes.
`)
  const state = createHookRuntimeState()
  const catalog = {
    agents: new Set(["reviewer"]),
    commands: new Set(["test"]),
    skills: new Set(["security-review"]),
  }
  const ctx = {
    app: { version: "2.4.1" },
    location: { directory: "/project" },
    session: {
      prompt: async (input) => {
        calls.push(["prompt", input])
        userMessages.push({ type: "user", metadata: input.metadata })
      },
      command: async (input) => calls.push(["command", input]),
      wait: async ({ sessionID }) => {
        calls.push(["wait", sessionID])
        const eventID = `generated-idle-${calls.filter(([type]) => type === "wait").length}`
        const generatedIdle = await enqueueHooksForEvent(
          ctx,
          config,
          { id: eventID, type: "session.execution.succeeded", data: { sessionID } },
          state,
          catalog,
        )
        assert.equal(generatedIdle, undefined)
      },
      context: async () => userMessages,
    },
  }

  await runHooksForEvent(
    ctx,
    config,
    { id: "event-1", type: "session.idle", data: { sessionID: "parent-session" } },
    state,
    catalog,
  )

  const command = calls.find(([type]) => type === "command")[1]
  assert.equal(command.sessionID, "parent-session")
  assert.equal(command.name, "test")
  assert.equal(command.text, "Review the current changes.")
  const prompt = calls.find(([type]) => type === "prompt")[1]
  assert.equal(prompt.sessionID, "parent-session")
  assert.deepEqual(prompt.skills, [{ id: "security-review" }])
  assert.deepEqual(prompt.agents, [{ name: "reviewer" }])
  assert.equal(prompt.text, "@reviewer\n\nReview the current changes.")
  assert.equal(prompt.metadata.opencodeSetupHooks.generated, true)
  assert.equal(calls.filter(([type]) => type === "prompt").length, 1)
  assert.equal(calls.some(([type]) => type === "create" || type === "synthetic"), false)
})
test("a prompt-only hook runs without Skills, commands, or configured agents", async () => {
  const calls = []
  const userMessages = []
  const config = parseHooksYaml(`
hooks:
  session.idle:
    - enabled: true
      prompt: Ask the user how they are.
  `)
  const state = createHookRuntimeState()
  const catalog = { agents: new Set(), commands: new Set(), skills: new Set() }
  const ctx = {
    app: { version: "2.4.1" },
    location: { directory: "/project" },
    session: {
      prompt: async (input) => {
        calls.push(["prompt", input])
        userMessages.push({ type: "user", metadata: input.metadata })
      },
      command: async () => assert.fail("prompt-only hook must not run a command"),
      wait: async ({ sessionID }) => {
        const generatedIdle = await enqueueHooksForEvent(
          ctx,
          config,
          { id: "hook-generated-success", type: "session.execution.succeeded", data: { sessionID } },
          state,
          catalog,
        )
        assert.equal(generatedIdle, undefined)
      },
      context: async () => userMessages,
    },
  }

  await runHooksForEvent(
    ctx,
    config,
    { id: "execution-event", type: "session.execution.succeeded", data: { sessionID: "parent-session" } },
    state,
    catalog,
  )

  const prompt = calls.find(([type]) => type === "prompt")[1]
  assert.equal(prompt.sessionID, "parent-session")
  assert.equal(prompt.text, "Ask the user how they are.")
  assert.equal(prompt.skills, undefined)
  assert.equal(prompt.metadata.opencodeSetupHooks.generated, true)
  assert.equal(calls.some(([type]) => type === "create" || type === "synthetic"), false)
})
test("skips hook-generated turns for every configured event type", async () => {
  let promptCount = 0
  const ctx = {
    location: { directory: "/project" },
    session: {
      context: async () => [{
        type: "user",
        metadata: {
          opencodeSetupHooks: {
            generated: true,
            event: "session.idle",
          },
        },
      }],
      prompt: async () => {
        promptCount += 1
      },
      command: async () => assert.fail("generated prompts must not dispatch commands"),
      wait: async () => {},
    },
  }
  const config = parseHooksYaml(`
hooks:
  session.idle:
    - enabled: true
      prompt: Ask the user a follow-up question.
  session.execution.succeeded:
    - enabled: true
      prompt: Ask the user another follow-up question.
`)

  const state = createHookRuntimeState()
  for (const [id, type] of [
    ["generated-idle", "session.idle"],
    ["generated-execution", "session.execution.succeeded"],
  ]) {
    const queued = await enqueueHooksForEvent(
      ctx,
      config,
      { id, type, data: { sessionID: "parent-session" } },
      state,
      { agents: new Set(["reviewer"]), commands: new Set(), skills: new Set() },
    )
    assert.equal(queued, undefined)
  }
  assert.equal(promptCount, 0)
})
test("queue backpressure can be cancelled during plugin shutdown", async () => {
  const state = createHookRuntimeState()
  state.pendingCount = 256
  const controller = new AbortController()
  const config = parseHooksYaml(`
hooks:
  session.idle:
    - enabled: true
      prompt: Handle this event.
`)
  const ctx = {
    location: { directory: "/project" },
    session: {},
  }
  const waiting = enqueueHooksForEvent(
    ctx,
    config,
    { id: "backpressured-event", type: "session.idle", data: { sessionID: "parent-session" } },
    state,
    undefined,
    controller.signal,
  )
  controller.abort()

  assert.equal(await waiting, undefined)
  assert.equal(state.queueWaiters.length, 0)
  assert.equal(state.pendingCount, 256)
})
test("hooks plugin is an opt-in V2 plugin with a YAML config file", () => {
  assert.equal(hooksPlugin.id, "hooks")
  assert.equal(typeof hooksPlugin.setup, "function")
})
test("multiple hooks for one event run sequentially in YAML order", async () => {
  const calls = []
  const ctx = {
    location: { directory: "/project" },
    session: {
      prompt: async (input) => calls.push(`prompt:${input.text}`),
      command: async () => {},
      wait: async ({ sessionID }) => calls.push(`wait:${sessionID}`),
      context: async () => [],
    },
  }
  const config = parseHooksYaml(`
hooks:
  session.idle:
    - enabled: true
      skills: [security-review]
      prompt: First hook
    - enabled: true
      agents: [reviewer]
      prompt: Second hook
`)

  await runHooksForEvent(
    ctx,
    config,
    { id: "event-order", type: "session.idle", data: { sessionID: "parent-session" } },
    createHookRuntimeState(),
    {
      agents: new Set(["reviewer"]),
      commands: new Set(),
      skills: new Set(["security-review"]),
    },
  )

  const promptTexts = calls
    .filter((call) => call.startsWith("prompt:"))
    .map((call) => call.slice("prompt:".length))
  assert.deepEqual(promptTexts, ["First hook", "@reviewer\n\nSecond hook"])
  assert.deepEqual(
    calls.filter((call) => call.startsWith("wait:")),
    ["wait:parent-session", "wait:parent-session"],
  )
})
test("same-session events queue in order instead of being dropped while a hook is active", async () => {
  const calls = []
  let markFirstWait
  let releaseFirstWait
  let waitCount = 0
  const firstWaitStarted = new Promise((resolve) => {
    markFirstWait = resolve
  })
  const firstWaitGate = new Promise((resolve) => {
    releaseFirstWait = resolve
  })
  const ctx = {
    location: { directory: "/project" },
    session: {
      prompt: async ({ text }) => calls.push(`prompt:${text}`),
      command: async () => {},
      wait: async ({ sessionID }) => {
        calls.push(`wait:${sessionID}`)
        waitCount += 1
        if (waitCount === 1) {
          markFirstWait()
          await firstWaitGate
        }
      },
      context: async () => [],
    },
  }
  const config = parseHooksYaml(`
hooks:
  session.idle:
    - enabled: true
      prompt: Inspect this event.
`)
  const state = createHookRuntimeState()
  const firstRun = runHooksForEvent(
    ctx,
    config,
    { id: "queued-event-1", type: "session.idle", data: { sessionID: "parent-session" } },
    state,
    { agents: new Set(), commands: new Set(), skills: new Set() },
  )

  await firstWaitStarted
  const queued = await enqueueHooksForEvent(
    ctx,
    config,
    { id: "queued-event-2", type: "session.idle", data: { sessionID: "parent-session" } },
    state,
    { agents: new Set(), commands: new Set(), skills: new Set() },
  )
  assert.ok(queued)
  assert.equal(state.pendingCount, 1)

  releaseFirstWait()
  await Promise.all([firstRun, queued.done])
  assert.deepEqual(
    calls.filter((call) => call.startsWith("prompt:")),
    ["prompt:Inspect this event.", "prompt:Inspect this event."],
  )
  assert.deepEqual(
    calls.filter((call) => call.startsWith("wait:")),
    ["wait:parent-session", "wait:parent-session"],
  )
  assert.equal(state.seenEvents.has("queued-event-1"), true)
  assert.equal(state.seenEvents.has("queued-event-2"), true)
  assert.equal(state.pendingCount, 0)
  assert.equal(state.activeCount, 0)
})
test("refreshes Skills, commands, and agents for each dispatched event", async () => {
  let catalogAvailable = false
  let agentReads = 0
  let commandReads = 0
  let skillReads = 0
  const calls = []
  const ctx = {
    location: { directory: "/project" },
    agent: {
      list: async () => {
        agentReads += 1
        return { data: catalogAvailable ? [{ id: "reviewer" }] : [] }
      },
    },
    command: {
      list: async () => {
        commandReads += 1
        return { data: catalogAvailable ? [{ name: "test" }] : [] }
      },
    },
    skill: {
      list: async () => {
        skillReads += 1
        return { data: catalogAvailable ? [{ id: "manual-review" }] : [] }
      },
    },
    session: {
      prompt: async (input) => calls.push(["prompt", input]),
      command: async (input) => calls.push(["command", input]),
      wait: async () => {},
      context: async () => [],
    },
  }
  const config = parseHooksYaml(`
hooks:
  session.idle:
    - enabled: true
      skills: [manual-review]
      commands: [test]
      agents: [reviewer]
`)
  const state = createHookRuntimeState()

  await runHooksForEvent(
    ctx,
    config,
    { id: "catalog-event-1", type: "session.idle", data: { sessionID: "parent-session" } },
    state,
  )
  assert.equal(calls.length, 0)

  catalogAvailable = true
  await runHooksForEvent(
    ctx,
    config,
    { id: "catalog-event-2", type: "session.idle", data: { sessionID: "parent-session" } },
    state,
  )

  assert.equal(agentReads, 2)
  assert.equal(commandReads, 2)
  assert.equal(skillReads, 2)
  assert.equal(calls.find(([type]) => type === "command")[1].sessionID, "parent-session")
  assert.equal(calls.find(([type]) => type === "prompt")[1].sessionID, "parent-session")
  assert.deepEqual(calls.find(([type]) => type === "prompt")[1].agents, [{ name: "reviewer" }])
  assert.deepEqual(
    calls.find(([type]) => type === "prompt")[1].skills,
    [{ id: "manual-review" }],
  )
  assert.equal(calls.find(([type]) => type === "command")[1].name, "test")
})
