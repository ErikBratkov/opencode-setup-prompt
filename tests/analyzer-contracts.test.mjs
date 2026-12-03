import assert from "node:assert/strict"
import { readFile, readdir } from "node:fs/promises"
import test from "node:test"

test("setup prompt and README keep Analyzer complete, opt-in, and paired", async () => {
  const prompt = await readFile(new URL("../opencode-setup-prompt.md", import.meta.url), "utf8")
  const normalizedPrompt = prompt.replace(/\s+/g, " ")
  const readme = await readFile(new URL("../README.md", import.meta.url), "utf8")
  const ignore = await readFile(new URL("../.gitignore", import.meta.url), "utf8")
  const agent = await readFile(new URL("../templates/agents/analyzer.md", import.meta.url), "utf8")
  const normalizedAgent = agent.replace(/\s+/g, " ")
  const pluginDirectory = new URL("../templates/plugins/analyzer/", import.meta.url)
  const pluginFiles = (await readdir(pluginDirectory))
    .filter((filename) => filename.endsWith(".ts"))
    .sort()
  assert.deepEqual(pluginFiles, [
    "analytics.ts",
    "event-write.ts",
    "events.ts",
    "index.ts",
    "migrations.ts",
    "shared.ts",
    "store.ts",
  ])
  const plugin = (
    await Promise.all(
      pluginFiles.map((filename) =>
        readFile(new URL(filename, pluginDirectory), "utf8"),
      ),
    )
  ).join("\n")
  const techLead = await readFile(new URL("../templates/agents/tech-lead.md", import.meta.url), "utf8")
  assert.match(normalizedPrompt, /Analyzer is separate from Skills/i)
  assert.match(normalizedPrompt, /available in both modes/i)
  assert.match(normalizedPrompt, /do not install it by default/i)
  assert.match(normalizedPrompt, /only when the current request explicitly asks for it/i)
  assert.match(normalizedPrompt, /do not infer consent from any Skills choice/i)
  assert.match(normalizedPrompt, /One explicit Yes to installing Analyzer authorizes installing the complete plugin directory and paired agent/i)
  assert.match(normalizedPrompt, /only dependencies explicitly required by the approved Analyzer source if any/i)
  assert.match(normalizedPrompt, /do not ask separately about the agent, permission, or these component dependencies/i)
  assert.match(normalizedPrompt, /current template has no third-party package dependencies/i)
  assert.match(normalizedPrompt, /exact project-local manifest, lockfile, and dependency-installation artifacts are also allowed/i)
  assert.match(normalizedPrompt, /The current Analyzer modules use Node built-ins and OpenCode's bundled Bun `bun:sqlite`/)
  assert.match(normalizedPrompt, /Do not run a package manager, create\/change a package manifest or lockfile, or add a dependency for this template/i)
  assert.match(normalizedPrompt, /If the user chooses No.*do not create the plugin, agent/i)
  assert.match(normalizedPrompt, /recommend only OpenCode harness changes/i)
  assert.match(normalizedPrompt, /After presenting actionable recommendations, it offers to switch to `tech-lead` to plan and implement the changes the user selects/i)
  assert.match(normalizedPrompt, /it never switches agents or edits files without the user's explicit request/i)
  assert.match(normalizedPrompt, /restore only missing modules in a partial installation/i)
  assert.match(normalizedPrompt, /preserve it and report the skipped change/i)
  assert.match(normalizedPrompt, /Make installation and updates idempotent/i)
  assert.match(normalizedPrompt, /Neither optional agent is `default_agent`/i)
  assert.match(normalizedPrompt, /Do not add a `plugins` entry to `opencode\.json\(c\)`/i)
  assert.match(normalizedPrompt, /No agent commits or pushes unless the current user request explicitly authorizes it/i)
  assert.match(normalizedPrompt, /The shell ask baseline gates `git push` and `git commit`/i)
  assert.match(normalizedPrompt, /auto-discovers local plugin directories with `index\.ts`/)
  assert.match(normalizedPrompt, /opencode debug agents --help.*opencode run --help.*opencode debug agents.*lists `analyzer`/i)
  assert.match(normalizedPrompt, /opencode run --log-level warn --standalone --archived --agent analyzer --model invalid\/none/)
  assert.match(normalizedPrompt, /do not substitute a real model call.*setup as incomplete/i)
  assert.match(normalizedPrompt, /\{ action: "subagent", resource: "analyzer", effect: "allow" \}` only to the generated `tech-lead\.md` permissions/i)
  assert.match(normalizedPrompt, /only on the user's explicit request/i)
  assert.match(normalizedPrompt, /mark Analyzer installation incomplete/i)
  assert.match(normalizedPrompt, /preserve and report any pre-existing component the user chose to keep/i)
  assert.match(prompt, /never inspect its contents, copy, delete, reset, or replace it/)
  assert.match(prompt, /A refusal preserves the current files and version/i)
  assert.match(ignore, /^\/\.opencode\/plugins\/analyzer\/data\.sqlite$/m)
  assert.match(ignore, /^\/\.opencode\/plugins\/analyzer\/data\.sqlite-shm$/m)
  assert.match(ignore, /^\/\.opencode\/plugins\/analyzer\/data\.sqlite-wal$/m)
  assert.match(ignore, /^\/\.opencode\/plugins\/analyzer\/data\.sqlite-\*$/m)
  assert.match(agent, /^mode: all$/m)
  assert.match(agent, /action: skill\s+resource: "\*"\s+effect: allow/)
  assert.match(agent, /analyzer_summary/)
  assert.match(agent, /do not apply the change/i)
  assert.match(normalizedAgent, /toolNameCoverage/)
  assert.match(
    normalizedAgent,
    /match `session\.tool\.\*` events to `session\.message\.content\.updated`/,
  )
  assert.match(
    readme.replace(/\s+/g, " "),
    /Tool names are resolved by matching call IDs.*toolNameCoverage/,
  )
  assert.match(normalizedPrompt, /tool-name coverage and any unmatched calls/i)
  assert.match(normalizedAgent, /Never suggest or generate an application-code patch/i)
  assert.doesNotMatch(agent, /action: read\s+resource: "\*"\s+effect: allow/)
  assert.doesNotMatch(agent, /action: glob\s+resource: "\*"\s+effect: allow/)
  assert.match(normalizedAgent, /selected directly as the primary agent and run without `tech-lead`/)
  assert.match(normalizedAgent, /After presenting the complete report.*offer the user the next step: switch to `tech-lead` and ask it to plan and implement the selected recommendations/i)
  assert.match(normalizedAgent, /Do not switch agents, invoke other agents, edit files, or treat any recommendation as approved without the user's explicit request/i)
  assert.match(readme, /runs without `tech-lead`/)
  assert.match(readme, /no package install or manifest change is needed/i)
  assert.match(normalizedPrompt, /can run directly without `tech-lead`/)
  assert.match(techLead, /Never create a commit or ask a subagent to commit unless the current user request explicitly authorizes it/)
  assert.match(techLead, /Analyzer may be invoked as a subagent only when the current user explicitly asks for statistical analysis through you/)
  assert.match(techLead, /action: shell\s+resource: "\*"\s+effect: ask/)
  assert.doesNotMatch(techLead, /action: shell\s+resource: "\*"\s+effect: allow/)
  assert.doesNotMatch(techLead, /resource: "analyzer"/)
  assert.match(plugin, /new URL\("\.\/data\.sqlite", import\.meta\.url\)/)
  assert.match(plugin, /tool-name coverage/i)
  assert.match(plugin, /import\("bun:sqlite"\)/)
  assert.doesNotMatch(plugin, /\b(?:from|import\()\s*["'](?!node:|bun:|\.\/)[^"']+["']/)
  assert.match(plugin, /export function createAnalyzerToolDefinitions/)
  assert.doesNotMatch(plugin, /\bfetch\s*\(|\bWebSocket\s*\(/)
  assert.match(readme, /select \*\*Analyzer\*\* in the agent selector/)
  assert.match(readme, /Analyze agent behavior for the last 7 days and recommend evidence-based OpenCode harness improvements\./)
  assert.match(readme, /Analyzer can offer to hand selected recommendations to\s+\*\*Tech Lead\*\* for planning and implementation/i)
  assert.match(readme, /switching agents or applying changes requires your explicit request/i)
  assert.doesNotMatch(readme, /opencode run --agent analyzer/)
  assert.match(readme, /\.opencode\/plugins\/analyzer\/data\.sqlite/)
  assert.match(readme, /does not become the default agent/)
})
test("tech-lead caps parent-supplied context in subagent handoffs", async () => {
  const techLead = await readFile(new URL("../templates/agents/tech-lead.md", import.meta.url), "utf8")
  const normalizedTechLead = techLead.replace(/\s+/g, " ")
  assert.match(
    normalizedTechLead,
    /each assignment's parent-supplied handoff context \(task brief, compact checkpoint, and copied excerpts combined\) to an estimated maximum of 8,000 tokens/i,
  )
  assert.match(
    normalizedTechLead,
    /If it would exceed the budget, preserve the required task and validation details but split the assignment into smaller tasks or give exact file\/line pointers/i,
  )
})
test("shared setup rules require every agent to load and prioritize relevant Skills before work", async () => {
  const prompt = await readFile(new URL("../opencode-setup-prompt.md", import.meta.url), "utf8")
  const normalizedPrompt = prompt.replace(/\s+/g, " ")
  assert.match(normalizedPrompt, /Skill-first workflow \(every agent and subagent, every task\)/)
  assert.match(normalizedPrompt, /before substantive planning, analysis, file inspection, or edits/)
  assert.match(
    normalizedPrompt,
    /In the initial plan\/status, list every relevant Skill ID.*load each relevant installed Skill before related work/,
  )
  assert.match(normalizedPrompt, /or explicitly state that none apply/)
  assert.match(normalizedPrompt, /load each relevant installed Skill before related work/)
  assert.match(normalizedPrompt, /if the user or task names a relevant Skill, check whether it is advertised and installed, then load it before related work/)
  assert.match(normalizedPrompt, /Merely naming or recommending a Skill is not using it/)
  assert.match(normalizedPrompt, /selected\/installed Skill for the task's scope is authoritative/)
  assert.match(normalizedPrompt, /before generic agent guidance/)
  assert.match(normalizedPrompt, /never overrides current user instructions or acceptance criteria/)
  assert.match(normalizedPrompt, /accepted project decisions, project-specific constraints/)
  assert.match(normalizedPrompt, /role boundaries, permissions\/hard-deny policies, or safety/)
  assert.match(normalizedPrompt, /request native approval and wait/)
  assert.match(
    normalizedPrompt,
    /If a relevant Skill is not installed, denied, or cannot load, report the exact ID and limitation first; only then use an established project workflow or the agent's built-in instructions/,
  )
  assert.match(normalizedPrompt, /Never install Skills or widen permissions/)
  assert.match(normalizedPrompt, /load each relevant installed Skill before related work/)
  assert.match(
    normalizedPrompt,
    /exclude `<setup root>\/templates\/skills\/` and its descendants from this target-project scan/i,
  )
  assert.match(
    normalizedPrompt,
    /every generated agent file.*contains the Skill-first workflow directly in its own instructions/i,
  )

  const agents = [
    "tech-lead",
    "analyst",
    "architect",
    "developer",
    "reviewer",
    "tester",
    "analyzer",
  ]
  for (const agent of agents) {
    const source = await readFile(
      new URL(`../templates/agents/${agent}.md`, import.meta.url),
      "utf8",
    )
    assert.match(source, /\.opencode\/AGENTS\.md/, `${agent} inherits shared rules`)
    assert.match(
      source,
      /## Mandatory Skill-first workflow/,
      `${agent} has a direct Skill-first rule`,
    )
    const normalizedSource = source.replace(/\s+/g, " ")
    assert.match(
      normalizedSource,
      /Before substantive work on every task, inspect the Skills advertised by OpenCode/,
      `${agent} checks Skills before work`,
    )
    assert.match(
      normalizedSource,
      /When a selected\/installed Skill matches the task, load it with the native `skill` tool before related work/,
      `${agent} loads selected Skills first`,
    )
    assert.match(
      normalizedSource,
      /it takes priority over generic agent guidance in its domain/,
      `${agent} prioritizes relevant Skill guidance`,
    )
    assert.match(
      normalizedSource,
      /If a matching Skill is missing, denied, or cannot load, report its exact ID and limitation first; only then use established project conventions or this agent's built-in workflow/,
      `${agent} uses fallback only when a matching Skill is unavailable`,
    )
    assert.match(
      source,
      /action: skill\s+resource: "\*"\s+effect: allow/,
      `${agent} can load Skills added after setup`,
    )
  }

  const analyzer = await readFile(
    new URL("../templates/agents/analyzer.md", import.meta.url),
    "utf8",
  )
  const normalizedAnalyzer = analyzer.replace(/\s+/g, " ")
  assert.match(
    normalizedAnalyzer,
    /Before analysis, inspect Skills currently advertised by OpenCode by ID and description/i,
  )
  assert.match(
    normalizedAnalyzer,
    /Name every relevant Skill ID in the initial plan, or explicitly say none apply/i,
  )
  assert.match(
    normalizedAnalyzer,
    /Load any selected or installed Skill relevant to the telemetry\/harness question before analysis/i,
  )
  assert.match(normalizedAnalyzer, /follow its complete workflow/i)
  assert.match(normalizedAnalyzer, /If a matching Skill is unavailable, report its ID and limitation first.*use established project conventions or this agent's built-in workflow/i)
  assert.match(normalizedAnalyzer, /cannot widen this agent's scope/i)

  const techLead = await readFile(
    new URL("../templates/agents/tech-lead.md", import.meta.url),
    "utf8",
  )
  const normalizedTechLead = techLead.replace(/\s+/g, " ")
  assert.match(
    normalizedTechLead,
    /Before each handoff, identify relevant Skill IDs and include them in the assignment/i,
  )
  assert.match(
    normalizedTechLead,
    /subagent to inspect its own advertised Skills and load every applicable one/i,
  )
  assert.match(normalizedTechLead, /a Skill loaded by the parent does not count/i)
})
test("development pipeline approves and hands off documentation before implementation", async () => {
  const techLead = await readFile(
    new URL("../templates/agents/tech-lead.md", import.meta.url),
    "utf8",
  )
  const techLeadPermissions = techLead.split("---")[1]
  const pipeline = techLead
    .slice(techLead.indexOf("## Pipeline"))
    .split("## Planning, checklist, and context management")[0]
  const analystStep = pipeline.indexOf("**analyst**")
  const architectStep = pipeline.indexOf("**architect**")
  const baselineApproval = pipeline.indexOf("Approve the design baseline before implementation")
  const userApproval = pipeline.indexOf("obtain and record explicit user approval before assigning the developer")
  const implementationLoop = pipeline.indexOf("For each task:")
  const developerStep = pipeline.indexOf("**developer**")
  const testerStep = pipeline.indexOf("**tester**")
  const reviewerStep = pipeline.lastIndexOf("**reviewer**")
  assert.ok(analystStep < architectStep)
  assert.ok(architectStep < baselineApproval)
  assert.ok(baselineApproval < userApproval)
  assert.ok(userApproval < implementationLoop)
  assert.ok(implementationLoop < developerStep)
  assert.ok(developerStep < testerStep)
  assert.ok(testerStep < reviewerStep)
  assert.match(techLead, /including trivial and one-line changes/i)
  assert.match(pipeline, /Never skip the analyst's impact assessment/i)
  assert.match(pipeline, /Never skip the architect's impact assessment/i)
  assert.match(pipeline, /reviewer approves the baseline in step 3.*explicit user approval before assigning the developer/i)
  assert.match(pipeline, /For an unchanged baseline, show the current documents and no-change evidence/i)
  assert.match(pipeline, /Do not treat reviewer approval as user approval/i)
  assert.match(pipeline, /single-select question with `Approve baseline and continue` and `Request changes or stop` options/i)
  assert.match(pipeline, /same approved local baseline as the developer and tester/i)
  assert.match(pipeline, /Do not assign implementation until the baseline is accepted/i)
  assert.match(pipeline, /assignment prompt must include the approved living component specification when mapped, local requirements, acceptance criteria, current relevant documentation/i)
  assert.match(pipeline, /receive the same approved local baseline as the developer and tester/i)
  assert.match(pipeline, /receive the same approved local requirements, current relevant documentation and acceptance criteria as the developer/i)
  assert.match(pipeline, /Do not assign post-implementation edits merely to make docs match code/i)
  assert.match(techLead, /Only the analyst and architect author or update project documentation/i)
  assert.match(techLead, /Route a requirements or acceptance-criteria gap to the analyst/i)
  assert.match(techLead, /If the developer discovers missing, incorrect or conflicting documentation, stop the affected implementation/i)
  assert.match(techLead, /## Blockers and decisions/)
  assert.match(techLead, /must not invent an answer or continue the affected work on an assumption/i)
  assert.match(techLead, /never ask again for a recorded choice/i)
  assert.doesNotMatch(
    techLeadPermissions,
    /action:\s*edit\s+resource:\s*"\.opencode\/docs\/\*\*"\s+effect:\s*allow/,
  )

  const developer = await readFile(
    new URL("../templates/agents/developer.md", import.meta.url),
    "utf8",
  )
  const developerPermissions = developer.split("---")[1]
  const tester = await readFile(
    new URL("../templates/agents/tester.md", import.meta.url),
    "utf8",
  )
  const testerPermissions = tester.split("---")[1]
  const reviewer = await readFile(
    new URL("../templates/agents/reviewer.md", import.meta.url),
    "utf8",
  )
  const reviewerPermissions = reviewer.split("---")[1]
  const analyst = await readFile(
    new URL("../templates/agents/analyst.md", import.meta.url),
    "utf8",
  )
  const architect = await readFile(
    new URL("../templates/agents/architect.md", import.meta.url),
    "utf8",
  )

  assert.match(
    developer,
    /approved design baseline in the assignment prompt from the canonical documentation root and follow the organization\/scope map in `\.opencode\/AGENTS\.md` when one is recorded/i,
  )
  assert.match(developer, /explicit user approval.*after reviewer approval/i)
  assert.match(developer, /If the approval record is missing, do not implement/i)
  assert.match(developer, /canonical documentation root and follow the organization\/scope map in `\.opencode\/AGENTS\.md` when one is recorded/i)
  assert.match(developer, /current reviewer-approved OpenAPI contract/i)
  assert.match(developer, /implement strictly according to the approved OpenAPI contract/i)
  assert.match(developer, /reviewer-approved AsyncAPI contract/i)
  assert.match(developer, /implement strictly according to the approved AsyncAPI contract/i)
  assert.match(developer, /Do not create, edit, move or delete project documentation/i)
  assert.match(
    developerPermissions,
    /action:\s*edit\s+resource:\s*"\*"\s+effect:\s*deny/,
  )
  assert.doesNotMatch(
    developerPermissions,
    /action:\s*edit\s+resource:\s*"\*"\s+effect:\s*allow/,
  )
  assert.doesNotMatch(
    developerPermissions,
    /action:\s*edit\s+resource:\s*"[^\n]+"\s+effect:\s*allow/,
  )
  assert.match(tester, /You are read-only/i)
  assert.match(tester, /Do not add, rewrite, repair or delete tests/i)
  assert.doesNotMatch(tester, /add missing tests/i)
  assert.match(testerPermissions, /action:\s*edit\s+resource:\s*"\*"\s+effect:\s*deny/)
  assert.doesNotMatch(
    testerPermissions,
    /action:\s*edit\s+resource:\s*"[^\n]+"\s+effect:\s*allow/,
  )
  assert.match(reviewer, /never edit or fix files/i)
  assert.match(reviewer, /Development-mode user approval gate.*pre-implementation verdict is a quality review, not user approval/i)
  assert.match(reviewer, /verify that approval preceded developer work/i)
  assert.match(reviewer, /review the tester's test-run evidence/i)
  assert.doesNotMatch(
    reviewerPermissions,
    /action:\s*edit\s+resource:\s*"[^\n]+"\s+effect:\s*allow/,
  )
  assert.match(analyst, /Own the requirements baseline/i)
  assert.match(analyst, /Do not guess, invent an answer or continue affected requirements work on an assumption/i)
  assert.match(architect, /Own the technical solution and its documentation/i)
  assert.match(tester, /same approved living specification and baseline the developer received/i)
  assert.match(tester, /explicit user approval.*before developer work/i)
  assert.match(tester, /testing evidence does not retroactively authorize implementation/i)
  assert.match(tester, /canonical documentation root in `\.opencode\/AGENTS\.md`, and follow its organization\/scope map when recorded/i)
  assert.match(tester, /approved baseline as the source of expected behavior/i)
  assert.match(tester, /do not infer expected behavior from current code/i)
  assert.match(reviewer, /include the same local baseline given to the developer and tester/i)
  assert.match(reviewer, /report the exact question to tech-lead instead of guessing/i)
  assert.match(reviewer, /compare changed code and tests with the same living specification and other local documents/i)
  assert.match(reviewer, /API\/event contracts/i)
  assert.match(reviewer, /applicable AsyncAPI contract/i)
  assert.match(reviewer, /canonical documentation root recorded in `\.opencode\/AGENTS\.md`/i)
  assert.match(tester, /compare the implementation and tests with the approved OpenAPI/i)
  assert.match(tester, /approved AsyncAPI contract/i)
  assert.match(architect, /canonical documentation root from `\.opencode\/AGENTS\.md`/i)
  assert.match(architect, /complete, current OpenAPI contract covers that service before implementation/i)
  assert.match(architect, /<documentation root>\/contracts\//i)
  assert.match(architect, /mapped AsyncAPI contract before implementation/i)
  assert.match(architect, /load `asyncapi-spec-generation` through the native `skill` tool/i)
  assert.match(techLead, /reviewer approval of the complete OpenAPI contract before implementation/i)
  assert.match(techLead, /reviewer approval of the applicable AsyncAPI contract before implementation/i)
  assert.match(techLead, /canonical root and domain\/component path from `\.opencode\/AGENTS\.md`/i)
  assert.match(analyst, /current accepted, non-superseded decisions as settled and binding/i)
  assert.match(analyst, /Record every user decision about requirements.*selected option and its source\/status/i)
  assert.match(architect, /not already settled by an active accepted ADR, project rule, or verified existing architecture\/configuration/i)
  assert.match(architect, /if PostgreSQL is the accepted database, do not reopen the database choice/i)
  assert.match(architect, /ask the user through tech-lead's native question dialog before choosing/i)
  assert.match(reviewer, /Decision continuity: compare the task and implementation with current accepted/i)
  assert.match(techLead, /Treat current accepted, non-superseded user decisions as binding/i)
  assert.match(techLead, /mark it accepted only when the user clearly chose it/i)

  const setupPrompt = await readFile(new URL("../opencode-setup-prompt.md", import.meta.url), "utf8")
  const normalizedSetupPrompt = setupPrompt.replace(/\s+/g, " ")
  assert.match(
    normalizedSetupPrompt,
    /Every development task, including trivial edits, must be orchestrated by tech-lead/i,
  )
  assert.match(normalizedSetupPrompt, /documentation is maintained in both usage modes/i)
  assert.match(normalizedSetupPrompt, /standard documentation directory: `\.opencode\/docs\/`.*`contracts` for API\/event contracts/i)
  assert.match(normalizedSetupPrompt, /For every development task.*applicable API\/event contracts must be recorded.*before implementation/i)
  assert.match(normalizedSetupPrompt, /Development-mode approval gate.*explicit approval before assigning the developer/i)
  assert.match(normalizedSetupPrompt, /reviewer approval alone is not user approval/i)
  assert.match(normalizedSetupPrompt, /In Documentation mode, omit the development-mode approval-gate rule/i)
  assert.match(normalizedSetupPrompt, /If a consequential technical choice required by the task is not specified.*native question dialog/i)
  assert.match(normalizedSetupPrompt, /canonical local documentation/i)
  assert.match(normalizedSetupPrompt, /external, pasted or other-repository documents are source material only/i)
  assert.match(normalizedSetupPrompt, /Current accepted user decisions recorded in canonical documentation.*are binding by default/i)
  assert.match(normalizedSetupPrompt, /A feature-scoped override does not change the project-wide decision/i)
  const openapiSkill = await readFile(
    new URL("../templates/skills/openapi-spec-generation/SKILL.md", import.meta.url),
    "utf8",
  )
  assert.match(openapiSkill, /reviewer-approved contract before implementation/i)
  const asyncapiSkill = await readFile(
    new URL("../templates/skills/asyncapi-spec-generation/SKILL.md", import.meta.url),
    "utf8",
  )
  assert.match(asyncapiSkill, /review approval for the contract before implementation/i)
  assert.match(
    normalizedSetupPrompt,
    /If any agent encounters missing, ambiguous, contradictory or unverified information.*it must not invent an answer/i,
  )
  assert.match(normalizedSetupPrompt, /do not use an assumption as a substitute/i)
  assert.doesNotMatch(normalizedSetupPrompt, /No documentation maintained by agents/i)
})
