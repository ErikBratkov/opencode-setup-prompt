const MAX_CONFIG_BYTES = 64 * 1024
const MAX_CONFIG_LINES = 2_000

export const SUPPORTED_EVENT_TYPES = [
  "session.created",
  "session.agent.selected",
  "session.model.selected",
  "session.moved",
  "session.renamed",
  "session.metadata.updated",
  "session.permissions",
  "session.viewed",
  "session.archived",
  "session.unarchived",
  "session.usage.updated",
  "session.forked",
  "session.inbox.delivered",
  "session.inbox.enqueued",
  "session.inbox.cancelled",
  "session.inbox.delivery.changed",
  "session.execution.started",
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "session.idle",
  "session.instructions.updated",
  "session.synthetic",
  "session.skill.activated",
  "session.shell.started",
  "session.shell.ended",
  "session.step.started",
  "session.step.first-token",
  "session.step.ended",
  "session.step.failed",
  "session.text.started",
  "session.text.ended",
  "session.reasoning.started",
  "session.reasoning.ended",
  "session.tool.input.started",
  "session.tool.input.ended",
  "session.tool.called",
  "session.tool.success",
  "session.tool.failed",
  "session.retry.scheduled",
  "session.compaction.started",
  "session.compaction.ended",
  "session.compaction.failed",
  "session.revert.staged",
  "session.revert.cleared",
  "session.revert.committed",
] as const

const SUPPORTED_EVENT_SET = new Set<string>(SUPPORTED_EVENT_TYPES)

export interface HookDefinition {
  enabled: boolean
  skills: string[]
  commands: string[]
  agents: string[]
  prompt?: string
}

export interface HooksConfig {
  hooks: Record<string, HookDefinition[]>
}

interface YamlLine {
  indent: number
  content: string
  line: number
  raw: string
}

function stripComment(value: string): string {
  let quote: "'" | '"' | null = null
  let escaped = false
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index]
    if (quote === '"') {
      if (escaped) escaped = false
      else if (character === "\\") escaped = true
      else if (character === '"') quote = null
      continue
    }
    if (quote === "'") {
      if (character === "'" && value[index + 1] === "'") {
        index += 1
      } else if (character === "'") {
        quote = null
      }
      continue
    }
    if (character === '"' || character === "'") {
      quote = character
      continue
    }
    if (character === "#" && (index === 0 || /\s/.test(value[index - 1]))) {
      return value.slice(0, index).trimEnd()
    }
  }
  return value
}

function scalar(value: string, line: number): string | boolean {
  const input = value.trim()
  if (input === "true") return true
  if (input === "false") return false
  if (input === "null" || input === "~" || input.startsWith("{")) {
    throw new Error(`Unsupported YAML value on line ${line}.`)
  }
  if (/^[&*!]/.test(input)) {
    throw new Error(`YAML anchors, aliases, and tags are not supported on line ${line}.`)
  }
  if (input.startsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(input)
      if (typeof parsed !== "string") throw new Error("not a string")
      return parsed
    } catch {
      throw new Error(`Invalid quoted string on line ${line}.`)
    }
  }
  if (input.startsWith("'")) {
    if (!input.endsWith("'") || input.length < 2) {
      throw new Error(`Invalid quoted string on line ${line}.`)
    }
    return input.slice(1, -1).replaceAll("''", "'")
  }
  if (input.startsWith("[") || input.endsWith("]")) {
    throw new Error(`Invalid inline list on line ${line}.`)
  }
  return input
}

function splitPair(content: string, line: number): [string, string] {
  let quote: "'" | '"' | null = null
  let escaped = false
  for (let index = 0; index < content.length; index += 1) {
    const character = content[index]
    if (quote === '"') {
      if (escaped) escaped = false
      else if (character === "\\") escaped = true
      else if (character === '"') quote = null
      continue
    }
    if (quote === "'") {
      if (character === "'" && content[index + 1] === "'") index += 1
      else if (character === "'") quote = null
      continue
    }
    if (character === '"' || character === "'") {
      quote = character
      continue
    }
    if (character === ":") {
      const key = scalar(content.slice(0, index).trim(), line)
      if (typeof key !== "string" || !key) {
        throw new Error(`Invalid mapping key on line ${line}.`)
      }
      return [key, content.slice(index + 1).trim()]
    }
  }
  throw new Error(`Expected a YAML mapping on line ${line}.`)
}

