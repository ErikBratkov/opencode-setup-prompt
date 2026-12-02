import assert from "node:assert/strict"
import { readFile, readdir } from "node:fs/promises"
import test from "node:test"

const prompt = await readFile(
  new URL("../opencode-setup-prompt.md", import.meta.url),
  "utf8",
)

test("optional catalog skill selection supports multiple choices", () => {
  assert.match(prompt, /required.*must not be presented as selectable options/i)
  assert.match(prompt, /Set multi-select \(`multiple: true` or its equivalent\)/i)
  assert.match(prompt, /never use a single-choice menu of skill IDs/i)
  assert.match(prompt, /If the dialog cannot offer multi-select, ask repeated single-select questions through the same native dialog/i)
  assert.match(prompt, /never replace it with a numbered chat list/i)
})

test("unknown skill relevance exposes the full optional catalog for selection", () => {
  assert.match(prompt, /mark its fit as unknown, not not applicable/i)
  assert.match(
    prompt,
    /when no optional skill can be confidently recommended.*offer every optional catalog skill as a multi-select choice/i,
  )
})

test("existing skill translation is opt-in and preserves user-owned prose by default", () => {
  const normalizedPrompt = prompt.replace(/\s+/g, " ")
  assert.match(
    normalizedPrompt,
    /preserve all pre-existing skill prose by default.*explicitly named in the current request or selected in Step 1/i,
  )
  assert.match(
    normalizedPrompt,
    /offer a separate multi-select translation choice, including "none"/i,
  )
  assert.match(
    normalizedPrompt,
    /In unattended setup, translate none unless the current request explicitly names the skill/i,
  )
  assert.match(
    normalizedPrompt,
    /In merge mode, preserve user-authored prose unless the user explicitly selected the merged skill for translation/i,
  )
  assert.doesNotMatch(
    normalizedPrompt,
    /all human-readable prose in every skill under `\.opencode\/skills\/` must be in the selected language/i,
  )
})

test("language selection locks all follow-up dialogue to the chosen language", () => {
  const normalizedPrompt = prompt.replace(/\s+/g, " ")
  assert.match(
    normalizedPrompt,
    /The very next response must acknowledge the choice in that language/,
  )
  assert.match(
    normalizedPrompt,
    /translate every human-readable part—including its heading, question text, option labels, option descriptions, confirmation text, and free-text instructions/,
  )
  assert.match(
    normalizedPrompt,
    /For every interactive choice, approval, clarification, or confirmation from any agent, call OpenCode's native `question` tool so the choices appear in its standard selectable dialog/,
  )
  assert.match(
    normalizedPrompt,
    /Supply the selected-language text in every agent-controlled field \(`header`, `question`, option labels and descriptions\)/,
  )
  assert.match(
    normalizedPrompt,
    /do not write numbered choices in ordinary chat or add a duplicate custom-answer option/,
  )
  assert.match(
    normalizedPrompt,
    /If the native question tool is unavailable, do not substitute a prose list for a decision requiring the user's choice or consent/,
  )
  assert.match(
    normalizedPrompt,
    /Translate the visible labels and descriptions into the selected language.*keep the canonical mode values `development` and `documentation` unchanged/,
  )
})

test("interactive agent questions use OpenCode's selectable dialog", async () => {
  const normalizedPrompt = prompt.replace(/\s+/g, " ")
  const techLead = await readFile(
    new URL("../templates/agents/tech-lead.md", import.meta.url),
    "utf8",
  )
  const normalizedTechLead = techLead.replace(/\s+/g, " ")
  assert.match(
    normalizedPrompt,
    /call OpenCode's native `question` tool so the choices appear in its standard selectable dialog/,
  )
  assert.match(
    normalizedPrompt,
    /collect all independent blocking questions left after the study into a request.*present them through OpenCode's native question dialog/i,
  )
  assert.match(
    normalizedPrompt,
    /Before writing, show a summary of changes per file.*request confirmation through the same dialog/i,
  )
  assert.match(
    normalizedPrompt,
    /Use the quoted heading and explanation as the dialog's question text, and turn each numbered response below into a separate selectable option/i,
  )
  assert.match(
    normalizedPrompt,
    /Native question dialog \(every agent\).*A subagent reports the exact question, evidence, and selectable options to tech-lead/i,
  )
  assert.match(
    normalizedTechLead,
    /Present the exact question, evidence, and 2-4 selectable options by calling OpenCode's native `question` tool/i,
  )
  assert.match(
    normalizedTechLead,
    /Subagents must route questions to you rather than ask the user directly/i,
  )
})

