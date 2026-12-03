import assert from "node:assert/strict"
import { readFile, readdir } from "node:fs/promises"
import test from "node:test"

const prompt = await readFile(
  new URL("../opencode-setup-prompt.md", import.meta.url),
  "utf8",
)

test("optional catalog skill selection supports multiple choices", () => {
  const normalizedPrompt = prompt.replace(/\s+/g, " ")
  assert.match(prompt, /Every catalog Skill is optional/i)
  assert.match(prompt, /offer every catalog Skill and let the user choose any combination, including none/i)
  assert.match(
    normalizedPrompt,
    /Do not ask the user to choose Skills from a Markdown table, chat list, or free-text reply.*The native multi-select dialog below is the sole selector/i,
  )
  assert.match(
    normalizedPrompt,
    /A catalog table, if shown for reference, is informational only.*must not contain checkboxes or ask the user to select rows/i,
  )
  assert.match(
    normalizedPrompt,
    /After any optional informational overview, ask which Skills to install through a separate native question dialog; this dialog alone collects the selection/i,
  )
  assert.match(
    normalizedPrompt,
    /enumerate `<setup root>\/templates\/skills\/\*\/SKILL\.md`; every result is one catalog entry whose ID is its immediate parent directory/i,
  )
  assert.match(
    normalizedPrompt,
    /Create exactly one distinct selectable option per ID.*compare the option-label ID set and count.*fix any missing, extra, merged, or duplicate option/i,
  )
  assert.match(
    normalizedPrompt,
    /Recommendation affects ordering, marker, and descriptions only; it never filters availability/i,
  )
  assert.match(
    normalizedPrompt,
    /split the complete catalog across multiple multi-select questions instead of truncating it/i,
  )
  assert.match(
    normalizedPrompt,
    /ask a separate native yes\/no question for every ID rather than offering a single-choice menu of IDs/i,
  )
  assert.match(
    normalizedPrompt,
    /Do not add a "Do not install skills" option: the user installs none by leaving all Skill choices unchecked/i,
  )
  assert.match(normalizedPrompt, /Keep each exact catalog ID in its option label/i)
  assert.match(prompt, /Set multi-select \(`multiple: true` or its equivalent\)/i)
  assert.match(
    normalizedPrompt,
    /put currently recommended Skills first and suffix their labels with `\(Recommended\)`/i,
  )
  assert.match(prompt, /OpenCode 2\.4\.4 question options support `label` and `description` but no preselection field/i)
  assert.match(
    normalizedPrompt,
    /do not invent a `selected` property or claim that recommended options are already checked/i,
  )
  assert.match(prompt, /For Documentation mode, recommend all Skills except those primarily for writing, reviewing, or testing code\/code frameworks and external-system integrations not verified as active/i)
  assert.match(prompt, /dynamically classify future additions by their descriptions and full content/i)
  assert.match(prompt, /Agents must load and follow a selected\/installed Skill whenever its scope matches their task; it takes priority over generic agent guidance/i)
})

test("setup source permissions are checked before target writes", () => {
  const normalizedPrompt = prompt.replace(/\s+/g, " ")
  const opening = prompt.slice(0, prompt.indexOf("## Setup source and automation"))
  assert.match(
    opening,
    /Do not create or modify any target-project file or directory until setup-source preflight passes/i,
  )
  assert.match(
    normalizedPrompt,
    /Before any target-project write, verify that the resolved setup prompt and every selected\/required source template needed for this run can be read under the current native permissions/i,
  )
  assert.match(
    normalizedPrompt,
    /request exactly the read-only source scope through OpenCode's native permission flow/i,
  )
  assert.match(
    normalizedPrompt,
    /In unattended mode, if that permission cannot be obtained, stop before creating or modifying target files/i,
  )
})

