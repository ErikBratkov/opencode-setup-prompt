---
name: review-fixes
description: Verification and resolution of code review findings that another session saved with the commit-review skill. Use only when the user explicitly asks for it, in the session where the code was written.
---

# Resolving reviewer findings

A reviewer in another session, possibly with a different model, left findings for the commit. The reviewer did not see the original task, our discussions, or the user's decisions. Check each finding and resolve it if it is confirmed and does not contradict the original task or the decisions the user has made.

## Input

Take the commit from the request, otherwise HEAD. Instead of a commit, the request may give a path to a review file; then use that file.

Where to look for files (the rule is the same as in commit-review: change both skills together):

```bash
SHA=$(git rev-parse --verify "<commit>^{commit}")
REPO=$(basename "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")")
DIR="${XDG_STATE_HOME:-$HOME/.local/state}/cross-review/$REPO"
if [ -d "$DIR" ]; then find "$DIR" -maxdepth 1 -name "$SHA-*.md" | sort -r; else echo "no review directory"; fi
```

No output or `no review directory` means there are no review files. An error message (for example, `Permission denied`) or a denied command means the search failed. `*.done.md` files are already processed; the others are not.

The most recent unprocessed files for other commits (with `$DIR` defined in the same command):

```bash
ls -1t "$DIR" | grep -v '\.done\.md$' | head -n 5
```

The directory is outside the repository. If project rules or harness permissions require approval for files outside the repository, request it through the native permission flow before searching.

## Transition table

| Situation                                                                                                                      | Action                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| a path to a review file is given                                                                                               | use it, skip the other search checks                                                                                                                                                                                           |
| commit not found (`git rev-parse --verify` fails)                                                                              | report it, suggest giving a review file path instead, stop                                                                                                                                                                     |
| access to `$DIR` denied or the search failed                                                                                   | report the reason and the searched path, do not claim that there are no review files; offer to process review text pasted into the chat, wait for the answer                                                                   |
| review text is pasted into the chat                                                                                            | process it as one selected file; at the end rename nothing and tell the user which file to mark as processed                                                                                                                   |
| one unprocessed file for the commit                                                                                            | process it                                                                                                                                                                                                                     |
| several unprocessed files for the commit                                                                                       | show the list (time, reviewer from the header, number of findings), ask which to process (one, several, or all), wait for the answer                                                                                           |
| one file selected                                                                                                              | keep the finding numbers from the file                                                                                                                                                                                         |
| several files selected                                                                                                         | assign letters A, B, C... to the files by review time, starting with the earliest; number the findings A1, B1, and so on. Resolve findings that are the same in substance once; the repeat gets the decision "duplicate of A3" |
| only processed files for the commit                                                                                            | report the review time and that the files are already marked as processed, ask whether to process them again                                                                                                                   |
| no files for the commit, but `$DIR` has unprocessed files for other commits (for example, after amend or rebase)               | show up to 5 of the most recent ones (the second command in "Input") with the subjects from their headers, ask which of them, if any, to process, wait for the answer                                                          |
| no files at all                                                                                                                | report where you looked; suggest running commit-review in another session, or pasting the review text if commit-review is not installed there; stop                                                                            |
| the review is not for HEAD                                                                                                     | warn that the code may have changed since the review; check the findings against the current code                                                                                                                              |
| a finding is about code that no longer exists                                                                                  | check whether it is already fixed; decision "already fixed" or "not applicable"                                                                                                                                                |
| a finding is in the "Unlikely scenarios" section (or the same section in another language), and the user did not ask to fix it | do not check or fix it; decision "deferred"                                                                                                                                                                                    |
| the user asked to fix findings from "Unlikely scenarios"                                                                       | process those findings like the others                                                                                                                                                                                         |
| resolution finished, every finding has a final decision (any decision except "question for the user")                          | rename each processed file, except those already `*.done.md`: `mv "$FILE" "${FILE%.md}.done.md"`                                                                                                                               |
| resolution finished, some findings are "question for the user"                                                                 | do not rename the files with open questions; rename them after the answers are applied, or when the user explicitly asks to close them                                                                                         |
| unselected unprocessed files remain for the commit                                                                             | leave them; list their paths in the summary so the user can delete or process them later                                                                                                                                       |

## Workflow

1. Read the selected files in full. The user may have struck out some findings before the call: do not restore or look for the missing numbers.
2. Check each finding before editing, except deferred ones (see the transition table):
   - whether the code confirms it. Check it yourself; do not take the reviewer's word for it
   - whether it contradicts the original task and the user's decisions from this session, the instructions, and the project notes
   - what the fix would break, and whether it brings back something that was removed on purpose

   If the project instructions define their own procedure for review findings, follow it.

3. Fix only confirmed findings. Do not fix rejected ones, even if the fix is small. If the decision belongs to the user, do not guess; turn it into a question. If the project's agent roles do not allow you to edit code (for example, an OpenCode `tech-lead` delegates implementation to `developer` and re-checks to `reviewer` or `tester`), make the decisions yourself and route the fixes and re-checks to those agents.
4. Do not commit. Run tests and linters according to the project rules.

## Summary

One table for all findings from the selected files; numbers follow the transition table (3 for one file, A3 for several):

| No. | Decision | Why | What changed | Changes behavior |
| --- | -------- | --- | ------------ | ---------------- |

Decision: accepted, partially accepted, rejected, already fixed, not applicable, duplicate, deferred, question for the user.

After the table:

- questions for the user, if there are any
- paths to the processed files (renamed to `*.done.md`) and to the files left unprocessed because of open questions
- paths to the remaining unprocessed files for this commit, if there are any
