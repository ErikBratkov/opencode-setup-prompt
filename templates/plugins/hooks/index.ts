import {
  enabledHookEvents,
  eventTypesForHooks,
  hasActions,
  parseHooksYaml,
  usesExecutionSuccessForIdle,
} from "./config.ts"
import type { HookDefinition, HooksConfig } from "./config.ts"

export {
  enabledHookEvents,
  eventTypesForHooks,
  hasActions,
  parseHooksYaml,
  SUPPORTED_EVENT_TYPES,
  usesExecutionSuccessForIdle,
} from "./config.ts"
export type { HookDefinition, HooksConfig } from "./config.ts"

import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"

const CONFIG_URL = new URL("./hooks.yml", import.meta.url)
const HOOK_METADATA_KEY = "opencodeSetupHooks"
const MAX_REMEMBERED_IDS = 2_000
const MAX_ACTIVE_HOOKS = 4
const MAX_PENDING_HOOK_EVENTS = 256
const MAX_PENDING_PER_SESSION = 32

interface HookEvent {
  id?: unknown
  type?: unknown
  data?: unknown
  location?: unknown
}

interface HookPluginContext {
  app?: { version?: string }
  agent: { list(): Promise<unknown> }
  command: { list(): Promise<unknown> }
  skill: { list(): Promise<unknown> }
  event: {
    subscribe(input: {
      types: string[]
      signal: AbortSignal
    }): AsyncIterable<unknown>
  }
  session: {
    context(input: { sessionID: string }): Promise<unknown>
    prompt(input: {
      sessionID: string
      text: string
      skills?: Array<{ id: string }>
      agents?: Array<{ name: string }>
      metadata?: Record<string, unknown>
      delivery?: "steer" | "queue"
    }): Promise<unknown>
    command(input: {
      sessionID: string
      name: string
      text: string
      skills?: Array<{ id: string }>
      agents?: Array<{ name: string }>
      delivery?: "steer" | "queue"
    }): Promise<unknown>
    wait(input: { sessionID: string }): Promise<unknown>
  }
}

export interface HookCatalog {
  agents: Set<string> | null
  commands: Set<string> | null
  skills: Set<string> | null
}