test("shell commands ask by default except the exact local validation allowlist", async () => {
  const roles = [
    "tech-lead",
    "analyst",
    "architect",
    "developer",
    "reviewer",
    "tester",
  ]
  const safeLocalCommands = [
    "git status --short --branch",
    "git diff --check",
    "git diff --stat",
    "opencode --version",
    "opencode --help",
    "opencode debug agents --help",
    "opencode run --help",
  ]
  for (const role of roles) {
    const agent = await readFile(
      new URL(`../templates/agents/${role}.md`, import.meta.url),
      "utf8",
    )
    const frontmatter = agent.match(/^---\n([\s\S]*?)\n---/m)?.[1]
    assert.ok(frontmatter, `${role} has frontmatter`)
    const shellRules = [
      ...frontmatter.matchAll(
        /^  - action: shell\n    resource: ([^\n]+)\n    effect: (allow|ask|deny)$/gm,
      ),
    ].map(([, resource, effect]) => ({ resource, effect }))
    assert.ok(
      shellRules.some(
        ({ resource, effect }) => resource === '"*"' && effect === "ask",
      ),
      `${role} asks for shell by default`,
    )
    assert.equal(
      shellRules.filter(({ effect }) => effect === "ask").length,
      1,
      `${role} has no redundant shell ask rules`,
    )
    assert.deepEqual(
      shellRules
        .filter(({ effect }) => effect === "allow")
        .map(({ resource }) => resource),
      safeLocalCommands.map((command) => `"${command}"`),
      `${role} has only the exact read-only validation allowlist`,
    )
  }

  const configBlock = prompt.match(
    /"permissions": \[\n([\s\S]*?)\n\s*\]\n\s*```/,
  )?.[1]
  assert.ok(configBlock, "Step 4 has a permissions example")
  assert.match(
    configBlock,
    /\{ "action": "shell", "resource": "\*", "effect": "ask" \}/,
  )
  assert.deepEqual(
    [...configBlock.matchAll(/"action": "shell", "resource": "([^"]+)", "effect": "allow"/g)]
      .map(([, resource]) => resource),
    safeLocalCommands,
    "Step 4 only globally allows the exact read-only validation commands",
  )
  assert.doesNotMatch(configBlock, /"action": "(?:webfetch|websearch|browser|external_directory|\\*_\*)",[^}]*"effect": "allow"/)
  assert.match(prompt, /exact, evidence-verified local command/i)
  assert.match(prompt, /no glob wildcards, chaining, pipes, redirections/i)
})

test("developer edit permissions are deny-by-default and project-scoped", async () => {
  const developer = await readFile(
    new URL("../templates/agents/developer.md", import.meta.url),
    "utf8",
  )
  const frontmatter = developer.match(/^---\n([\s\S]*?)\n---/m)?.[1]
  assert.ok(frontmatter, "developer has frontmatter")
  const editRules = [
    ...frontmatter.matchAll(
      /^  - action: edit\n    resource: ([^\n]+)\n    effect: (allow|deny)$/gm,
    ),
  ].map(([, resource, effect]) => ({ resource, effect }))
  assert.deepEqual(editRules, [{ resource: '"*"', effect: "deny" }])

  const normalizedPrompt = prompt.replace(/\s+/g, " ")
  assert.match(normalizedPrompt, /Developer starts with `edit: "\*"` denied/i)
  assert.match(
    normalizedPrompt,
    /Add allows only for verified application-source directories, test directories, and individually identified manifests\/config files/i,
  )
  assert.match(
    normalizedPrompt,
    /Do not add a broad `edit: "\*"` allow, or allow `\.opencode\/\*\*`, any `AGENTS\.md`, README, or documentation paths/i,
  )
  assert.match(
    normalizedPrompt,
    /If source\/test roots cannot be mapped in unattended mode, verify there is no developer edit allow/i,
  )
})

test("unknown non-documentation skill relevance exposes the optional catalog for selection", () => {
  assert.match(prompt, /mark the fit as unknown, not not applicable/i)
  assert.match(
    prompt,
    /In interactive mode, always offer the complete catalog as a multi-select choice, regardless of fit or recommendation/i,
  )
  assert.match(
    prompt,
    /In an empty project or with an unconfirmed stack, do not infer a mismatch solely from missing files/i,
  )
  assert.match(
    prompt,
    /Every catalog Skill is optional.*A missing Skill never makes setup incomplete/i,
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

test("language pass continues until authorized prose is complete", () => {
  const normalizedPrompt = prompt.replace(/\s+/g, " ")
  assert.match(
    normalizedPrompt,
    /If authorized prose remains untranslated, correct it with file-by-file edits and repeat this check before Step 7; continue until all safely translatable authorized prose passes/i,
  )
  assert.match(
    normalizedPrompt,
    /Report setup incomplete only for remaining text blocked by a genuine permission, tool, or safety limitation/i,
  )
  assert.match(
    normalizedPrompt,
    /Do not stop after finding in-scope translation work that can still be completed/i,
  )
  assert.match(
    normalizedPrompt,
    /Build a complete file-by-file inventory.*every prose-bearing supporting file and example for each new\/replaced catalog Skill/i,
  )
  assert.match(
    normalizedPrompt,
    /Newly installed\/replaced catalog files are not exempt because their English source is canonical/i,
  )
  assert.match(
    normalizedPrompt,
    /The setup prompt and original files under the setup repository's `templates\/` remain in English and unchanged.*Their installed copies in the target project's `\.opencode\/` are generated project files: translate all authorized human-readable prose/i,
  )
  assert.match(
    normalizedPrompt,
    /Process the inventory in bounded batches: translate each generated agent file top to bottom, then each new\/replaced Skill directory one prose-bearing file at a time/i,
  )
  assert.match(
    normalizedPrompt,
    /process each authorized new\/replaced catalog Skill directory separately: copy one Skill directory, apply its marked adaptation, then translate and verify every prose-bearing target file in that Skill before copying or reading the next Skill/i,
  )
  assert.match(
    normalizedPrompt,
    /Do not use a multi-ID copy loop, concatenate multiple Skills into one `cat`\/read dump, or postpone all translations to Step 6a/i,
  )
  assert.match(
    normalizedPrompt,
    /Do not use a multi-ID copy loop, concatenate multiple Skills into one `cat`\/read dump, or postpone all translations to Step 6a/i,
  )
  assert.match(
    normalizedPrompt,
    /Preserve every original heading, paragraph, bullet, table row, example, checklist item, and report field in the same order; translation must not summarize, shorten, merge, or omit role guidance/i,
  )
  assert.match(
    normalizedPrompt,
    /Do not begin Step 7, review, or final reporting while an authorized file remains incomplete/i,
  )
  assert.match(
    normalizedPrompt,
    /The setup coordinator \(`tech-lead`\) owns this setup-language work.*The user's language selection authorizes translation of generated template-derived files and new\/replaced catalog Skill copies/i,
  )
  assert.match(
    normalizedPrompt,
    /If a review reports an authorized translation gap, `tech-lead` returns to this pass and completes the translation; the reviewer remains read-only/i,
  )
  assert.match(
    normalizedPrompt,
    /a translated heading, description, or adaptation block does not prove that the rest of the file is translated/i,
  )
  assert.match(
    normalizedPrompt,
    /Every authorized heading, paragraph, bullet, caption, and other human-readable prose must be in the selected language/i,
  )
  assert.match(
    normalizedPrompt,
    /Append it after every existing template section.*do not insert it earlier or move existing sections below it/i,
  )
  assert.match(
    normalizedPrompt,
    /each core agent's final section and final heading are `## Project rules`/,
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
    /When the documentation set is empty, copy only the directory skeleton of the selected top-level template discovered under `<setup root>\/templates\/documentation\/`/i,
  )
  assert.match(
    normalizedPrompt,
    /Keep the template-provided `\.gitkeep` in every documentation-tree directory.*ensure every other required directory left empty after installation contains `\.gitkeep`/,
  )
  assert.match(
    normalizedPrompt,
    /Use native filesystem tools to create directories and `.gitkeep`; do not use shell `mkdir` or `touch` for setup artifacts/i,
  )
  assert.match(
    normalizedPrompt,
    /Use native file tools \(`glob`, `read`, and `write`\/`patch`\) to enumerate the complete source directory and reproduce each file at the same relative path/i,
  )
  assert.match(
    normalizedPrompt,
    /Do not use shell commands such as `mkdir`, `cp`, `rsync`, or `tar` to install Skill files or create `.gitkeep` markers/i,
  )
  assert.match(
    normalizedPrompt,
    /planned application or docs-site scaffold does not defer these documentation folders/i,
  )
  assert.match(
    normalizedPrompt,
    /Every catalog Skill is optional.*A missing Skill never makes setup incomplete or prevents role-agent creation/i,
  )
  assert.match(normalizedPrompt, /`.opencode\/AGENTS\.md` is an operational project contract, not a setup report/i)
  assert.match(normalizedPrompt, /never write statements such as "developer and tester were not installed"/i)
  assert.match(normalizedPrompt, /omit instructions for roles that do not exist in the selected mode/i)
  assert.match(normalizedPrompt, /Report setup choices, skipped files, and verification status in the final setup report instead of in `.opencode\/AGENTS\.md`/i)
  assert.match(
    normalizedPrompt,
    /`.opencode\/AGENTS\.md` records the chosen canonical local documentation root.*every required directory (?:left )?empty has `.gitkeep`/i,
  )
  assert.match(
    normalizedPrompt,
    /Separately verify that `.opencode\/AGENTS\.md`, the chosen documentation root, and the standard documentation directories were created/i,
  )
  assert.match(normalizedPrompt, /standard documentation directory: `\.opencode\/docs\/`.*`contracts` for API\/event contracts/i)
  assert.match(normalizedPrompt, /`diagrams\/er`/)
  assert.match(normalizedPrompt, /When a new structure is selected in either usage mode, copy only its directory skeleton and `\.gitkeep` markers/i)
})

