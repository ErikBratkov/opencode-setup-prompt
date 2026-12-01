import { migrate } from "./migrations.ts"
import { createAnalyzerAnalytics } from "./analytics.ts"
import { createAnalyzerWriter } from "./event-write.ts"
import type { SqlDatabase } from "./shared.ts"

export { normalizeAnalyzerFilters } from "./analytics.ts"
export {
  safeAgentRunRow,
  safeEventRow,
  safeModelRequestRow,
  safeSessionRow,
  safeToolCallRow,
} from "./analytics.ts"

export function createAnalyzerStore(
  db: SqlDatabase,
  projectId: string,
  clock: () => number = Date.now,
  getMcpServers: () => readonly string[] = () => [],
) {
  migrate(db)
  const writer = createAnalyzerWriter(db, projectId, clock, getMcpServers)
  const analytics = createAnalyzerAnalytics(
    db,
    projectId,
    clock,
    () => writer.getStatus().historyTruncated,
  )
  return {
    recordConfig: writer.recordConfig,
    recordEvent: writer.recordEvent,
    summary: analytics.summary,
    patterns: analytics.patterns,
    details: analytics.details,
    prune: writer.prune,
    getStatus: writer.getStatus,
    getCoverage: analytics.getCoverage,
  }
}

export type AnalyzerStore = ReturnType<typeof createAnalyzerStore>
