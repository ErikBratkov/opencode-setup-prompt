import { createHash } from "node:crypto"

export const ANALYZER_ID = "analyzer"

export type JsonRecord = Record<string, unknown>

export type SqlRow = Record<string, unknown>

export interface SqlStatement {
  all(...parameters: unknown[]): SqlRow[]
  get(...parameters: unknown[]): SqlRow | null
  run(...parameters: unknown[]): { changes: number }
}

export interface SqlDatabase {
  exec(sql: string): unknown
  prepare(sql: string): SqlStatement
  close?(): void
}

export interface ModelReference {
  provider: string | null
  model: string | null
  variant: string | null
}

export interface NormalizedEvent {
  id: string
  createdAt: number
  type: string
  sessionId: string | null
  projectId: string | null
  parentId: string | null
  messageId: string | null
  agentName: string | null
  model: ModelReference
  toolCallId: string | null
  toolName: string | null
  actionCategory: string | null
  status: string | null
  errorCategory: string | null
  inputTokens: number | null
  outputTokens: number | null
  reasoningTokens: number | null
  cacheReadTokens: number | null
  cacheWriteTokens: number | null
  cost: number | null
  durationMs: number | null
  details: JsonRecord
  diagnostic: boolean
  configPath: string | null
}

export interface SafeConfigSnapshot {
  capturedAt: number
  fingerprint: string
  version: string | null
  summary: JsonRecord
  files: Array<{
    path: string
    hash: string
    bytes: number
    settings?: JsonRecord
  }>
}

export interface AnalyzerFilters {
  from: number
  to: number
  periodDays: number
  sessionId: string | null
  agent: string | null
  provider: string | null
  model: string | null
  tool: string | null
  errorCategory: string | null
  configId: number | null
  limit: number
}

export interface AnalyzerDiagnostics {
  database: "ready" | "unavailable"
  capture: "starting" | "healthy" | "degraded" | "stopped"
  lostEvents: number
  lastErrorCategory: string | null
  walEnabled: boolean
  startedAt: number
  historyTruncated: boolean
}


export function record(value: unknown): JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : {}
}

export function stringValue(value: unknown, maxLength = 200): string | null {
  if (typeof value !== "string" || value.length === 0) return null
  return value.slice(0, maxLength)
}

export function numberValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null
}

export function integerValue(value: unknown): number | null {
  const number = numberValue(value)
  return number === null ? null : Math.trunc(number)
}

export function boolValue(value: unknown): boolean {
  return value === true
}

export function jsonString(value: unknown): string {
  try {
    return JSON.stringify(value, (_key, item) =>
      typeof item === "bigint" ? item.toString() : item,
    )
  } catch {
    return "{}"
  }
}

export function hashText(value: string): string {
  return createHash("sha256").update(value).digest("hex")
}

export function modelReference(value: unknown): ModelReference {
  const model = record(value)
  return {
    provider: stringValue(model.providerID),
    model: stringValue(model.id),
    variant: stringValue(model.variant),
  }
}