function inlineStringList(value: string, line: number): string[] {
  const input = value.trim()
  if (input === "[]") return []
  if (!input.startsWith("[") || !input.endsWith("]")) {
    throw new Error(`Expected a YAML list on line ${line}.`)
  }
  const contents = input.slice(1, -1).trim()
  if (!contents) return []
  const values: string[] = []
  let start = 0
  let quote: "'" | '"' | null = null
  let escaped = false
  for (let index = 0; index <= contents.length; index += 1) {
    const character = contents[index]
    if (index < contents.length && quote === '"') {
      if (escaped) escaped = false
      else if (character === "\\") escaped = true
      else if (character === '"') quote = null
      continue
    }
    if (index < contents.length && quote === "'") {
      if (character === "'" && contents[index + 1] === "'") index += 1
      else if (character === "'") quote = null
      continue
    }
    if (index < contents.length && (character === '"' || character === "'")) {
      quote = character
      continue
    }
    if (index === contents.length || character === ",") {
      const item = scalar(contents.slice(start, index).trim(), line)
      if (typeof item !== "string") {
        throw new Error(`Expected string items in YAML list on line ${line}.`)
      }
      values.push(item)
      start = index + 1
    }
  }
  if (quote) throw new Error(`Unclosed quote on line ${line}.`)
  return values
}

class HooksYamlParser {
  private index = 0
  private readonly lines: YamlLine[]

  constructor(source: string) {
    if (Buffer.byteLength(source, "utf8") > MAX_CONFIG_BYTES) {
      throw new Error(`hooks.yml exceeds ${MAX_CONFIG_BYTES} bytes.`)
    }
    const sourceLines = source.split(/\r?\n/)
    if (sourceLines.length > MAX_CONFIG_LINES) {
      throw new Error(`hooks.yml exceeds ${MAX_CONFIG_LINES} lines.`)
    }
    this.lines = sourceLines.map((raw, index) => {
      const indentationText = raw.match(/^[ \t]*/)?.[0] ?? ""
      if (indentationText.includes("\t")) {
        throw new Error(`Tabs are not supported for YAML indentation on line ${index + 1}.`)
      }
      const indentation = indentationText.length
      const content = stripComment(raw.slice(indentation)).trim()
      return { indent: indentation, content, line: index + 1, raw }
    })
  }

  parse(): HooksConfig {
    this.skipIgnorable()
    const root = this.lines[this.index]
    if (!root || root.indent !== 0 || root.content !== "hooks:") {
      throw new Error("hooks.yml must start with a top-level `hooks:` mapping.")
    }
    this.index += 1
    const hooks: Record<string, HookDefinition[]> = {}

    while (this.index < this.lines.length) {
      this.skipIgnorable()
      if (this.index >= this.lines.length) break
      const eventLine = this.lines[this.index]
      this.assertIndentation(eventLine)
      if (eventLine.indent !== 2 || eventLine.content.startsWith("-")) {
        throw new Error(`Expected an event under hooks: on line ${eventLine.line}.`)
      }
      const [configuredEvent, value] = splitPair(eventLine.content, eventLine.line)
      if (value) throw new Error(`Event values must be YAML mappings on line ${eventLine.line}.`)
      if (!SUPPORTED_EVENT_SET.has(configuredEvent)) {
        throw new Error(`Unsupported OpenCode V2 session event "${configuredEvent}" on line ${eventLine.line}.`)
      }
      if (Object.hasOwn(hooks, configuredEvent)) {
        throw new Error(`Duplicate event key "${configuredEvent}" on line ${eventLine.line}.`)
      }
      this.index += 1
      this.skipIgnorable()
      const next = this.lines[this.index]
      if (!next || next.indent !== 4) {
        throw new Error(`Event "${configuredEvent}" must contain at least one hook.`)
      }
      this.assertIndentation(next)
      if (next.content !== "-" && !next.content.startsWith("- ")) {
        throw new Error(
          `Event "${configuredEvent}" must contain a YAML list of hooks on line ${next.line}.`,
        )
      }

      const definitions = this.parseHookList()
      hooks[configuredEvent] = definitions
    }

    return { hooks }
  }