test("setup verification is separate from project task gates and avoids global config", () => {
  const normalizedPrompt = prompt.replace(/\s+/g, " ")
  assert.match(
    normalizedPrompt,
    /Setup itself is governed by this prompt and this checklist; it is not an application development task/i,
  )
  assert.match(
    normalizedPrompt,
    /Do not apply the generated development pipeline or require application requirements.*to accept the setup/i,
  )
  assert.match(
    normalizedPrompt,
    /Do not run `opencode debug config` or another command that displays merged\/global configuration/i,
  )
  assert.match(
    normalizedPrompt,
    /report it as unverified; do not widen access or inspect global configuration/i,
  )
  assert.match(
    normalizedPrompt,
    /Development-mode approval gate.*explicit approval before assigning the developer/i,
  )
  assert.match(
    normalizedPrompt,
    /Core agents may retain only the generic placeholders intentionally present in their source templates.*`<documentation root>`, `<component>`/,
  )
  assert.match(
    normalizedPrompt,
    /Do not remove them or insert project-specific values into core bodies/i,
  )
  assert.match(
    normalizedPrompt,
    /13b\. Verify the development-mode approval gate.*reviewer approval.*explicit user approval/i,
  )
  assert.match(
    normalizedPrompt,
    /20a\. Verify that a development task cannot start implementation until tech-lead has recorded the user's explicit approval/i,
  )
})

