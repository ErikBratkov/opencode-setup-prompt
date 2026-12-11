# OpenCode Setup Prompt

English | [Русский](README.ru.md)

Set up a repository for OpenCode V2. Run from the target Git repository with a configured provider:

```bash
opencode --prompt "Set up this project using https://github.com/mokforge/opencode-setup-prompt"
```

Or paste this into OpenCode:

```text
Set up this project using https://github.com/mokforge/opencode-setup-prompt
```

For a local copy, use `opencode-setup-prompt.md` instead of the URL. The setup configures OpenCode; it does not install application dependencies or bootstrap the app.

## Commit cross-review

The `commit-review` and `review-fixes` Skills split a review between two sessions: one reviews a commit, the other resolves the findings. To use them, select both when setup asks which Skills to install, or name them in an unattended setup request. In an already configured project, run the setup again to add them.

1. Start a new OpenCode session and implement the feature as usual. Commit the result as exactly one commit, yourself or by explicitly asking the agent (agents do not commit without an explicit request). This is important, because the review covers a single commit.
2. Start a second session next to the first one (a different model is strongly recommended) and prompt `@commit-review`.
3. When the review is finished, close the second session and prompt `@review-fixes` in the first one.

Optionally, add a commit ID to either call, for example `@commit-review a1b2c3d`. Without one, both Skills use `HEAD`. Instead of a commit ID, `@review-fixes` also accepts the path to a review file.

Findings are stored outside the repository, in `~/.local/state/cross-review/` (or `$XDG_STATE_HOME/cross-review/` when that variable is set), so OpenCode may ask for permission to access that directory. If the review reports that the file was not saved, copy the review text into the first session together with `@review-fixes` before closing the second one. `review-fixes` does not commit the fixes.

## Optional components

Analyzer and Hooks are opt-in plugins; Migrator is an opt-in standalone agent. Installing Skills does not install these components.

### Analyzer

Install interactively by choosing **Yes**, or explicitly request `Install Analyzer.` in unattended setup.

Analyzer is a local, read-only telemetry agent. It is separate from the core team, runs without `tech-lead`, and does not become the default agent. No package install or manifest change is needed.

Open the target repository in OpenCode, select **Analyzer** in the agent selector, and prompt it to analyze telemetry, for example:

```text
Analyze agent behavior for the last 7 days and recommend evidence-based OpenCode harness improvements.
```

After the report, Analyzer can offer to hand selected recommendations to
**Tech Lead** for planning and implementation. Analyzer itself remains read-only;
switching agents or applying changes requires your explicit request.

Its database is `.opencode/plugins/analyzer/data.sqlite`. It does not store
prompts, model responses, source contents, or raw tool inputs and outputs. Tool
names are resolved by matching call IDs to message-content events, and existing
calls are backfilled when saved events contain an exact match. Unmatched calls
remain unnamed and are counted in `toolNameCoverage`. If used with a cloud
model, analysis results may be sent to that provider.

The plugin source is split into `index.ts`, `events.ts`, `shared.ts`,
`migrations.ts`, `event-write.ts`, `analytics.ts`, and `store.ts`; keep the files
together when installing or updating it.

### Hooks

Install interactively by choosing **Yes**, or explicitly request `Install Hooks.` in unattended setup. Configuration and plugin files live in `.opencode/plugins/hooks/`.

Hooks are disabled by default. Configure events and actions in `hooks.yml`, then set `enabled: true`; reload OpenCode with `/reload`. Hook prompts and commands run in the triggering session, so their turns appear in the same conversation. On OpenCode 2.4.x, `session.idle` hooks are dispatched from `session.execution.succeeded`. Hook-generated turns are marked to prevent recursive dispatch. Hooks can attach Skills and mention agents; they do not run arbitrary shell commands or add agent permissions.

The plugin's `index.ts` runtime imports its YAML parser from `config.ts`; keep
both files together when installing or updating Hooks.

### Migrator

Install interactively by choosing **Yes**, or explicitly request `Install Migrator.` in unattended setup.

Migrator inventories and migrates approved legacy documentation. It is a standalone agent, not the default or part of the `tech-lead` pipeline. Installation does not start a migration or authorize external access.

Open the target repository in OpenCode, select **Migrator** in the agent selector, and prompt it with the approved source and migration mode:

With links to the original source:

```text
Migrate ./legacy-docs with source links.
```

For a full transfer without links back to legacy documents:

```text
Migrate ./legacy-docs as a full transfer to docs-as-code; do not retain links to legacy source documents.
```

Replace `./legacy-docs` with the approved source path. In full-transfer mode,
internal links point to the new canonical documents, external citations remain,
and source paths/provenance are kept in `.migration/` only. Both modes leave
legacy sources unchanged. Migrator inventories first; review and approve the
inventory before transfer. It processes one document per run.