  private parseHookList(): HookDefinition[] {
    const definitions: HookDefinition[] = []
    while (this.index < this.lines.length) {
      this.skipIgnorable()
      if (this.index >= this.lines.length) break
      const line = this.lines[this.index]
      this.assertIndentation(line)
      if (
        line.indent !== 4 ||
        (line.content !== "-" && !line.content.startsWith("- "))
      ) {
        break
      }
      const hook = this.emptyHook()
      const seenFields = new Set<string>()
      const firstField = line.content.slice(1).trim()
      this.index += 1
      if (firstField) {
        const [key, value] = splitPair(firstField, line.line)
        this.assignField(hook, key, value, 8, line.line, seenFields)
      }
      this.parseHookFields(hook, 6, seenFields)
      definitions.push(this.finishHook(hook, line.line))
    }
    if (definitions.length === 0) throw new Error("An event hook list cannot be empty.")
    return definitions
  }

  private parseHookFields(
    hook: HookDefinition,
    indent: number,
    seenFields: Set<string>,
  ): void {
    while (this.index < this.lines.length) {
      this.skipIgnorable()
      if (this.index >= this.lines.length) break
      const line = this.lines[this.index]
      this.assertIndentation(line)
      if (line.indent !== indent) break
      if (line.content === "-" || line.content.startsWith("- ")) {
        throw new Error(`Unexpected list item on line ${line.line}.`)
      }
      const [key, value] = splitPair(line.content, line.line)
      this.index += 1
      this.assignField(hook, key, value, indent + 2, line.line, seenFields)
    }
    this.skipIgnorable()
    const next = this.lines[this.index]
    if (next && next.indent > indent) {
      throw new Error(`Unexpected YAML indentation on line ${next.line}.`)
    }
  }

  private assignField(
    hook: HookDefinition,
    key: string,
    value: string,
    listIndent: number,
    line: number,
    seenFields: Set<string>,
  ): void {
    if (seenFields.has(key)) {
      throw new Error(`Duplicate hook field "${key}" on line ${line}.`)
    }
    seenFields.add(key)
    if (key === "enabled") {
      const parsed = scalar(value, line)
      if (typeof parsed !== "boolean") {
        throw new Error(`Hook enabled must be true or false on line ${line}.`)
      }
      hook.enabled = parsed
      return
    }
    if (key === "prompt") {
      if (!value) throw new Error(`Hook prompt must be a string on line ${line}.`)
      let parsed: string | boolean
      if (value === "|" || value === ">") {
        parsed = this.parseBlockScalar(value, listIndent - 2, line)
      } else {
        if (/^[|>]/.test(value)) {
          throw new Error(`Unsupported prompt block scalar indicator on line ${line}.`)
        }
        parsed = scalar(value, line)
      }
      if (typeof parsed !== "string") {
        throw new Error(`Hook prompt must be a string on line ${line}.`)
      }
      hook.prompt = parsed
      return
    }
    if (key === "skills" || key === "commands" || key === "agents") {
      const list = value
        ? inlineStringList(value, line)
        : this.parseBlockList(listIndent)
      const normalized = list.map((item) => item.trim())
      if (normalized.some((item) => !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(item))) {
        throw new Error(`Invalid ${key} ID on line ${line}.`)
      }
      hook[key] = [...new Set(normalized)]
      return
    }
    throw new Error(`Unknown hook field "${key}" on line ${line}.`)
  }