test("Step 8 placeholder allowlist covers universal core-agent templates", async () => {
  const roles = [
    "tech-lead",
    "analyst",
    "architect",
    "developer",
    "reviewer",
    "tester",
  ]
  const present = new Set()
  for (const role of roles) {
    const agent = await readFile(
      new URL(`../templates/agents/${role}.md`, import.meta.url),
      "utf8",
    )
    for (const [, placeholder] of agent.matchAll(/<([^>]+)>/g)) {
      present.add(`<${placeholder}>`)
    }
  }
  const allowed = new Set([
    "<documentation root>",
    "<component>",
    "<topic>",
    "<short-kebab-topic>",
    "<short-kebab-description>",
    "<system-name>",
    "<container-name>",
    "<id>",
    "<file>",
    "<n>",
  ])
  for (const placeholder of present) {
    assert.ok(allowed.has(placeholder), `unlisted source placeholder ${placeholder}`)
  }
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
  assert.match(normalizedPrompt, /For Documentation mode, recommend all Skills except those primarily for writing, reviewing, or testing code\/code frameworks and external-system integrations/i)
  assert.match(architect, /update the ER diagram first as the approved target schema.*reviewer approval before migration implementation/i)
  assert.match(architect, /default is `<documentation root>\/diagrams\/er\/`/i)
  assert.match(developer, /The reviewer-approved ER target diagram remains the source of truth whether or not the Skill is installed.*derive the migration from it/i)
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

test("default prefixed documentation filenames use one normalized separator", async () => {
  const sourcePaths = [
    "../opencode-setup-prompt.md",
    "../templates/agents/analyst.md",
    "../templates/agents/architect.md",
    "../templates/skills/technical-writing/SKILL.md",
    "../templates/skills/technical-writing/docs-as-code.md",
    "../templates/skills/technical-writing/information-architecture.md",
    "../templates/skills/technical-writing/templates.md",
    "../templates/skills/technical-writing/api-and-diagrams.md",
    "../templates/skills/plantuml-sequence/SKILL.md",
    "../templates/skills/plantuml-sequence/source-format.md",
    "../templates/skills/plantuml-c4/SKILL.md",
    "../templates/skills/er-diagram-design/SKILL.md",
  ]
  const sources = await Promise.all(
    sourcePaths.map((path) =>
      readFile(new URL(path, import.meta.url), "utf8"),
    ),
  )
  const allGuidance = sources.join("\n")
  const [
    setupPrompt,
    analyst,
    architect,
    technicalWriting,
    docsAsCode,
    informationArchitecture,
    templates,
    apiAndDiagrams,
    sequenceSkill,
    sequenceFormat,
    c4Skill,
    erSkill,
  ] = sources

  assert.match(setupPrompt, /requirements use `req-<short-kebab-description>\.md` and ADRs use `adr-<short-kebab-description>\.md`/)
  assert.match(setupPrompt, /exactly one hyphen between its fixed prefix and normalized slug/i)
  assert.match(analyst, /use `req-<short-kebab-description>\.md`.*no leading\/repeated hyphens or duplicate `req-` prefix/i)
  assert.match(architect, /use `adr-<short-kebab-description>\.md`.*no leading\/repeated hyphens or duplicate `adr-` prefix/i)
  assert.match(technicalWriting, /fixed prefix to one normalized lowercase kebab-case slug with exactly one hyphen/i)
  assert.match(docsAsCode, /one fixed prefix plus one normalized slug, with exactly one hyphen between them/i)
  assert.match(docsAsCode, /remove the same prefix if it is already at the start of the title or slug/i)
  assert.match(informationArchitecture, /`req-<short-kebab-description>\.md`.*`adr-<short-kebab-description>\.md`.*`seq-<short-kebab-description>\.puml`/)
  assert.match(templates, /Recommended filename: `req-<short-kebab-description>\.md`/)
  assert.match(templates, /Recommended filename: `adr-<short-kebab-description>\.md`/)
  assert.match(apiAndDiagrams, /exactly one separator hyphen between the fixed prefix and a normalized slug/i)
  assert.match(sequenceSkill, /exactly one hyphen after `seq`/)
  assert.match(sequenceFormat, /exactly one hyphen after `seq`/)
  assert.match(c4Skill, /suffix after the fixed `c4-l<n>-` prefix is one normalized slug/i)
  assert.match(erSkill, /exactly one hyphen after `er`/)
  assert.doesNotMatch(
    allGuidance,
    /(?:req|adr|seq)--<short-kebab-description>/,
  )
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
  const [specSkill, specWorkflow, specOutline, specChecklist] = await Promise.all([
    readFile(
      new URL("../templates/skills/specification-writing/SKILL.md", import.meta.url),
      "utf8",
    ),
    readFile(
      new URL("../templates/skills/specification-writing/workflow.md", import.meta.url),
      "utf8",
    ),
    readFile(
      new URL(
        "../templates/skills/specification-writing/specification-outline.md",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../templates/skills/specification-writing/quality-checklist.md",
        import.meta.url,
      ),
      "utf8",
    ),
  ])
  async function listFiles(directory) {
    const entries = await readdir(directory, { withFileTypes: true })
    const nested = await Promise.all(
      entries.map((entry) => {
        const path = new URL(`${entry.name}${entry.isDirectory() ? "/" : ""}`, directory)
        return entry.isDirectory() ? listFiles(path) : [path.pathname]
      }),
    )
    return nested.flat()
  }
  const documentationTemplateFiles = await listFiles(
    new URL("../templates/documentation/", import.meta.url),
  )
  const documentationTemplateIDs = (
    await readdir(new URL("../templates/documentation/", import.meta.url), {
      withFileTypes: true,
    })
  )
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
  assert.ok(documentationTemplateIDs.includes("shared-by-type"))
  assert.ok(documentationTemplateIDs.includes("component-scoped"))
  assert.ok(!documentationTemplateIDs.includes("shared-tree"))
  assert.ok(!documentationTemplateIDs.includes("partitioned"))
  assert.ok(existingStructureIndex >= 0)
  assert.ok(organizationIndex > existingStructureIndex)
  assert.ok(rootIndex > organizationIndex)
  assert.match(prompt, /Use the current structure.*Configure a new structure/s)
  assert.match(prompt, /not merely because files were exported into the repository/i)
  assert.match(prompt, /treat exported\/legacy docs as read-only sources/i)
  assert.match(prompt, /templates\/documentation\/shared-by-type\//)
  assert.match(prompt, /templates\/documentation\/component-scoped\//)
  assert.match(prompt, /For any future template, inspect its actual directory structure and create only that structure and verified scope folders/i)
  assert.match(prompt, /8b\. Verify the organization question lists every usable top-level directory.*exactly once, plus the native custom-answer entry/i)
  assert.match(prompt, /If a matching writing or diagram Skill was selected and installed, its guidance takes priority/i)
  assert.match(prompt, /documentation layout templates contain only directories and `\.gitkeep` markers/i)
  assert.match(prompt, /Explicit path map for domain\/component documentation/i)
  assert.match(prompt, /identify verified business-domain IDs, independently maintained component IDs, their owners, and component-to-domain relationships/i)
  assert.match(prompt, /The system HLD is `<documentation root>\/architecture\/overview\.md`/)
  assert.match(prompt, /Map existing general\/system-wide documents to these shared paths; do not copy them into each component folder/i)
  assert.match(prompt, /`<documentation root>\/domains\/<domain-id>\/`/)
  assert.match(
    prompt,
    /domains\/<domain-id>\/` only when Step 0 confirms business-area material genuinely spans multiple components; create no domain folders without that evidence/i,
  )
  assert.match(prompt, /`<documentation root>\/components\/<component-id>\/spec-<short-kebab-description>\.md`/)
  assert.match(prompt, /In a component-scoped model, `<documentation root>\/specifications\/` is the catalog\/index.*individual component specifications belong under their component folders/i)
  assert.match(prompt, /If the current source documents are general for the whole system, map them to shared paths/i)
  assert.match(prompt, /8a\. If the organization is `components` or a custom domain\/component hierarchy/i)
  assert.match(prompt, /Do not copy Markdown pages from documentation templates/i)
  assert.match(
    prompt,
    /For every new page in an existing documentation tree, the authoring assignment includes adding its link to the existing canonical index in the same handoff/i,
  )
  assert.match(
    prompt,
    /The setup coordinator must not call `edit`, `write`, or `patch` on project-documentation paths directly/i,
  )
  assert.match(
    prompt,
    /If an owner's native edit is denied, keep the index update open and route it back to that owner/i,
  )
  assert.match(prompt, /when the user chooses the existing documentation structure, do not copy either layout template/i)
  assert.ok(documentationTemplateFiles.length > 0)
  assert.ok(documentationTemplateFiles.every((path) => path.endsWith("/.gitkeep")))
  assert.match(specSkill, /exactly one canonical living specification for each verified/i)
  assert.match(specSkill, /Name each new specification with the `spec-` prefix/i)
  assert.match(specSkill, /Do not copy an old specification outline from them/i)
  assert.match(specWorkflow, /analyst-owned sections/i)
  assert.match(specWorkflow, /architect-owned sections/i)
  assert.match(specOutline, /## Requirements and acceptance criteria/i)
  assert.match(specOutline, /## Development brief/i)
  assert.match(specChecklist, /one canonical living specification/i)
  assert.match(prompt, /enumerate only immediate reusable template directories under `<setup root>\/templates\/documentation\/`/i)
  assert.match(prompt, /Offer every discovered template as a single-select choice/i)
  assert.match(prompt, /rely on the question tool's built-in custom-answer entry for a user-defined organization/i)
  assert.match(prompt, /clear, reader-friendly label derived from its actual layout rather than the raw directory ID/i)
  assert.match(prompt, /Shared documentation organized by type.*template ID: `shared-by-type`, source `templates\/documentation\/shared-by-type\//i)
  assert.match(prompt, /Component-scoped documentation with shared catalogs.*template ID: `component-scoped`, source `templates\/documentation\/component-scoped\//i)
  assert.match(prompt, /`components\/<component-id>\/` for each verified independently maintained component/i)
  assert.match(prompt, /Do not treat domains as a third built-in template unless a matching top-level template directory is discovered/i)
  assert.doesNotMatch(prompt, /^- \*\*By business domains\*\*/m)
  assert.doesNotMatch(prompt, /By systems\/services|By modules\/components/i)
  assert.match(prompt, /native question dialog supplies its own custom-answer entry/i)
  assert.match(prompt, /Ask dependent Documentation-mode questions in order: if existing documentation was found, first ask whether to keep its current structure or configure a new one; if new structure is selected.*ask the organization question; then ask for the documentation root/i)
  assert.match(prompt, /In Development mode.*when the user chooses to keep it, map its existing structure and skip the organization question.*when the user chooses new documents or reorganization, ask the organization question/i)
  assert.match(prompt, /do not bundle the root-path question into this choice/i)
  assert.match(prompt, /record the exact discovered template ID and resulting organization model in `\.opencode\/AGENTS\.md`/i)
  assert.doesNotMatch(prompt, /using `flat`, `domains`, `components`/)
  assert.match(prompt, /use `shared-by-type` only if it exists/i)
  assert.match(prompt, /When the component-scoped organization is selected, record its exact model, stable component IDs, canonical owners, and paths/i)
  assert.match(analyst, /documentation organization\/scope map.*map verified existing canonical paths first/i)
  assert.match(architect, /documentation organization\/scope map.*map verified existing canonical paths first/i)
  assert.match(developer, /follow the organization\/scope map in `\.opencode\/AGENTS\.md` when one is recorded; otherwise map verified existing canonical paths first/i)
  assert.match(reviewer, /Documentation scope\/ownership.*maintained existing path\/navigation/i)
  assert.match(techLead, /documentation organization\/scope map \(when present\)/i)
  assert.match(techLead, /follow verified maintained project paths and use the standard shared-by-type layout only when no maintained structure exists/i)
  assert.match(tester, /follow its organization\/scope map when recorded; otherwise map verified existing canonical paths first/i)
})

test("living component specifications use the selected Skill when available", async () => {
  const [techLead, analyst, architect, developer, reviewer, tester, specSkill, specWorkflow, specOutline, specChecklist] =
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
          "../templates/skills/specification-writing/SKILL.md",
          import.meta.url,
        ),
        "utf8",
      ),
      readFile(
        new URL(
          "../templates/skills/specification-writing/workflow.md",
          import.meta.url,
        ),
        "utf8",
      ),
      readFile(
        new URL(
          "../templates/skills/specification-writing/specification-outline.md",
          import.meta.url,
        ),
        "utf8",
      ),
      readFile(
        new URL(
          "../templates/skills/specification-writing/quality-checklist.md",
          import.meta.url,
        ),
        "utf8",
      ),
    ]))

  assert.match(prompt, /one living spec named `spec-<short-kebab-description>\.md`/)
  assert.match(prompt, /Do not create per-change spec, plan, or task files/i)
  assert.match(prompt, /Keep the template-provided `\.gitkeep` in every documentation-tree directory/i)
  assert.match(techLead, /each verified, independently maintained component has one canonical living specification.*normative, prompt-like development brief/i)
  assert.match(techLead, /They update it before implementation; the reviewer approves the updated baseline; tech-lead then obtains explicit user approval; only then does the developer update code and tests/i)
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
  for (const agent of [techLead, analyst, architect, reviewer]) {
    assert.match(
      agent,
      /action: skill\s+resource: "specification-writing"\s+effect: allow/,
    )
  }
  assert.match(prompt, /use `specification-writing` when selected and installed.*otherwise the analyst\/architect authors one `spec-<short-kebab-description>\.md`/i)
  assert.match(prompt, /Every catalog Skill is optional; there is no required or auto-installed category/i)
  assert.match(techLead, /load and follow `specification-writing` if it is installed/i)
  assert.match(analyst, /When `specification-writing` is installed, load it before authoring or updating a living component specification/i)
  assert.match(architect, /When `specification-writing` is installed, load it before authoring or updating a living component specification/i)
  assert.match(reviewer, /If `specification-writing` is installed and a component specification is in scope, use its quality checklist/i)
  assert.match(specSkill, /exactly one canonical living specification for each verified/i)
  assert.match(specSkill, /Name each new specification with the `spec-` prefix/i)
  assert.match(specSkill, /shared-by-type layouts use.*component-scoped layouts use/i)
  assert.match(specSkill, /Do not copy an old specification outline from them/i)
  assert.match(specWorkflow, /analyst-owned sections/i)
  assert.match(specWorkflow, /architect-owned sections/i)
  assert.match(specWorkflow, /Shared-by-type layout:.*Component-scoped layout:/s)
  assert.match(specOutline, /## Requirements and acceptance criteria/i)
  assert.match(specOutline, /## Development brief/i)
  assert.match(specOutline, /update this same specification before implementation/i)
  assert.match(specChecklist, /one canonical living specification/i)
  await assert.rejects(
    readFile(
      new URL(
        "../templates/documentation/shared-by-type/specifications/specification-template.md",
        import.meta.url,
      ),
      "utf8",
    ),
    /ENOENT/,
  )
  await assert.rejects(
    readFile(
      new URL(
        "../templates/documentation/component-scoped/components/_scope-template/specification.md",
        import.meta.url,
      ),
      "utf8",
    ),
    /ENOENT/,
  )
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

test("documentation setup branches correctly for empty, existing, flat, and component-scoped projects", () => {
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
    /use `specification-writing` when selected and installed; otherwise the analyst\/architect authors one `spec-<short-kebab-description>\.md`/i,
  )
  assert.match(
    normalizedPrompt,
    /include enough component scope in the filename to avoid collisions/i,
  )
  assert.match(
    normalizedPrompt,
    /materialize component folders only for verified components and domain folders only for verified cross-component material/i,
  )
  assert.match(
    normalizedPrompt,
    /Use `specification-writing` to review or author component specifications.*only when those Skills were selected and installed/i,
  )
  assert.match(
    normalizedPrompt,
    /When the user chooses the existing documentation structure, do not copy either layout template.*Use `specification-writing` to review or author component specifications/i,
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
  assert.match(normalizedPrompt, /A selected\/installed Skill for the task's scope is authoritative.*before generic agent guidance/i)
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
    /carry forward the previously installed catalog Skill set by default/i,
  )
  assert.match(
    normalizedPrompt,
    /mark previously installed catalog Skills as recommended multi-select choices and carry them forward if the user gives no new selection/i,
  )
  assert.match(
    normalizedPrompt,
    /An explicit "none" means add no new Skills; it does not uninstall existing ones/i,
  )
  assert.match(
    normalizedPrompt,
    /refresh previously installed and carried-forward catalog Skills from the current source when their catalog-derived core and supporting files are demonstrably unedited/i,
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
  const readme = await readFile(
    new URL("../README.md", import.meta.url),
    "utf8",
  )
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
    /In interactive setup, if Migrator is absent.*always ask through the native question dialog whether the user wants to install it, in either usage mode and regardless of the Step 0 findings/i,
  )
  assert.match(
    promptText,
    /This includes empty projects with no immediate migration need.*available for a later, explicitly authorized legacy-document migration or source update/i,
  )
  assert.match(
    promptText,
    /If Migrator is already installed, preserve its opt-in state and do not ask whether to install it again/i,
  )
  assert.match(
    promptText,
    /after the documentation structure\/treatment and root choices, ask whether to install Migrator if it is absent.*required in interactive setup even when Step 0 found no legacy documents or migration need/i,
  )
  assert.match(
    promptText,
    /In unattended setup, install Migrator only when the current request explicitly asks to install it or to migrate\/synchronize legacy documentation/i,
  )
  assert.doesNotMatch(
    promptText,
    /If no migration\/synchronization need is identified, do not show this question/i,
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
  assert.match(readme, /## Optional components/)
  assert.match(readme, /Migrator is an opt-in standalone agent/)
  assert.match(readme, /select \*\*Migrator\*\* in the agent selector/)
  assert.match(readme, /Migrate \.\/legacy-docs with source links\./)
  assert.match(
    readme,
    /Migrate \.\/legacy-docs as a full transfer to docs-as-code; do not retain links to legacy source documents\./,
  )
  assert.match(readme, /internal links point to the new canonical documents.*external citations remain/i)
  assert.doesNotMatch(readme, /opencode run --agent migrator/)
  assert.match(readme, /review and approve the\s+inventory before transfer/i)
  assert.match(readme, /Both modes leave\s+legacy sources unchanged/i)
  assert.match(readme, /It processes one document per run/i)
  assert.doesNotMatch(promptText, /opencode run --agent migrator/i)
  assert.match(promptText, /select Migrator in the agent selector/i)
  assert.match(
    techLead,
    /Migrator is a standalone primary agent and must never be invoked or delegated to by you/i,
  )
  assert.match(techLead, /The user selects Migrator directly/i)
  assert.ok(
    preCommit.includes("exclude: ^templates/agents/(tech-lead|migrator)\\.md$"),
  )
})
