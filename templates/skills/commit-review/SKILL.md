---
name: commit-review
description: Code review of a single commit that saves the findings to a file for another session (cross-review by different models). Use only when the user explicitly asks for it, and in a separate session, not the one where the code was written. Paired skill - review-fixes.
---

# Commit review for another session

You are the reviewer. Another session wrote the code, possibly with a different model. Find the problems in the commit and save the findings to a file that the other session reads with the review-fixes skill. Do not edit the code.

## Input

Take the commit from the request: a full or short SHA, a branch name, `HEAD~1`, and so on. If none is given, use `HEAD`.

## Repeated run

Before the review, check whether review files for this commit already exist. Define `$SHA` and `$DIR` as in "Findings file" in the same shell command:

```bash
if [ -d "$DIR" ]; then find "$DIR" -maxdepth 1 -name "$SHA-*.md" | sort -r; else echo "no review directory"; fi
```

No output or `no review directory` means there are no review files. An error message (for example, `Permission denied`) or a denied command means the search failed.

If there are any, show the list (time from the file name, reviewer from the header, whether it is processed, i.e. `*.done.md`) and ask whether to do another review. Continue only after explicit consent. Another review on a different model is a normal scenario; a repeated review by mistake wastes minutes and tokens.

## Rules

- Project instructions (AGENTS.md, CLAUDE.md, and similar) take priority over this file: review format, file and directory access restrictions, database read bans, and so on.
- Follow the project's agent roles. If reviews go through a dedicated reviewer agent (for example, `reviewer` under `tech-lead` in OpenCode setups), delegate the analysis to it and pass: the full SHA; that this is a post-hoc review of a commit made in another session; that code is read only with `git show <sha>` and `git show <sha>:<path>`, without reading the working tree, running tests, or changing the repository; that the baseline is the canonical project documentation as of the commit; that checks which need the original session's context (the approved task baseline, user approval before implementation) are phrased as questions, not as blocking findings. Verify the returned findings against the commit. The session agent writes the file, not the reviewer agent.
- The findings directory is outside the repository. If project rules or harness permissions require approval for files outside the repository, request it through the native permission flow before checking or writing review files. Do not work around a denial.
- The working tree is shared with the development session, which may be changing files right now. Therefore:
  - change nothing in the repository: no file edits, `git checkout`, `switch`, `stash`, `reset`, `add`, `commit`, or `worktree`
  - run git commands with `GIT_OPTIONAL_LOCKS=0`, so that commands such as `git status` do not refresh the index and block a commit in the development session
  - read code as of the commit: `git show <sha>:<path>`. Read from the working tree only if the file there does not differ: `git diff --quiet <sha> -- <path>`
  - run linters on the commit contents, not on the working tree, for example `git show <sha>:<path> | ruff check --stdin-filename <path> -`
  - do not run tests: they would run against the working tree, not the commit. If a finding cannot be confirmed without running them, phrase it as a question
- Verify facts about the code against the commit. Mark guesses as questions, not as statements.

## What to review

- Review not only the code itself: also find spelling and semantic errors in comments.
- Check that every file the changes include or reference, including static files, is present in the commit: `git cat-file -e <sha>:<path>`. Check the commit tree, not the working tree: a file that was not added to the commit still exists in the working tree.
- Unless the user or the project instructions say otherwise, put extremely exotic or very unlikely scenarios in a separate "Unlikely scenarios" section.

## Transition table

| Situation                                                          | Action                                                                                                                                                            |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| no commit given                                                    | use HEAD                                                                                                                                                          |
| commit not found (`git rev-parse --verify` fails)                  | report it, do not create the file, stop                                                                                                                           |
| commit found, no review files for it                               | continue                                                                                                                                                          |
| review files already exist for the commit (new or `*.done.md`)     | show the list (time, reviewer from the header, processed or not), ask whether to do another review, wait for the answer                                           |
| the user confirmed another review                                  | continue, write the new file next to the old ones, leave the old ones untouched                                                                                   |
| the user declined or the answer is unclear                         | stop, do not create the file                                                                                                                                      |
| access to `$DIR` denied or the search failed                       | skip the repeated-run check, do the review; at the end print it in full in the reply and report that existing reviews were not checked and the file was not saved |
| regular or root commit                                             | review `git show <sha>`                                                                                                                                           |
| merge commit                                                       | review against the first parent, `git diff <sha>^1 <sha>`; state in the header that the commit is a merge                                                         |
| uncommitted changes in the working tree                            | they are not part of the review; read code from the commit                                                                                                        |
| the write command failed because the file already exists           | run it again: the file name contains the current time                                                                                                             |
| the user denied the write command, or it failed for another reason | print the review in full in the reply and report the reason; the user transfers it manually                                                                       |

## Findings file

The file is stored outside the repository so that it does not end up in git or in the IDE index. It is the output of this skill, not a change to the project. The path rule is the same as in review-fixes: change both skills together.

Agent file-edit permissions may deny writing outside the project, so write the file with one shell command, after the user approves it. `noclobber` keeps a review started in parallel from being overwritten:

```bash
SHA=$(git rev-parse --verify "<commit>^{commit}")
REPO=$(basename "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")")
DIR="${XDG_STATE_HOME:-$HOME/.local/state}/cross-review/$REPO"
FILE="$DIR/$SHA-$(date +%Y%m%d-%H%M%S).md"
mkdir -p "$DIR" && (set -o noclobber; cat > "$FILE") <<'COMMIT_REVIEW_EOF'
<review text>
COMMIT_REVIEW_EOF
```

Review text:

```markdown
# Review of commit <short sha>

- Commit: <full sha>
- Subject: <first line of the commit message>
- Repository: <path to the working tree root>
- Review date: <YYYY-MM-DD HH:MM>
- Reviewer: <harness and model if known, otherwise "unknown">

## Findings

1. <file:line> - <what is wrong>. <Why it is a problem, scenario>. <How to fix, briefly>
2. ...

## Unlikely scenarios

3. <file:line> - <scenario>. <Why it is a problem>. <How to fix, briefly>

<other sections required by the project rules, for example a verdict>
```

Requirements for findings:

- numbering is continuous from 1 through the whole file, including "Unlikely scenarios"; within each section, in descending order of importance. Findings are referenced by number
- each finding is understandable without this session: the reader sees neither your reasoning nor the command output
- if there are no findings, say so and still create the file

## Completion

Print the full review text and the file path for the user. Tell them that the next step is to call review-fixes in the development session (Claude Code: `/review-fixes`, OpenCode: `@review-fixes`, Codex: `$review-fixes`). If review-fixes is not installed there, the user can give that session the file path or paste the review text.