export interface HookRuntimeState {
  hookGeneratedRuns: Map<string, number>
  seenEvents: Set<string>
  seenEventOrder: string[]
  queuedEventIDs: Set<string>
  sessionQueues: Map<string, Promise<void>>
  pendingBySession: Map<string, number>
  queueWaiters: Array<() => void>
  activeWaiters: Array<() => void>
  pendingCount: number
  activeSessions: Set<string>
  activeCount: number
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function stringValue(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : null
}

function unwrap(value: unknown): unknown {
  const wrapped = record(value)
  return wrapped.data !== undefined ? wrapped.data : value
}

function responseArray(value: unknown): unknown[] {
  const unwrapped = unwrap(value)
  if (Array.isArray(unwrapped)) return unwrapped
  const nested = record(unwrapped).data
  return Array.isArray(nested) ? nested : []
}

export function createHookRuntimeState(): HookRuntimeState {
  return {
    hookGeneratedRuns: new Map(),
    seenEvents: new Set(),
    seenEventOrder: [],
    queuedEventIDs: new Set(),
    sessionQueues: new Map(),
    pendingBySession: new Map(),
    queueWaiters: [],
    activeWaiters: [],
    pendingCount: 0,
    activeSessions: new Set(),
    activeCount: 0,
  }
}

function hookGroupsForEvent(
  ctx: HookPluginContext,
  config: HooksConfig,
  eventType: string,
): Array<{ configuredEvent: string; hooks: HookDefinition[] }> {
  // OpenCode 2.4.x publishes completed turns as execution.succeeded rather than idle.
  const configuredEvents =
    usesExecutionSuccessForIdle(stringValue(ctx.app?.version) ?? undefined) &&
      eventType === "session.execution.succeeded"
      ? ["session.execution.succeeded", "session.idle"]
      : [eventType]
  return configuredEvents
    .map((configuredEvent) => ({
      configuredEvent,
      hooks:
        config.hooks[configuredEvent]?.filter((hook) => hook.enabled && hasActions(hook)) ?? [],
    }))
    .filter(({ hooks }) => hooks.length > 0)
}

function setFromResponse(value: unknown, key: "id" | "name"): Set<string> {
  return new Set(
    responseArray(value)
      .map((item) => stringValue(record(item)[key]))
      .filter((item): item is string => item !== null),
  )
}

async function readCatalog(
  read: () => Promise<unknown>,
  key: "id" | "name",
  label: string,
): Promise<Set<string> | null> {
  try {
    return setFromResponse(await read(), key)
  } catch (error) {
    console.warn(`[Hooks] Could not read available ${label}; ID validation is skipped.`, error)
    return null
  }
}

export async function loadHookCatalog(ctx: HookPluginContext): Promise<HookCatalog> {
  const [agents, commands, skills] = await Promise.all([
    readCatalog(() => ctx.agent.list(), "id", "agents"),
    readCatalog(() => ctx.command.list(), "name", "commands"),
    readCatalog(() => ctx.skill.list(), "id", "Skills"),
  ])
  return { agents, commands, skills }
}

function queueIsFull(state: HookRuntimeState, sessionID: string): boolean {
  return (
    state.pendingCount >= MAX_PENDING_HOOK_EVENTS ||
    (state.pendingBySession.get(sessionID) ?? 0) >= MAX_PENDING_PER_SESSION
  )
}

async function waitForQueueCapacity(
  state: HookRuntimeState,
  sessionID: string,
  signal?: AbortSignal,
): Promise<boolean> {
  while (queueIsFull(state, sessionID)) {
    if (signal?.aborted) return false
    await new Promise<void>((resolve) => {
      const wake = () => {
        signal?.removeEventListener("abort", wake)
        const index = state.queueWaiters.indexOf(wake)
        if (index >= 0) state.queueWaiters.splice(index, 1)
        resolve()
      }
      state.queueWaiters.push(wake)
      signal?.addEventListener("abort", wake, { once: true })
    })
  }
  return !signal?.aborted
}

function notifyQueueWaiters(state: HookRuntimeState): void {
  for (const resolve of state.queueWaiters.splice(0)) resolve()
}

async function acquireActiveSlot(state: HookRuntimeState): Promise<void> {
  if (state.activeCount < MAX_ACTIVE_HOOKS && state.activeWaiters.length === 0) {
    state.activeCount += 1
    return
  }
  await new Promise<void>((resolve) => state.activeWaiters.push(resolve))
}

function releaseActiveSlot(state: HookRuntimeState): void {
  const next = state.activeWaiters.shift()
  if (next) {
    next()
    return
  }
  state.activeCount = Math.max(0, state.activeCount - 1)
}

function available(id: string, values: Set<string> | null): boolean {
  return values === null || values.has(id)
}

function eventHasHookMetadata(event: HookEvent): boolean {
  const data = record(event.data)
  const metadata = record(data.metadata)
  const hookMetadata = record(metadata[HOOK_METADATA_KEY])
  return metadata[HOOK_METADATA_KEY] === true || hookMetadata.generated === true
}

function rememberBounded(set: Set<string>, order: string[], id: string): void {
  if (set.has(id)) return
  set.add(id)
  order.push(id)
  while (order.length > MAX_REMEMBERED_IDS) {
    const oldest = order.shift()
    if (oldest) set.delete(oldest)
  }
}

function markHookGeneratedRun(state: HookRuntimeState, sessionID: string): void {
  state.hookGeneratedRuns.set(
    sessionID,
    (state.hookGeneratedRuns.get(sessionID) ?? 0) + 1,
  )
}

function forgetHookGeneratedRun(state: HookRuntimeState, sessionID: string): void {
  const remaining = (state.hookGeneratedRuns.get(sessionID) ?? 1) - 1
  if (remaining <= 0) state.hookGeneratedRuns.delete(sessionID)
  else state.hookGeneratedRuns.set(sessionID, remaining)
}

function suppressHookGeneratedEvent(
  state: HookRuntimeState,
  eventType: string,
  sessionID: string,
): boolean {
  const count = state.hookGeneratedRuns.get(sessionID)
  if (!count) return false
  if (
    eventType === "session.execution.succeeded" ||
    eventType === "session.execution.failed" ||
    eventType === "session.execution.interrupted"
  ) {
    forgetHookGeneratedRun(state, sessionID)
  }
  return true
}

async function lastUserMessageIsHookGenerated(
  ctx: HookPluginContext,
  sessionID: string,
): Promise<boolean> {
  try {
    const messages = responseArray(await ctx.session.context({ sessionID }))
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = record(messages[index])
      const info = record(message.info)
      const role =
        stringValue(message.type) ??
        stringValue(info.type) ??
        stringValue(message.role) ??
        stringValue(info.role)
      if (role !== "user") continue

      const metadata = record(message.metadata ?? info.metadata)
      const hookMetadata = record(metadata[HOOK_METADATA_KEY])
      return metadata[HOOK_METADATA_KEY] === true || hookMetadata.generated === true
    }
  } catch (error) {
    console.warn(`[Hooks] Could not inspect the latest message in session ${sessionID}.`, error)
  }
  return false
}