  private parseBlockScalar(
    style: "|" | ">",
    parentIndent: number,
    line: number,
  ): string {
    const values: string[] = []
    let contentIndent: number | null = null
    while (this.index < this.lines.length) {
      const current = this.lines[this.index]
      if (current.raw.trim() === "") {
        values.push("")
        this.index += 1
        continue
      }
      if (current.indent <= parentIndent) break
      if (contentIndent === null) contentIndent = current.indent
      if (current.indent < contentIndent) {
        throw new Error(`Inconsistent prompt indentation on line ${current.line} (block starts on line ${line}).`)
      }
      values.push(current.raw.slice(contentIndent))
      this.index += 1
    }

    while (values.at(-1) === "") values.pop()
    if (values.length === 0) return ""
    if (style === "|") return `${values.join("\n")}\n`

    let folded = ""
    for (let index = 0; index < values.length; index += 1) {
      folded += values[index]
      if (index < values.length - 1) {
        const moreIndented =
          values[index].startsWith(" ") || values[index + 1].startsWith(" ")
        folded +=
          values[index] === "" ||
          values[index + 1] === "" ||
          moreIndented
            ? "\n"
            : " "
      }
    }
    return `${folded}\n`
  }

  private parseBlockList(indent: number): string[] {
    const values: string[] = []
    while (this.index < this.lines.length) {
      this.skipIgnorable()
      if (this.index >= this.lines.length) break
      const line = this.lines[this.index]
      this.assertIndentation(line)
      if (
        line.indent !== indent ||
        (line.content !== "-" && !line.content.startsWith("- "))
      ) {
        break
      }
      const value = line.content.slice(1).trim()
      if (!value) throw new Error(`Empty list item on line ${line.line}.`)
      const parsed = scalar(value, line.line)
      if (typeof parsed !== "string") {
        throw new Error(`Expected string list items on line ${line.line}.`)
      }
      values.push(parsed)
      this.index += 1
    }
    this.skipIgnorable()
    const next = this.lines[this.index]
    if (next && next.indent > indent) {
      throw new Error(`Nested YAML lists are not supported on line ${next.line}.`)
    }
    return values
  }

  private emptyHook(): HookDefinition {
    return { enabled: false, skills: [], commands: [], agents: [] }
  }

  private finishHook(hook: HookDefinition, line: number): HookDefinition {
    if (hook.prompt !== undefined && !hook.prompt.trim()) {
      throw new Error(`Hook prompt cannot be empty on line ${line}.`)
    }
    return hook
  }

  private skipIgnorable(): void {
    while (this.index < this.lines.length && !this.lines[this.index].content) {
      this.index += 1
    }
  }

  private assertIndentation(line: YamlLine): void {
    if (line.indent % 2 !== 0) {
      throw new Error(`Use two-space YAML indentation on line ${line.line}.`)
    }
  }
}

export function parseHooksYaml(source: string): HooksConfig {
  return new HooksYamlParser(source).parse()
}

export function hasActions(hook: HookDefinition): boolean {
  return Boolean(
    hook.skills.length ||
      hook.commands.length ||
      hook.agents.length ||
      hook.prompt?.trim(),
  )
}

export function enabledHookEvents(config: HooksConfig): string[] {
  return Object.entries(config.hooks)
    .filter(([, hooks]) => hooks.some((hook) => hook.enabled && hasActions(hook)))
    .map(([event]) => event)
}

export function usesExecutionSuccessForIdle(version: string | undefined): boolean {
  return /^v?2\.4\./.test(version ?? "")
}

export function eventTypesForHooks(
  config: HooksConfig,
  version?: string,
): string[] {
  const useExecutionSuccess = usesExecutionSuccessForIdle(version)
  const activeEvents = enabledHookEvents(config).map((event) =>
    useExecutionSuccess && event === "session.idle"
      ? "session.execution.succeeded"
      : event,
  )
  return [...new Set([
    ...activeEvents,
    "session.execution.succeeded",
    "session.execution.failed",
    "session.execution.interrupted",
    "session.deleted",
  ])]
}