test("setup always creates shared rules and documentation skeletons", () => {
  const normalizedPrompt = prompt.replace(/\s+/g, " ")
  assert.match(
    normalizedPrompt,
    /\.opencode\/AGENTS\.md` is required in every setup.*including an empty repository and documentation-only mode/i,
  )
  assert.match(
    normalizedPrompt,
    /When the documentation set is empty, materialize the user's selected shared-tree or component-partitioned template in either usage mode.*`diagrams\/er\/`.*`contracts\/`/i,
  )
  assert.match(
    normalizedPrompt,
    /Keep the template-provided `\.gitkeep` in every documentation-tree directory.*ensure every other required directory left empty after installation contains `\.gitkeep`/,
  )
  assert.match(
    normalizedPrompt,
    /planned application or docs-site scaffold does not defer these documentation folders/i,
  )
  assert.match(
    normalizedPrompt,
    /If the catalog lacks `security-review` or `technical-writing`.*still create the mandatory `\.opencode\/AGENTS\.md` and selected documentation skeleton/i,
  )
  assert.match(
    normalizedPrompt,
    /`.opencode\/AGENTS\.md` records the chosen canonical local documentation root.*every required directory that is empty has `.gitkeep`/i,
  )
  assert.match(
    normalizedPrompt,
    /Separately verify that `.opencode\/AGENTS\.md`, the chosen documentation root, and the standard documentation directories were created/i,
  )
  assert.match(normalizedPrompt, /standard documentation directory: `\.opencode\/docs\/`.*`contracts` for API\/event contracts/i)
  assert.match(normalizedPrompt, /`diagrams\/er`/)
  assert.match(normalizedPrompt, /When a new structure is selected in either usage mode, copy the selected template/i)
})

test("database schema changes follow an ER-first migration workflow", async () => {
  const normalizedPrompt = prompt.replace(/\s+/g, " ")
  const architect = await readFile(
    new URL("../templates/agents/architect.md", import.meta.url),
    "utf8",
  )
  const developer = await readFile(
    new URL("../templates/agents/developer.md", import.meta.url),
    "utf8",
  )
  const techLead = await readFile(
    new URL("../templates/agents/tech-lead.md", import.meta.url),
    "utf8",
  )
  const reviewer = await readFile(
    new URL("../templates/agents/reviewer.md", import.meta.url),
    "utf8",
  )
  const tester = await readFile(
    new URL("../templates/agents/tester.md", import.meta.url),
    "utf8",
  )
  const erSkill = await readFile(
    new URL("../templates/skills/er-diagram-design/SKILL.md", import.meta.url),
    "utf8",
  )
  assert.match(normalizedPrompt, /standard documentation directory: `\.opencode\/docs\/`.*`diagrams\/er`/i)
  assert.match(normalizedPrompt, /identify `er-diagram-design` as recommended when present/i)
  assert.match(architect, /update the ER diagram first as the approved target schema.*reviewer approval before migration implementation/i)
  assert.match(architect, /default is `<documentation root>\/diagrams\/er\/`/i)
  assert.match(developer, /first confirm the ER target diagram is reviewer-approved, then write the migration directly from that model/i)
  assert.match(developer, /load `er-diagram-design` with the native `skill` tool/i)
  assert.match(techLead, /reviewer approval of the updated ER target model before the developer writes a migration/i)
  assert.match(techLead, /The developer derives the migration from this approved diagram/i)
  assert.match(reviewer, /ER target diagram was updated and approved before migration implementation/i)
  assert.match(tester, /compare the resulting schema to the ER diagram/i)
  assert.match(erSkill, /mark it clearly as planned\/pending migration/i)
  assert.match(erSkill, /diagram must accurately describe the repository schema after the migration/i)
})

test("HLD and LLD have distinct scopes and avoid duplicating canonical artifacts", async () => {
  const normalizedPrompt = prompt.replace(/\s+/g, " ")
  const architect = await readFile(
    new URL("../templates/agents/architect.md", import.meta.url),
    "utf8",
  )
  const analyst = await readFile(
    new URL("../templates/agents/analyst.md", import.meta.url),
    "utf8",
  )
  const developer = await readFile(
    new URL("../templates/agents/developer.md", import.meta.url),
    "utf8",
  )
  const reviewer = await readFile(
    new URL("../templates/agents/reviewer.md", import.meta.url),
    "utf8",
  )
  const techLead = await readFile(
    new URL("../templates/agents/tech-lead.md", import.meta.url),
    "utf8",
  )
  assert.match(normalizedPrompt, /The overall system HLD remains at shared `architecture\/overview\.md`; component design belongs in the component folder/)
  assert.match(normalizedPrompt, /Do not create unverified component-specific directories or placeholder LLDs during setup/i)
  assert.match(architect, /HLD \(high-level design\).*describes the system as a whole/i)
  assert.match(architect, /LLD \(low-level design\).*only when the change is complex enough/i)
  assert.match(architect, /link to them from HLD\/LLD instead of copying their contents/i)
  assert.match(analyst, /read the documentation organization\/scope map.*relevant HLD and any applicable component LLD/i)
  assert.match(developer, /relevant ADRs, HLD, any applicable LLD/i)
  assert.match(reviewer, /HLD\/LLD separation/i)
  assert.match(techLead, /create\/update a component LLD only for substantial component-level complexity/i)
  assert.match(techLead, /HLD changes are warranted and accurate/i)
})

test("docs-as-code organization is selected before its documentation root and mapped for agents", async () => {
  const existingStructureIndex = prompt.indexOf(
    "**Existing documentation structure (Documentation mode with existing documentation).**",
  )
  const organizationIndex = prompt.indexOf(
    "**Documentation organization (when a new structure is needed).**",
  )
  const rootIndex = prompt.indexOf("**Documentation root.**")
  const [analyst, architect, developer, reviewer, techLead, tester] =
    await Promise.all(
      ["analyst", "architect", "developer", "reviewer", "tech-lead", "tester"].map(
        async (agent) =>
          readFile(
            new URL(`../templates/agents/${agent}.md`, import.meta.url),
            "utf8",
          ),
      ),
    )
  const [sharedTree, partitioned, componentReadme, componentScope] = await Promise.all([
    readFile(
      new URL(
        "../templates/documentation/shared-tree/README.md",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../templates/documentation/partitioned/README.md",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../templates/documentation/partitioned/components/README.md",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../templates/documentation/partitioned/components/_scope-template/README.md",
        import.meta.url,
      ),
      "utf8",
    ),
  ])
  assert.ok(existingStructureIndex >= 0)
  assert.ok(organizationIndex > existingStructureIndex)
  assert.ok(rootIndex > organizationIndex)
  assert.match(prompt, /Use the current structure.*Configure a new structure/s)
  assert.match(prompt, /not merely because files were exported into the repository/i)
  assert.match(prompt, /treat exported\/legacy docs as read-only sources/i)
  assert.match(prompt, /templates\/documentation\/shared-tree\//)
  assert.match(prompt, /templates\/documentation\/partitioned\//)
  assert.match(prompt, /copy the component collection guide/i)
  assert.match(prompt, /when the user chooses the existing documentation structure, do not copy either layout template/i)
  assert.match(prompt, /Translate copied template prose into the selected documentation language/i)
  assert.match(sharedTree, /Directory guide/)
  assert.match(sharedTree, /`contracts\/` — canonical OpenAPI and AsyncAPI contracts/)
  assert.match(partitioned, /root-level directories for genuinely shared or cross-scope material/i)
  assert.match(partitioned, /one `components\/` collection/i)
  assert.match(partitioned, /optional `domains\/` collection supplements this structure.*not an alternative to the component catalog/i)
  assert.match(componentReadme, /microservice, frontend application, migration repository/i)
  assert.match(componentScope, /single living specification and development brief/i)
  assert.match(componentScope, /overall system HLD remains at the shared `architecture\/` root/i)
  assert.match(prompt, /Use a single-select question with exactly these organization choices/i)
  assert.match(prompt, /One shared tree by document type \(shared structure\)/i)
  assert.match(prompt, /Partition by components/i)
  assert.match(prompt, /for example, a microservice, frontend application, or migration repository/i)
  assert.match(prompt, /`domains\/` collection is supplementary, not a separate organization choice/i)
  assert.doesNotMatch(prompt, /^- \*\*By business domains\*\*/m)
  assert.doesNotMatch(prompt, /By systems\/services|By modules\/components/i)
  assert.match(prompt, /native question dialog supplies its own custom-answer entry/i)
  assert.match(prompt, /Ask dependent Documentation-mode questions in order: if existing documentation was found, first ask whether to keep its current structure or configure a new one; if new structure is selected.*ask the organization question; then ask for the documentation root/i)
  assert.match(prompt, /In Development mode.*when the user chooses to keep it, map its existing structure and skip the organization question.*when the user chooses new documents or reorganization, ask the organization question/i)
  assert.match(prompt, /do not bundle the root-path question into this choice/i)
  assert.match(prompt, /record the organization choice in `\.opencode\/AGENTS\.md` as `flat`.*or `components`/i)
  assert.doesNotMatch(prompt, /using `flat`, `domains`, `components`/)
  assert.match(prompt, /use the shared-tree template and report that default/i)
  assert.match(prompt, /When the component-partitioned organization is selected, record its exact model, stable component IDs, canonical owners, and paths/i)
  assert.match(analyst, /documentation organization\/scope map.*map verified existing canonical paths first/i)
  assert.match(architect, /documentation organization\/scope map.*map verified existing canonical paths first/i)
  assert.match(developer, /follow the organization\/scope map in `\.opencode\/AGENTS\.md` when one is recorded; otherwise map verified existing canonical paths first/i)
  assert.match(reviewer, /Documentation scope\/ownership.*maintained existing path\/navigation/i)
  assert.match(techLead, /documentation organization\/scope map \(when present\)/i)
  assert.match(techLead, /follow verified maintained project paths and use the standard shared-tree layout only when no maintained structure exists/i)
  assert.match(tester, /follow its organization\/scope map when recorded; otherwise map verified existing canonical paths first/i)
})

test("living component specifications drive development without per-change files", async () => {
  const [techLead, analyst, architect, developer, reviewer, tester, sharedSpec, componentSpec, componentReadme] =
    await Promise.all([
      "tech-lead",
      "analyst",
      "architect",
      "developer",
      "reviewer",
      "tester",
    ].map((agent) =>
      readFile(new URL(`../templates/agents/${agent}.md`, import.meta.url), "utf8"),
    ).concat([
      readFile(
        new URL(
          "../templates/documentation/shared-tree/specifications/specification-template.md",
          import.meta.url,
        ),
        "utf8",
      ),
      readFile(
        new URL(
          "../templates/documentation/partitioned/components/_scope-template/specification.md",
          import.meta.url,
        ),
        "utf8",
      ),
      readFile(
        new URL(
          "../templates/documentation/partitioned/components/_scope-template/README.md",
          import.meta.url,
        ),
        "utf8",
      ),
    ]))

  assert.match(prompt, /one living spec `spec-<short-kebab-description>\.md`/)
  assert.match(prompt, /Do not create per-change spec, plan, or task files/i)
  assert.match(prompt, /Keep the template-provided `\.gitkeep` in every documentation-tree directory/i)
  assert.match(techLead, /each verified, independently maintained component has one canonical living specification.*normative, prompt-like development brief/i)
  assert.match(techLead, /They update it before implementation; the reviewer approves the updated baseline; the developer then updates code and tests/i)
  assert.match(techLead, /Do not create a new feature specification, plan, task file, or `changes\/` archive/i)
  assert.match(techLead, /Whenever a task changes a canonical document or implementation, inspect the owning component specification and follow its links and references/i)
  assert.match(techLead, /account for every relevant linked artifact as either updated or verified unchanged with evidence/i)
  assert.match(analyst, /update the same owning living component specification when agreed behavior changes, before implementation/i)
  assert.match(analyst, /inspect its incoming and outgoing links and the related component spec, contracts, diagrams, and implementation references/i)
  assert.match(architect, /Update the same canonical living component specification when approved technical behavior or constraints change/i)
  assert.match(architect, /Whenever a specification, contract, ADR, diagram, architecture page, or other canonical document changes, inspect its incoming and outgoing links/i)
  assert.match(developer, /Do not create or expect a separate per-change spec, plan, or task file/i)
  assert.match(reviewer, /behavior-changing task updates that same file/i)
  assert.match(reviewer, /trace links\/references both from and to the changed artifact/i)
  assert.match(tester, /same approved living specification and baseline the developer received/i)
  for (const spec of [sharedSpec, componentSpec]) {
    assert.match(spec, /## Requirements and acceptance criteria/i)
    assert.match(spec, /## Development brief/i)
    assert.match(spec, /update the implementation and tests to conform in the same task/i)
    assert.match(spec, /C4 and sequence diagrams, ER model, OpenAPI\/AsyncAPI contracts/i)
  }
  assert.match(componentReadme, /service, frontend, or migration repository/i)
  assert.match(componentReadme, /this component's single living specification and development brief/i)
  assert.match(techLead, /Whenever a task changes a canonical document or implementation, inspect the owning component specification and follow its links and references to related requirements, acceptance criteria, ADRs, HLD, C4\/sequence\/ER diagrams, API\/event contracts, navigation pages, code, and tests/i)

  async function checkDirectoryMarkers(directory) {
    const entries = await readdir(directory, { withFileTypes: true })
    assert.ok(
      entries.some((entry) => entry.isFile() && entry.name === ".gitkeep"),
      `Missing .gitkeep in ${directory.pathname}`,
    )
    await Promise.all(
      entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => checkDirectoryMarkers(new URL(`${entry.name}/`, directory))),
    )
  }
  await checkDirectoryMarkers(
    new URL("../templates/documentation/", import.meta.url),
  )
})

test("documentation setup branches correctly for empty, existing, flat, and partitioned projects", () => {
  const normalizedPrompt = prompt.replace(/\s+/g, " ")

  assert.match(
    normalizedPrompt,
    /If Step 0 found no existing documentation set, skip the current\/new question/i,
  )
  assert.match(
    normalizedPrompt,
    /when none exists, configure the standard structure anew and report this default/i,
  )
  assert.match(
    normalizedPrompt,
    /For each verified or explicitly approved component, copy `specification-template\.md` as its one `spec-<short-kebab-description>\.md` into `specifications\//i,
  )
  assert.match(
    normalizedPrompt,
    /include enough component scope in the filename to avoid collisions/i,
  )
  assert.match(
    normalizedPrompt,
    /components collection guide, and the component template only for each verified component/i,
  )
  assert.match(
    normalizedPrompt,
    /For each verified component, reuse one existing canonical page.*otherwise create one `spec-<short-kebab-description>\.md` in the component's established owner folder/i,
  )
  assert.match(
    normalizedPrompt,
    /When the user chooses the existing documentation structure, do not copy either layout template.*otherwise create one `spec-<short-kebab-description>\.md` per verified component/i,
  )
  assert.match(
    normalizedPrompt,
    /If no suitable owner folder can be identified, ask before choosing a location/i,
  )
  assert.match(
    normalizedPrompt,
    /When the user chooses a new structure, keep all legacy sources read-only.*Never overwrite existing pages, templates, or diagrams/i,
  )
  assert.match(
    normalizedPrompt,
    /For \*\*Development mode only\*\*, when Step 0 found existing documentation, ask how to treat it.*\(a\) \*\*Keep the existing documentation\*\*.*\(b\) \*\*Use the chosen path for new documents\*\*.*\(c\) \*\*Rework existing documentation/i,
  )
  assert.match(
    normalizedPrompt,
    /In Development mode, skip the current-vs-new question; when existing documentation is kept, follow its recorded\/verified mapping, and when new\/reorganized documentation is selected, ask the organization question before the root question/i,
  )
})

