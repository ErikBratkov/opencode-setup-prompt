import { integerValue } from "./shared.ts"
import type { SqlDatabase } from "./shared.ts"

const SCHEMA_VERSION = 1

function migrate(db: SqlDatabase): void {
  db.exec("BEGIN IMMEDIATE")
  try {
    const row = db.prepare("PRAGMA user_version").get()
    const version = integerValue(row?.user_version) ?? 0
    if (version > SCHEMA_VERSION) {
      throw new Error("database_schema_newer")
    }
    if (version < 1) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS metadata (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS config_versions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          project_id TEXT NOT NULL,
          fingerprint TEXT NOT NULL,
          captured_at INTEGER NOT NULL,
          opencode_version TEXT,
          summary_json TEXT NOT NULL,
          files_json TEXT NOT NULL,
          UNIQUE(project_id, fingerprint)
        );
        CREATE TABLE IF NOT EXISTS sessions (
          session_id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          parent_id TEXT,
          created_at INTEGER,
          last_activity_at INTEGER NOT NULL,
          active_started_at INTEGER,
          active_ms INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'unknown',
          agent_name TEXT,
          model_provider TEXT,
          model_id TEXT,
          model_variant TEXT,
          message_count INTEGER NOT NULL DEFAULT 0,
          tool_count INTEGER NOT NULL DEFAULT 0,
          error_count INTEGER NOT NULL DEFAULT 0,
          compaction_count INTEGER NOT NULL DEFAULT 0,
          interruption_count INTEGER NOT NULL DEFAULT 0,
          diagnostic INTEGER NOT NULL DEFAULT 0,
          config_id INTEGER,
          FOREIGN KEY(config_id) REFERENCES config_versions(id)
        );
        CREATE TABLE IF NOT EXISTS agent_runs (
          session_id TEXT NOT NULL,
          message_id TEXT NOT NULL,
          agent_name TEXT,
          model_provider TEXT,
          model_id TEXT,
          model_variant TEXT,
          started_at INTEGER,
          first_token_at INTEGER,
          ended_at INTEGER,
          duration_ms INTEGER,
          status TEXT NOT NULL DEFAULT 'unknown',
          retry_count INTEGER NOT NULL DEFAULT 0,
          tool_calls INTEGER NOT NULL DEFAULT 0,
          error_count INTEGER NOT NULL DEFAULT 0,
          input_tokens REAL,
          output_tokens REAL,
          reasoning_tokens REAL,
          cache_read_tokens REAL,
          cache_write_tokens REAL,
          cost REAL,
          diagnostic INTEGER NOT NULL DEFAULT 0,
          config_id INTEGER,
          PRIMARY KEY(session_id, message_id),
          FOREIGN KEY(session_id) REFERENCES sessions(session_id) ON DELETE CASCADE,
          FOREIGN KEY(config_id) REFERENCES config_versions(id)
        );
        CREATE TABLE IF NOT EXISTS model_requests (
          request_id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL,
          message_id TEXT,
          source TEXT NOT NULL,
          agent_name TEXT,
          provider TEXT,
          model TEXT,
          variant TEXT,
          started_at INTEGER,
          ended_at INTEGER,
          duration_ms INTEGER,
          status TEXT,
          retry_count INTEGER NOT NULL DEFAULT 0,
          input_tokens REAL,
          output_tokens REAL,
          reasoning_tokens REAL,
          cache_read_tokens REAL,
          cache_write_tokens REAL,
          cost REAL,
          diagnostic INTEGER NOT NULL DEFAULT 0,
          config_id INTEGER,
          FOREIGN KEY(session_id) REFERENCES sessions(session_id) ON DELETE CASCADE,
          FOREIGN KEY(config_id) REFERENCES config_versions(id)
        );
        CREATE TABLE IF NOT EXISTS tool_calls (
          session_id TEXT NOT NULL,
          message_id TEXT NOT NULL,
          tool_call_id TEXT NOT NULL,
          tool_name TEXT,
          category TEXT NOT NULL DEFAULT 'unknown',
          agent_name TEXT,
          started_at INTEGER,
          ended_at INTEGER,
          duration_ms INTEGER,
          status TEXT NOT NULL DEFAULT 'unknown',
          error_category TEXT,
          retry_count INTEGER,
          args_fingerprint TEXT,
          input_bytes INTEGER,
          output_bytes INTEGER,
          input_size_capped INTEGER NOT NULL DEFAULT 0,
          output_size_capped INTEGER NOT NULL DEFAULT 0,
          diagnostic INTEGER NOT NULL DEFAULT 0,
          config_id INTEGER,
          PRIMARY KEY(session_id, message_id, tool_call_id),
          FOREIGN KEY(session_id) REFERENCES sessions(session_id) ON DELETE CASCADE,
          FOREIGN KEY(config_id) REFERENCES config_versions(id)
        );
        CREATE TABLE IF NOT EXISTS events (
          event_id TEXT PRIMARY KEY,
          event_at INTEGER NOT NULL,
          type TEXT NOT NULL,
          session_id TEXT,
          message_id TEXT,
          agent_name TEXT,
          provider TEXT,
          model TEXT,
          tool_call_id TEXT,
          tool_name TEXT,
          action_category TEXT,
          resource_name TEXT,
          status TEXT,
          error_category TEXT,
          details_json TEXT NOT NULL,
          diagnostic INTEGER NOT NULL DEFAULT 0,
          config_id INTEGER,
          FOREIGN KEY(session_id) REFERENCES sessions(session_id) ON DELETE CASCADE,
          FOREIGN KEY(config_id) REFERENCES config_versions(id)
        );
        CREATE INDEX IF NOT EXISTS idx_sessions_activity
          ON sessions(last_activity_at);
        CREATE INDEX IF NOT EXISTS idx_sessions_parent
          ON sessions(parent_id);
        CREATE INDEX IF NOT EXISTS idx_agent_runs_agent_time
          ON agent_runs(agent_name, started_at);
        CREATE INDEX IF NOT EXISTS idx_model_requests_model_time
          ON model_requests(provider, model, started_at);
        CREATE INDEX IF NOT EXISTS idx_tool_calls_name_time
          ON tool_calls(tool_name, started_at);
        CREATE INDEX IF NOT EXISTS idx_events_session_time
          ON events(session_id, event_at);
        CREATE INDEX IF NOT EXISTS idx_events_type_time
          ON events(type, event_at);
        CREATE INDEX IF NOT EXISTS idx_events_error
          ON events(error_category, event_at);
      `)
      db.exec("PRAGMA user_version = 1")
    }
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_events_session_message_type_time
        ON events(session_id, message_id, type, event_at DESC)
    `)
    db.exec("COMMIT")
  } catch (error) {
    try {
      db.exec("ROLLBACK")
    } catch {
      // A failed transaction may already have been rolled back by SQLite.
    }
    throw error
  }
}

export { migrate }