function defaultPrompt(eventType: string, skills: string[]): string {
  const attached =
    skills.length > 0 ? ` Use the attached Skills: ${skills.join(", ")}.` : ""
  return `Run the configured OpenCode hook for event "${eventType}". Inspect the relevant project state as needed.${attached} Return a concise response in this conversation. Do not modify project files unless the active agent's normal instructions and permissions allow it.`
}

function mentionAgent(prompt: string, agentID: string | undefined): string {
  return agentID ? `@${agentID}\n\n${prompt}` : prompt
}

async function runGeneratedCommand(
  ctx: HookPluginContext,
  sessionID: string,
  command: string,
  text: string,
  state: HookRuntimeState,
): Promise<void> {
  // The command API has no message-metadata input, so suppress its events until idle.
  markHookGeneratedRun(state, sessionID)
  try {
    await ctx.session.command({ sessionID, name: command, text, delivery: "queue" })
    await ctx.session.wait({ sessionID })
  } catch (error) {
    forgetHookGeneratedRun(state, sessionID)
    throw error
  }
}

async function runHookPrompt(
  ctx: HookPluginContext,
  sessionID: string,
  sourceEvent: string,
  prompt: string,
  agentID: string | undefined,
  skills: string[],
): Promise<void> {
  await ctx.session.prompt({
    sessionID,
    text: mentionAgent(prompt, agentID),
    ...(skills.length > 0 ? { skills: skills.map((id) => ({ id })) } : {}),
    ...(agentID ? { agents: [{ name: agentID }] } : {}),
    // Stored with the user message, but not included in model context.
    metadata: {
      [HOOK_METADATA_KEY]: {
        generated: true,
        triggeringSessionID: sessionID,
        event: sourceEvent,
      },
    },
    delivery: "queue",
  })
  await ctx.session.wait({ sessionID })
}

async function runHookTarget(
  ctx: HookPluginContext,
  sessionID: string,
  sourceEvent: string,
  hook: HookDefinition,
  agentID: string | undefined,
  skills: string[],
  commands: string[],
  state: HookRuntimeState,
): Promise<void> {
  const prompt = hook.prompt?.trim() || defaultPrompt(sourceEvent, skills)
  for (const command of commands) {
    await runGeneratedCommand(ctx, sessionID, command, hook.prompt?.trim() ?? "", state)
  }

  if (skills.length > 0 || commands.length === 0 || hook.agents.length > 0) {
    await runHookPrompt(ctx, sessionID, sourceEvent, prompt, agentID, skills)
  }
}