test("API and event contracts are documented before implementation", async () => {
  const normalizedPrompt = prompt.replace(/\s+/g, " ")
  const architect = await readFile(
    new URL("../templates/agents/architect.md", import.meta.url),
    "utf8",
  )
  const techLead = await readFile(
    new URL("../templates/agents/tech-lead.md", import.meta.url),
    "utf8",
  )
  assert.match(normalizedPrompt, /Map ER diagram, OpenAPI, and AsyncAPI paths.*those artifacts exist or are planned/i)
  assert.match(normalizedPrompt, /identify `asyncapi-spec-generation` as recommended when present/i)
  assert.match(architect, /create or update the mapped AsyncAPI contract before implementation/i)
  assert.match(architect, /load `asyncapi-spec-generation` through the native `skill` tool/i)
  assert.match(techLead, /reviewer approval of the applicable AsyncAPI contract before implementation/i)
  assert.match(techLead, /not specified in the request, accepted ADRs, project rules or verifiable existing architecture\/configuration.*native user question/i)
  assert.match(techLead, /database, cache, broker and persistence-model decisions/i)
  assert.match(techLead, /Record every user choice about technical design.*in an accepted ADR/i)
})

test("AGENTS.md rules are rechecked dynamically and nearest scope takes precedence", () => {
  const normalizedPrompt = prompt.replace(/\s+/g, " ")
  assert.match(
    normalizedPrompt,
    /record the root file as present or absent at inventory time/i,
  )
  assert.match(
    normalizedPrompt,
    /Before any operation on files in a directory, recheck every `AGENTS\.md` from the project root through that directory/i,
  )
  assert.match(
    normalizedPrompt,
    /If an instruction file appears or changes while work is in progress, pause work in its scope and reread it before continuing/i,
  )
  assert.match(
    normalizedPrompt,
    /for conflicts within a nested file's scope, follow the closest applicable file/i,
  )
  assert.match(
    normalizedPrompt,
    /Never let a nested rule weaken system\/user instructions, safety requirements, or native permissions and hard-deny policies/i,
  )
  assert.match(
    normalizedPrompt,
    /Verify that `.opencode\/AGENTS\.md` requires discovery of the project-root and all applicable nested `AGENTS\.md` files/i,
  )
})