async function executeHooksForEvent(
  ctx: HookPluginContext,
  config: HooksConfig,
  rawEvent: unknown,
  state: HookRuntimeState,
  catalog?: HookCatalog,
): Promise<void> {
  const event = record(rawEvent) as HookEvent
  const eventType = stringValue(event.type)
  if (!eventType) return
  const data = record(event.data)
  const sessionID = stringValue(data.sessionID)

  if (!sessionID || eventHasHookMetadata(event)) return

  const hookGroups = hookGroupsForEvent(ctx, config, eventType)
  if (hookGroups.length === 0) return

  const eventID = stringValue(event.id)
  if (eventID) {
    if (state.seenEvents.has(eventID)) return
    rememberBounded(state.seenEvents, state.seenEventOrder, eventID)
  }

  const currentCatalog = catalog ?? await loadHookCatalog(ctx)
  for (const { configuredEvent, hooks } of hookGroups) {
    for (const hook of hooks) {
      const skills = hook.skills.filter((id) => {
        const exists = available(id, currentCatalog.skills)
        if (!exists) console.warn(`[Hooks] Skill "${id}" is not available; skipping it.`)
        return exists
      })
      const commands = hook.commands.filter((name) => {
        const exists = available(name, currentCatalog.commands)
        if (!exists) console.warn(`[Hooks] OpenCode command "${name}" is not available; skipping it.`)
        return exists
      })
      const agents = hook.agents.filter((id) => {
        const exists = available(id, currentCatalog.agents)
        if (!exists) console.warn(`[Hooks] OpenCode agent "${id}" is not available; skipping it.`)
        return exists
      })

      if (hook.agents.length > 0 && agents.length === 0) continue
      if (
        skills.length === 0 &&
        commands.length === 0 &&
        agents.length === 0 &&
        !hook.prompt?.trim()
      ) {
        continue
      }

      const targets: Array<string | undefined> = hook.agents.length > 0 ? agents : [undefined]
      for (const agentID of targets) {
        try {
          await runHookTarget(
            ctx,
            sessionID,
            configuredEvent,
            { ...hook, agents },
            agentID,
            skills,
            commands,
            state,
          )
        } catch (error) {
          console.warn(`[Hooks] Hook for ${configuredEvent} failed.`, error)
        }
      }
    }
  }
}

interface QueuedHookEvent {
  done: Promise<void>
}