test("update mode reconciles existing template-derived setup files", () => {
  const normalizedPrompt = prompt.replace(/\s+/g, " ")
  assert.match(
    normalizedPrompt,
    /Every update run reconciles existing files with the current source.*Do not treat file existence as proof that a file is current/i,
  )
  assert.match(
    normalizedPrompt,
    /Refresh `.opencode\/AGENTS\.md`, generated core-agent template content, and generated permission structure to the current rules while preserving project facts, `## Project rules`, custom `model`\/frontmatter fields/i,
  )
  assert.match(
    normalizedPrompt,
    /In interactive mode, present the complete update plan and get the Step 2\/Step 1 confirmation before writing/i,
  )
  assert.match(
    normalizedPrompt,
    /honor any explicit "keep" choice and do not refresh that file/i,
  )
  assert.match(
    normalizedPrompt,
    /carry forward the previously installed optional catalog-skill set by default/i,
  )
  assert.match(
    normalizedPrompt,
    /mark the previously installed optional catalog Skills as the recommended multi-select choices and carry them forward if the user gives no new selection/i,
  )
  assert.match(
    normalizedPrompt,
    /An explicit "none" means add no optional Skills; it does not uninstall existing ones/i,
  )
  assert.match(
    normalizedPrompt,
    /refresh previously installed required and carried-forward optional catalog Skills from the current source when their catalog-derived core and supporting files are demonstrably unedited/i,
  )
  assert.match(
    normalizedPrompt,
    /For an already-installed Analyzer or Hooks component, preserve the opt-in state and compare every component file to the current source/i,
  )
  assert.match(
    normalizedPrompt,
    /Do not claim "already up to date" while a managed file is stale or an update was skipped/i,
  )
})