export async function enqueueHooksForEvent(
  ctx: HookPluginContext,
  config: HooksConfig,
  rawEvent: unknown,
  state: HookRuntimeState,
  catalog?: HookCatalog,
  signal?: AbortSignal,
): Promise<QueuedHookEvent | undefined> {
  const event = record(rawEvent) as HookEvent
  const eventType = stringValue(event.type)
  if (!eventType) return undefined
  const data = record(event.data)
  const sessionID = stringValue(data.sessionID)
  const eventID = stringValue(event.id)

  if (
    eventID &&
    (state.seenEvents.has(eventID) || state.queuedEventIDs.has(eventID))
  ) {
    return undefined
  }

  if (eventType === "session.deleted") {
    if (sessionID) state.hookGeneratedRuns.delete(sessionID)
    return undefined
  }
  if (!sessionID || eventHasHookMetadata(event)) {
    return undefined
  }
  if (suppressHookGeneratedEvent(state, eventType, sessionID)) {
    if (eventID) rememberBounded(state.seenEvents, state.seenEventOrder, eventID)
    return undefined
  }
  const hookGroups = hookGroupsForEvent(ctx, config, eventType)
  if (hookGroups.length === 0) return undefined

  if (
    typeof ctx.session.context === "function" &&
    await lastUserMessageIsHookGenerated(ctx, sessionID)
  ) {
    if (eventID) rememberBounded(state.seenEvents, state.seenEventOrder, eventID)
    return undefined
  }

  if (!(await waitForQueueCapacity(state, sessionID, signal))) return undefined
  if (signal?.aborted) return undefined
  if (
    eventID &&
    (state.seenEvents.has(eventID) || state.queuedEventIDs.has(eventID))
  ) {
    return undefined
  }
  if (eventID) state.queuedEventIDs.add(eventID)
  state.pendingCount += 1
  state.pendingBySession.set(
    sessionID,
    (state.pendingBySession.get(sessionID) ?? 0) + 1,
  )

  let resolveDone!: () => void
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve
  })
  const previous = state.sessionQueues.get(sessionID) ?? Promise.resolve()
  let task!: Promise<void>
  task = previous
    .catch((error) => {
      console.warn(`[Hooks] Previous queued event for session ${sessionID} failed.`, error)
    })
    .then(async () => {
      await acquireActiveSlot(state)
      state.pendingCount = Math.max(0, state.pendingCount - 1)
      const remaining = (state.pendingBySession.get(sessionID) ?? 1) - 1
      if (remaining <= 0) state.pendingBySession.delete(sessionID)
      else state.pendingBySession.set(sessionID, remaining)
      notifyQueueWaiters(state)
      state.activeSessions.add(sessionID)
      try {
        await executeHooksForEvent(ctx, config, rawEvent, state, catalog)
      } catch (error) {
        console.warn(`[Hooks] Event handling failed for ${eventType}.`, error)
      } finally {
        state.activeSessions.delete(sessionID)
        releaseActiveSlot(state)
      }
    })
    .finally(() => {
      if (eventID) state.queuedEventIDs.delete(eventID)
      if (state.sessionQueues.get(sessionID) === task) {
        state.sessionQueues.delete(sessionID)
      }
      resolveDone()
    })
  state.sessionQueues.set(sessionID, task)
  return { done }
}

export async function runHooksForEvent(
  ctx: HookPluginContext,
  config: HooksConfig,
  rawEvent: unknown,
  state: HookRuntimeState = createHookRuntimeState(),
  catalog?: HookCatalog,
): Promise<void> {
  const queued = await enqueueHooksForEvent(ctx, config, rawEvent, state, catalog)
  if (queued) await queued.done
}

async function loadConfig(): Promise<HooksConfig> {
  const source = await readFile(CONFIG_URL, "utf8")
  return parseHooksYaml(source)
}

export default {
  id: "hooks",
  async setup(ctx: HookPluginContext) {
    let config: HooksConfig
    try {
      config = await loadConfig()
    } catch (error) {
      console.warn(
        `[Hooks] Could not load ${fileURLToPath(CONFIG_URL)}; hooks are disabled.`,
        error,
      )
      return
    }

    const activeEvents = enabledHookEvents(config)
    const activeHookCount = Object.values(config.hooks)
      .flat()
      .filter((hook) => hook.enabled && hasActions(hook)).length
    console.info(
      `[Hooks] Loaded ${activeHookCount} enabled hook(s) from hooks.yml.`,
    )
    if (activeEvents.length === 0) return

    const state = createHookRuntimeState()
    const controller = new AbortController()
    const types = eventTypesForHooks(config, stringValue(ctx.app?.version) ?? undefined)
    const subscription = (async () => {
      try {
        for await (const event of ctx.event.subscribe({
          types,
          signal: controller.signal,
        })) {
          await enqueueHooksForEvent(ctx, config, event, state, undefined, controller.signal).catch((error) => {
            console.warn("[Hooks] Event handling failed.", error)
          })
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          console.warn("[Hooks] Event subscription stopped unexpectedly.", error)
        }
      }
    })()

    return async () => {
      controller.abort()
      await subscription
    }
  },
}