test("optional Migrator is primary, staged, source-aware, and fully accountable", async () => {
  const promptText = prompt.replace(/\s+/g, " ")
  const migrator = await readFile(
    new URL("../templates/agents/migrator.md", import.meta.url),
    "utf8",
  )
  const techLead = await readFile(
    new URL("../templates/agents/tech-lead.md", import.meta.url),
    "utf8",
  )
  const preCommit = await readFile(
    new URL("../.pre-commit-config.yaml", import.meta.url),
    "utf8",
  )

  assert.match(
    promptText,
    /If Step 0 found legacy documents or attachments.*ask whether to install (?:Migrator|it) through the native question dialog/i,
  )
  assert.match(
    promptText,
    /Yes is explicit consent to add `\.opencode\/agents\/migrator\.md` with `mode: primary`/,
  )
  assert.match(promptText, /It is never a subagent, a tech-lead pipeline step, or `default_agent`/i)
  assert.match(promptText, /does not create `\.migration\/` during setup/i)
  assert.match(migrator, /^mode: primary$/m)
  assert.match(migrator, /must not become the project's `default_agent`/)
  assert.match(migrator, /Confirm source and migration mode before reading/i)
  assert.match(migrator, /Migrate with source links/i)
  assert.match(migrator, /Full transfer to docs-as-code/i)
  assert.match(migrator, /build a recursive, linked document\/asset tree/i)
  assert.match(
    migrator,
    /process exactly one new or changed source document per migration work unit/i,
  )
  assert.match(migrator, /Explicit source update.*recursively re-scan/i)
  assert.match(migrator, /never silently overwrite user edits/i)
  assert.match(migrator, /Attempt to inspect every image and attachment/i)
  assert.match(migrator, /safe file-reading\/vision\/OCR capabilities/i)
  assert.match(migrator, /Preserve original attachments unchanged/i)
  assert.match(migrator, /Coverage is mandatory.*exactly one accounted state/i)
  assert.match(migrator, /unvisited or unaccounted for/i)
  assert.match(migrator, /`.migration\/inventory\.md`/)
  assert.match(migrator, /`.migration\/items\/<stable-id>\.md`/)
  assert.match(migrator, /### 3\. Completion report/)
  assert.match(migrator, /Launch the read-only reviewer as a subagent/)
  assert.match(migrator, /Do not mark the item `migrated` until reviewer approval/)
  assert.match(migrator, /Do not create or declare the report final while any migrated\/updated item lacks recorded reviewer approval/)
  assert.match(migrator, /Assumed document type/)
  assert.match(migrator, /Source link\/path\(s\)/)
  assert.match(migrator, /Count/)
  assert.match(migrator, /Why not transferred \/ disposition/)
  assert.match(migrator, /Recommended action/)
  assert.match(
    techLead,
    /Migrator is a standalone primary agent and must never be invoked or delegated to by you/i,
  )
  assert.match(techLead, /The user selects Migrator directly/i)
  assert.ok(
    preCommit.includes("exclude: ^templates/agents/(tech-lead|migrator)\\.md$"),
  )
})
