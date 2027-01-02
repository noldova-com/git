# Git

Git shows a repository's state in a Noldova desktop app and lets the app's AI agents work with it, and with the service that hosts it.
It is a set of modules for apps built on [Noldova Desktop](https://github.com/noldova-com/desktop):

- **Git**: the local repository, its changes, branches, commits and history, read and written through the person's own `git`.
- **GitHub**: sign-in, and a branch's pull request and checks on GitHub.

The GitHub module is separate, so an app that needs only the local repository adds only the Git module.
GitHub is the name of its owner's service; the module names it only to connect to it.
The modules are product-neutral: an app adds their packages and configures them through their published API, and they hold no app's names, text or behavior.

When an agent wants to make a change, such as a commit, a push or a comment, the app's policy decides when to ask you.

It targets Windows, macOS and Linux on x64 and ARM64.
To report a bug or ask for a change, open an issue in this repository, as the organization's [contributing guide](https://github.com/noldova-com/.github/blob/main/CONTRIBUTING.md) says.
Report a security problem privately, as its [security policy](https://github.com/noldova-com/.github/blob/main/SECURITY.md) says.

## Getting started

An app on Noldova Desktop installs each module's package it needs, pinned exactly, and lists it in `desktop.modules`:

```bash
npm install --save-exact @noldova/git @noldova/git.github
```

```json
{
  "desktop": {
    "modules": [
      { "id": "git", "package": "@noldova/git" },
      { "id": "git-github", "package": "@noldova/git.github" }
    ]
  }
}
```

The app chooses how the Git view looks in its own window code, with `GitViewOptions`, before the window part activates.
For example, a file's row has a button that opens its diff inside the list, and an app where the diff's own tab is enough turns it off:

```ts
import { GitViewOptions } from "@noldova/git.window";

GitViewOptions.showsInlineDiff.set(false);
```

[documents/ARCHITECTURE.md](documents/ARCHITECTURE.md) says how the modules are built and what each part does, and [documents/SECURITY-MODEL.md](documents/SECURITY-MODEL.md) what an agent's writes ask.

Each name opens the package's folder; each badge opens it on npm.

| Package | npm | What it is |
|---|---|---|
| [`git`](src/noldova.git) | [![npm](https://badgen.net/npm/v/@noldova/git)](https://www.npmjs.com/package/@noldova/git) | The local Git module: its `module.json` and its runtime part, which runs the person's `git` and the agent tools. |
| [`git.window`](src/noldova.git.window) | [![npm](https://badgen.net/npm/v/@noldova/git.window)](https://www.npmjs.com/package/@noldova/git.window) | The Git module's window part: the Git view of a folder's branch, changes and commit, in Angular. |
| [`git.protocol`](src/noldova.git.protocol) | [![npm](https://badgen.net/npm/v/@noldova/git.protocol)](https://www.npmjs.com/package/@noldova/git.protocol) | The messages between the Git module's runtime and window parts. |
| [`git.github`](src/noldova.git.github) | [![npm](https://badgen.net/npm/v/@noldova/git.github)](https://www.npmjs.com/package/@noldova/git.github) | The GitHub module: its `module.json` and its runtime part, which signs in to GitHub and reads its issues, pull requests and checks. |
| [`git.github.window`](src/noldova.git.github.window) | [![npm](https://badgen.net/npm/v/@noldova/git.github.window)](https://www.npmjs.com/package/@noldova/git.github.window) | The GitHub module's window part: the sign-in and a branch's pull request and checks, in Angular. |
| [`git.github.protocol`](src/noldova.git.github.protocol) | [![npm](https://badgen.net/npm/v/@noldova/git.github.protocol)](https://www.npmjs.com/package/@noldova/git.github.protocol) | What the GitHub module's parts share. |
| [`git.azure-devops`](src/noldova.git.azure-devops) | [![npm](https://badgen.net/npm/v/@noldova/git.azure-devops)](https://www.npmjs.com/package/@noldova/git.azure-devops) | The Azure DevOps module: its `module.json` and its runtime part, which signs in to Azure DevOps with a Microsoft account or a personal access token and reads its pull requests with their votes, policies and builds, and its work items. |
| [`git.azure-devops.window`](src/noldova.git.azure-devops.window) | [![npm](https://badgen.net/npm/v/@noldova/git.azure-devops.window)](https://www.npmjs.com/package/@noldova/git.azure-devops.window) | The Azure DevOps module's window part, in Angular: the sign-in on Git's Accounts and hosts page, a branch's pull request and checks, the pull request page and My work items. |
| [`git.azure-devops.protocol`](src/noldova.git.azure-devops.protocol) | [![npm](https://badgen.net/npm/v/@noldova/git.azure-devops.protocol)](https://www.npmjs.com/package/@noldova/git.azure-devops.protocol) | What the Azure DevOps module's parts share. |
| [`git.hosting.protocol`](src/noldova.git.hosting.protocol) | [![npm](https://badgen.net/npm/v/@noldova/git.hosting.protocol)](https://www.npmjs.com/package/@noldova/git.hosting.protocol) | What every host module shares: references to issues and pull requests, and the sign-in's models. |

## Building from source

```bash
npm run build
npm test
```

`npm run build` installs the repository's exact versions with `npm ci` when there is no `node_modules`, logging each request npm makes and its time, so a slow install shows which download stalled, then builds and packs the seven packages into `_packages`, one after another, installing each archive as it is packed, so the packages built after it and every test use the packed package, as an app does.
`npm test` runs the checks and every package's tests, and last installs the packed packages into a fixture app, so it runs after the build.
`npm test -- --repeat <count> <test files>` runs the checks once, then the chosen tests that many times, stopping at the first run that fails, as when proving a flaky test's fix; Noldova Desktop's `npm test` takes the same option.
[documents/TESTING.md](documents/TESTING.md) says what the checks cover and on which targets.

## Checks

Every pull request into `main` must pass "Check / Linked issue" and "Build and test / All targets", which [documents/TESTING.md](documents/TESTING.md#the-pull-request-checks) describes.

`.github/workflows/module-range.yml` calls Noldova Desktop's "Module range" workflow, pinned to a Noldova Desktop release's commit, whose comment names the release, once for each module, `src/noldova.git`, `src/noldova.git.github` and `src/noldova.git.azure-devops`, on every pull request, every night and by hand.
It builds and tests each module with `npm run build` and `npm test` against the newest published Noldova Desktop inside its `module.json`'s `noldovaDesktop` range, which Desktop Build's range check, at the Noldova Desktop version the root `package.json` pins, chooses, and a failing nightly run opens or updates an issue, so it holds only `contents: read` and `issues: write`.
The build's installs of the packed packages name the version `node_modules` holds of each `@noldova/` package the root `package.json` pins, since an install otherwise takes the lockfile's version back, so the version the run moved to stays.

The coverage gate leaves out two things, both in the two window parts and both as the organization's Angular standard says:

- the enum files, `src/app/enums/**` in each window part's `angular.json` `coverageExclude`, since the build inlines their members and they hold no executable code; only the Git window part has enum files today, so the GitHub window part's entry matches nothing;
- the compiler's development-mode class-metadata call after each class (`ɵsetClassMetadata`), which never runs in production; `scripts/angular/class-metadata-coverage.ts` marks exactly that call, and the run reports how many it skipped.

No package excludes any other file from coverage.

### Timing a test may hold

The testing standard lets code take the operation that sets a timing no product boundary controls, defaulting to the real one, and names each such operation here.

- `GitDiffDocumentComponent.diffRunner`, the background runner a diff document's line comparison runs on, a `SlicedRunner` on the window's own thread when none is provided. How long a comparison takes depends only on the two texts and the machine, and no request, event or setting of the document decides when it lands. So the change-count tests provide a runner that holds the comparison, to show the head before and after it lands without waiting on the clock. No production code provides it.

### Test files over 1 second

A test file finishes within 1 second.
`npm test` reports each file over it, each listed file over its time here and each root suite file named here that the run no longer has, and never fails for a time: no check of `npm test` takes the clock as a pass condition, so a busy machine never fails a test that passes.
`npm run test:timing`, run after `npm run build`, is the labelled timing check, apart from the gate: it runs the root suite and each window part's specs without coverage, takes each file's median time of 3 runs, and fails a file whose median is over twice 1 second that this list doesn't name, a listed file whose median is over twice its time here, or a name here the run no longer has.
The third run is left out for a file nobody needs a time of: a listed file whose first two runs are both within its limit, and any other file whose first two are both under two thirds of a second, from where it would be listed.
The factor is `NOLDOVA_TIMING_LIMIT_FACTOR` and defaults to 2. On GitHub’s hosted `ubuntu-24.04` runners two required jobs share the work. Separate test runs the root suite with `npm run test:timing-root` and Test times runs the window specs. Each checks the listed files for its own suites.
The runtime package's files run real git, which is how the module works, and the window parts' files draw in a real browser; they take longer for that reason, and a maintainer accepts each. A file under 1 second is listed when its median in its timing job comes within a third of it.
The time is the file's whole time as its timing job measures it, its median of 3 runs on the hosted runner, with room a maintainer gives a file whose runs vary.

| File | Time | Why |
|---|---|---|
| `src/noldova.git/tests/services/many-changes.test.ts` | 53.0 s | 5 tests read, page, stage, unstage and discard a real status of 25,000 changes. |
| `src/noldova.git.github.window/tests/app/components/github-host-row/github-host-row-look.spec.ts` | 6.1 s | 27 look tests draw the pull request row in light, dark and forced colours, with each check state's glyph from the kit, and measure it in rem. |
| `src/noldova.git/tests/services/pull.writer.test.ts` | 6.0 s | 20 tests pull from real remotes, past and into uncommitted changes, with hooks, submodules and filters. |
| `src/noldova.git/tests/services/undo.writer.test.ts` | 52.0 s | 39 tests undo real commits, stagings, switches, merges, stashes and branch changes, and refuse each undo the repository has moved past. |
| `src/noldova.git/tests/services/worktree.service.test.ts` | 6.2 s | 44 tests create, lock, remove and recover real worktrees with real git, some five at once. |
| `src/noldova.git/tests/services/push.writer.test.ts` | 33.9 s | 19 tests push to real remotes, publish new branches and read each refusal by git's words. |
| `src/noldova.git/tests/services/stash-entry.writer.test.ts` | 33.6 s | 31 tests apply, pop and drop real stashes after a checkpoint, and undo each. |
| `src/noldova.git/tests/tools/git-tools.test.ts` | 32.8 s | 10 tests run each agent tool through Noldova Desktop's tool registry and real git, the writes against a real remote. |
| `src/noldova.git/tests/runtime-part.test.ts` | 31.3 s | 142 tests activate the runtime part and run each of its methods through real git, and its watch through real file-system events. |
| `src/noldova.git/tests/services/change-monitor.test.ts` | 36.0 s | 106 tests watch real repositories through file-system events and read each change with real git. |
| `src/noldova.git.azure-devops.window/tests/app/components/azure-devops-host-row/azure-devops-host-row-look.spec.ts` | 6.0 s | 25 look tests draw the Azure DevOps pull request row in light, dark and forced colours and measure it in rem. |
| `src/noldova.git.azure-devops.window/tests/app/components/azure-devops-sign-in/azure-devops-sign-in-look.spec.ts` | 5.6 s | 52 look tests draw each Azure DevOps sign-in state in Settings in light, dark and forced colours and measure its edges in rem. |
| `src/noldova.git.azure-devops.window/tests/app/components/azure-devops-work-item/azure-devops-work-item-look.spec.ts` | 4.4 s | 36 look tests draw an Azure DevOps work item in light, dark and forced colours and measure it. |
| `src/noldova.git/tests/services/write.runner.test.ts` | 4.2 s | 22 tests run each write's real git after reading the status again, and when the person denies or the repository changes. |
| `src/noldova.git/tests/services/seen-writes.test.ts` | 18.0 s | 65 tests start every write in a real repository while what the person saw of it changes, at each moment before git starts. |
| `src/noldova.git/tests/services/last-moment.test.ts` | 13.0 s | 100 tests check that no value of ARCHITECTURE.md's table misses its case, and run real writes whose value git can't tell, that several changes meet, that fail partway, or that have no undo. |
| `src/noldova.git/tests/services/last-moment-table-1.test.ts` | 18.0 s | 132 tests, one third of the table's cases, run each step of every write in a real repository while one value changes right before that step, with and without checkpoints, and again with nothing changed. |
| `src/noldova.git/tests/services/last-moment-table-2.test.ts` | 18.0 s | 129 tests, one third of the table's cases, run each step of every write in a real repository while one value changes right before that step, with and without checkpoints, and again with nothing changed. |
| `src/noldova.git/tests/services/last-moment-table-3.test.ts` | 16.0 s | 129 tests, one third of the table's cases, run each step of every write in a real repository while one value changes right before that step, with and without checkpoints, and again with nothing changed. |
| `src/noldova.git/tests/services/busy-folder.test.ts` | 6.7 s | 26 tests stage, unstage, commit and run the other writes in a real repository while other files change, and refuse each once what it replaces or takes in does. |
| `src/noldova.git/tests/services/bound-writes.test.ts` | 15.0 s | 17 tests save, stage and unstage in a real linked worktree that comes to name another repository, or is replaced, or whose file changes or comes into conflict, at each moment before the write. |
| `src/noldova.git/tests/services/branch-switch.writer.test.ts` | 3.5 s | 12 tests switch real branches, with hooks, submodules and filters, and the files a switch would overwrite. |
| `src/noldova.git/tests/services/status.reader.test.ts` | 6.0 s | 29 tests read the real status of conflicts, submodules, renames, upstreams and paths that aren't UTF-8. |
| `src/noldova.git.window/tests/app/components/git-view/git-view-look.spec.ts` | 23.2 s | 55 look tests draw the Git view in a 25rem dock in light, dark and forced colours, measure its cards, rows and diff in rem and save screenshots. |
| `src/noldova.git/tests/services/diff.reader.test.ts` | 19.5 s | 19 tests read real diffs of the worktree, the index, a range, conflicts and submodules. |
| `src/noldova.git/tests/services/diff-load.test.ts` | 2.4 s | 10 tests load what real partial clones left out of a diff, and fail on a remote that is gone or refuses. |
| `src/noldova.git.github.window/tests/app/components/github-enterprise/github-enterprise-look.spec.ts` | 2.9 s | 12 look tests draw a GitHub Enterprise account's sign-in in Settings in light and dark, also while the system's keyring is silent, and measure its edges in rem. |
| `src/noldova.git/tests/services/commit.writer.test.ts` | 2.0 s | 17 tests commit for real, with hooks that pass and refuse. |
| `src/noldova.git/tests/services/stash.writer.test.ts` | 17.6 s | 27 tests stash real changes, untracked files and submodules, and read git's refusals. |
| `src/noldova.git/tests/services/failure-details.test.ts` | 1.3 s | 8 tests fail real and scripted pushes and a continued merge, and read what the command log keeps of each failed command. |
| `src/noldova.git/tests/services/program-runner.test.ts` | 2.1 s | 27 tests start real git, and a stand-in gh, through Noldova Desktop's process supervisor, with its limits, its time limit, a held index lock and a missing program. |
| `src/noldova.git/tests/services/branch-create.writer.test.ts` | 14.5 s | 9 tests create real branches, with hooks, and name each session's own branch against its remotes. |
| `src/noldova.git/tests/services/stage.writer.test.ts` | 13.9 s | 21 tests stage real changes, with hooks and filters, and read git's refusals. |
| `src/noldova.git.window/tests/app/components/git-conflicts/git-conflicts.component.spec.ts` | 13.0 s | 46 specs render the conflicts screen in a browser, with its operation, its files and each way to resolve them. |
| `src/noldova.git/tests/services/filter-options.reader.test.ts` | 12.7 s | 12 tests read the filter drivers of real repositories' configuration and submodules. |
| `src/noldova.git/tests/services/unstage.writer.test.ts` | 12.0 s | 17 tests unstage real changes, from HEAD and before the first commit, with hooks. |
| `src/noldova.git.window/tests/app/components/git-workspace/git-workspace.component.spec.ts` | 10.9 s | 53 specs render the workspace page in a browser, with its repositories, its layout and its actions. |
| `src/noldova.git/tests/services/line-counts.reader.test.ts` | 2.2 s | 22 tests count the lines of real changes, binary and text, without those that differ only in their line ending, and find a changed byte order mark. |
| `src/noldova.git/tests/services/checkout-risks.reader.test.ts` | 9.6 s | 2 tests read the hooks and filters of real submodules at several depths. |
| `src/noldova.git.window/tests/app/components/git-commit-card/git-commit-card.component.spec.ts` | 2.0 s | 33 specs render the commit card in a browser and commit, amend and push through it, and measure its fields, buttons and heading in both modes. |
| `src/noldova.git/tests/services/clone.writer.test.ts` | 1.0 s | 21 tests clone real repositories over local HTTP servers and from folders, and stop, fail and clean up real clones. |
| `src/noldova.git/tests/tools/git-write-tool.test.ts` | 7.0 s | 11 tests run a write tool through Noldova Desktop's tool registry and real git, some of them several times, and read the status or the index after it. |
| `src/noldova.git/tests/services/conflict.reader.test.ts` | 8.5 s | 26 tests read the stages, git's merge and the file on disk of real conflicts of every kind. |
| `src/noldova.git.window/tests/app/components/git-workspace/git-workspace-look.spec.ts` | 8.0 s | 27 look tests draw the workspace in light, dark and forced colours and measure its panes. |
| `src/noldova.git/tests/services/fetch.writer.test.ts` | 7.6 s | 7 tests fetch from real remotes, one or all, and refuse a status that has moved. |
| `src/noldova.git.window/tests/app/components/git-commit-document/git-commit-document-look.spec.ts` | 7.6 s | 6 look tests draw a commit's document in light, dark and forced colours and measure it. |
| `src/noldova.git/tests/services/operation.writer.test.ts` | 7.5 s | 12 tests continue, skip and abort real merges, cherry-picks, reverts and rebases stopped on a conflict. |
| `src/noldova.git/tests/services/change.writer.test.ts` | 18.0 s | 28 tests stage and unstage single changes of real files, with and without a byte order mark, of LF, CRLF and mixed endings, and read the index's bytes after each. |
| `src/noldova.git/tests/services/lines.writer.generated-lf.test.ts` | 5.2 s | 4 tests stage and unstage each change of generated files with LF line endings on its own, with and without a byte order mark, and read the index's bytes after each. |
| `src/noldova.git/tests/services/lines.writer.generated-crlf.test.ts` | 5.3 s | 4 tests stage and unstage each change of generated files with CRLF line endings on its own, with and without a byte order mark, and read the index's bytes after each. |
| `src/noldova.git/tests/services/lines.writer.generated-mixed.test.ts` | 5.3 s | 4 tests stage and unstage each change of generated files with mixed line endings on its own, with and without a byte order mark, and read the index's bytes after each. |
| `src/noldova.git/tests/services/lines.writer.places.test.ts` | 6.3 s | 15 tests stage and unstage chosen lines among the lines of their block that stay, in both directions, and read the index's bytes after each. |
| `src/noldova.git/tests/services/lines.writer.test.ts` | 3.5 s | 19 tests stage and unstage chosen lines of real changes, and refuse lines that don't match the file or that git can't write. |
| `src/noldova.git/tests/services/pick.writer.test.ts` | 7.0 s | 11 tests cherry-pick and revert real commits, merges too, and stop on a conflict or a pick that changes nothing. |
| `src/noldova.git.azure-devops.window/tests/app/components/azure-devops-pull-request/azure-devops-pull-request-look.spec.ts` | 6.7 s | 47 look tests draw the Azure DevOps pull request in light, dark and forced colours and measure it. |
| `src/noldova.git.window/tests/app/components/git-repository/git-repository-look.spec.ts` | 6.7 s | 31 look tests draw the Repository panel in light, dark and forced colours and measure it. |
| `src/noldova.git/tests/services/log.reader.test.ts` | 6.4 s | 10 tests read real history, with merges and before the first commit. |
| `src/noldova.git/tests/services/operation.reader.test.ts` | 6.4 s | 9 tests read the merge, cherry-pick, revert and rebase that real git stops in on a conflict. |
| `src/noldova.git/tests/services/discard.writer.test.ts` | 3.8 s | 25 tests discard real changes after a checkpoint of the working folder. |
| `src/noldova.git.github.window/tests/app/components/github-sign-in/github-sign-in-look.spec.ts` | 5.1 s | 41 look tests draw each sign-in state in Settings in light, dark and forced colours, measure its edges in rem and save screenshots. |
| `src/noldova.git/tests/services/rebase.writer.test.ts` | 5.1 s | 9 tests reword, fold, reorder and drop real commits in a rebase, and stop at an edit step. |
| `src/noldova.git.window/tests/app/components/git-conflicts/git-conflicts-look.spec.ts` | 5.1 s | 13 look tests draw the conflicts screen in light, dark and forced colours and measure it. |
| `src/noldova.git.window/tests/app/components/git-commit-detail/git-commit-detail-look.spec.ts` | 4.9 s | 15 look tests draw a commit's detail in light, dark and forced colours and measure it. |
| `src/noldova.git.azure-devops.window/tests/app/components/azure-devops-pull-request/azure-devops-pull-request.component.spec.ts` | 4.6 s | 84 specs render the Azure DevOps pull request in a browser and run each of its actions. |
| `src/noldova.git.window/tests/app/components/git-diff-document/git-diff-document.component.spec.ts` | 2.9 s | 40 tests draw the diff in a browser and check file reads, unsaved edits, retries and closing. |
| `src/noldova.git.window/tests/app/components/git-diff-document/git-diff-document-toolbar.spec.ts` | 1.8 s | 15 tests use the toolbar to move between changes, show whitespace changes, wrap lines and open files and folders. They also check change counts, path menus and tooltips. |
| `src/noldova.git.window/tests/app/components/git-diff-document/git-diff-document-changes.spec.ts` | 3.0 s | 32 tests stage, unstage, revert and discard single changes in the diff, including while a save is pending and after it fails. |
| `src/noldova.git.window/tests/app/components/git-diff-document/git-diff-document-elsewhere.spec.ts` | 2.3 s | 29 tests stage and unstage in the diff's own repository once the view shows another one, at each moment of the save, the status read and the stage. |
| `src/noldova.git.window/tests/app/components/git-diff-document/git-diff-document-whole-file.spec.ts` | 1.3 s | 14 tests stage and unstage a whole file only as the diff showed it: its exact name, its text, a deletion, an empty and a binary file. |
| `src/noldova.git.window/tests/app/components/git-diff-document/git-diff-document-look.spec.ts` | 4.5 s | 29 look tests draw the diff document's toolbar with its path as a borderless address bar, its folders muted and its file name strong, a long path folded into More, a file name wider than 16rem shown whole, change actions and side headers, the one pane of an untracked file, with and without a newline at its end, and of a deleted file, the staged side, the changed-on-disk and failed-save notices and the sentence on changed line endings in light and dark and measure them in rem. |
| `src/noldova.git.window/tests/app/components/git-diff-document/git-diff-document-switch.spec.ts` | 3.0 s | 18 tests go from one file's diff to the next and back in a real browser, look at every frame between them, and press and type with a real mouse and keyboard. |
| `src/noldova.git/tests/services/branches.reader.test.ts` | 1.4 s | 16 tests read real branches, remotes and remote branches. |
| `src/noldova.git.window/tests/app/components/git-file-group/git-file-group-long.spec.ts` | 4.5 s | 3 specs draw 25,000 changes in a browser, scroll to the last and walk the keyboard focus across the drawn rows' edge, in forced colours too. |
| `src/noldova.git.window/tests/app/components/git-clone-dialog/git-clone-dialog.component.spec.ts` | 4.4 s | 16 specs render the clone dialog in a browser and clone, stop and fail through it. |
| `src/noldova.git/tests/services/discard-checks.writer.test.ts` | 8.6 s | 32 tests discard real changes while others change the same files between the steps, and put files back where something else took their place. |
| `src/noldova.git/tests/services/repository.reader.test.ts` | 4.2 s | 9 tests read the folders of real repositories and their linked worktrees. |
| `src/noldova.git/tests/services/reset.writer.test.ts` | 4.2 s | 5 tests reset real branches soft, mixed and keeping changes, and undo the last commit. |
| `src/noldova.git/tests/services/resolve-conflict.writer.test.ts` | 3.8 s | 22 tests resolve real conflicts with a text, a side or a deletion, and stage it. |
| `src/noldova.git/tests/services/prediction.reader.test.ts` | 3.8 s | 6 tests predict real merges, cherry-picks and reverts with git's merge-tree. |
| `src/noldova.git/tests/services/worktrees.reader.test.ts` | 3.7 s | 4 tests list real worktrees, before the first commit and of a bare repository. |
| `src/noldova.git.window/tests/app/components/git-rebase/git-rebase-look.spec.ts` | 3.7 s | 15 look tests draw the rebase plan in light, dark and forced colours and measure it. |
| `src/noldova.git.github.window/tests/app/components/github-run/github-run-look.spec.ts` | 5.8 s | 20 look tests draw a run's page in light and dark, failed, running, narrow, with a long log, with each notice and with the questions before a re-run and a cancel, measure it in rem, save screenshots and scroll it with a real mouse wheel. |
| `src/noldova.git.github.window/tests/app/components/github-run/github-run.component.spec.ts` | 2.5 s | 18 tests open a run's page with its jobs, steps and logs, follow a run until it ends and press its buttons. |
| `src/noldova.git.github.window/tests/app/components/github-run-actions/github-run-actions.component.spec.ts` | 1.2 s | 18 tests press Re-run and Cancel run, answer their questions and follow what GitHub does until the button is free again. |
| `src/noldova.git.github.window/tests/app/services/log-selection.spec.ts` | 2.6 s | 27 tests select and copy in and across drawn logs, some of 3,000 lines, with scrolls, real mouse drags and presses. |
| `src/noldova.git.github.window/tests/app/services/github-reference-cards-look.spec.ts` | 6.1 s | 16 look tests draw a CI run's, a commit's and a branch's card, with and without a pull request, open under a message and from its chip on hover, in light and dark, and save screenshots. |
| `src/noldova.git.github/tests/services/github-repository-events.test.ts` | 3.0 s | 72 tests read a repository's events, and check who can write, through GitHub's paging, four kinds of them with 999 events and with 1,000 that came at once. |
| `src/noldova.git/tests/services/folder-tree-watch.test.ts` | 2.9 s | 23 tests watch real folder trees through file-system events and ask real git which folders it ignores. |
| `src/noldova.git/tests/services/ref.writer.test.ts` | 2.9 s | 4 tests rename and delete real branches and make and delete real tags. |
| `src/noldova.git/tests/fixtures/repository.fixture.test.ts` | 2.6 s | 6 tests make and copy the template repository the other tests use, and run git through its fake prompts. |
| `src/noldova.git/tests/services/rebase-plan.reader.test.ts` | 2.3 s | 6 tests read the commits a real rebase would replay and pair each fold commit with its target. |
| `src/noldova.git.window/tests/app/components/git-command-log/git-command-log.component.spec.ts` | 1.2 s | 29 specs render the command log in a browser and follow its rows, its messages, late and crossed answers, and its scroll as commands arrive. |
| `src/noldova.git.window/tests/app/components/git-view/git-view.component.spec.ts` | 2.3 s | 65 specs render the Git view in a browser and walk its reads, writes, errors, notices and watch, and the pane's scroll on every frame of a pointer stage; its median on CI's runner spreads from 1.1 s to 2.3 s with no change to the window, as runner noise. |
| `src/noldova.git/tests/services/lfs-pointer.reader.test.ts` | 2.2 s | 6 tests read real LFS pointers and attributes against the files in the worktree and the index. |
| `src/noldova.git/tests/services/commit-path.reader.test.ts` | 2.2 s | 6 tests read each real commit's changed paths. |
| `src/noldova.git.window/tests/app/components/git-history/git-history-rows-look.spec.ts` | 2.2 s | 9 specs draw the history's rows in a browser and press the arrow keys at three row heights, waiting for the chosen row to be drawn after each scroll. |
| `src/noldova.git/tests/services/file-texts.reader.staged.test.ts` | 2.1 s | 12 tests read the real index's and commits' texts of staged changes, new files, deletions and binary blobs, how their line endings and byte order mark changed, and git's failures. |
| `src/noldova.git/tests/services/repository-statuses.test.ts` | 3.2 s | 17 tests read real repositories' status, remotes and the messages of the commits a push brought, up to 100 commits and a megabyte of them, and with a second repository as a host; five of them tell a force push's copied commits from its new ones, which takes over half of the file's 218 git reads; its median on CI's runner spreads from 2.8 s to 4.7 s with no change to what it runs, as the runners' speed differs. |
| `src/noldova.git/tests/services/own-commands.test.ts` | 3.0 s | 6 tests run every read the module offers on real repositories, a partial clone too, and check that none runs a command the repository names. |
| `src/noldova.git/tests/services/index-refresher.test.ts` | 1.7 s | 16 tests refresh copies of real indexes with real git, split, sparse and mid-merge ones too, and compare the whole git folder before and after. |
| `src/noldova.git/tests/services/ref-snapshot.reader.test.ts` | 2.0 s | 11 tests read the real branches, tags, HEAD and index tree an undo compares against. |
| `src/noldova.git/tests/services/repository-scan.reader.test.ts` | 1.9 s | 11 tests make real folder trees, a thousand repositories in one, and ask real git whether a folder is in a repository. |
| `src/noldova.git/tests/services/ignored-paths.test.ts` | 1.8 s | 10 tests ask real git which changed paths its rules ignore. |
| `src/noldova.git.window/tests/app/components/git-branch-card/git-branch-card.component.spec.ts` | 1.8 s | 31 specs render the branch card in a browser, open its menu and run its writes against the fake context. |
| `src/noldova.git.window/tests/app/components/git-history/git-history.component.spec.ts` | 1.7 s | 45 specs render the history in a browser, draw its graph, read its pages and show the commit a click or the arrow keys choose. |
| `src/noldova.git/tests/tools/tool-text.test.ts` | 1.5 s | 3 tests cut long reads to the agent's limit, item by item. |
| `src/noldova.git/tests/services/file-texts.reader.test.ts` | 1.5 s | 7 tests read the real index's texts against the worktree's files, with line-ending conversion, folder links and large files. |
| `src/noldova.git/tests/services/hooks.reader.test.ts` | 1.8 s | 16 tests read the hooks real git runs, from the hooks folder and the configuration. |
| `src/noldova.git/tests/services/blob.reader.test.ts` | 1.2 s | 1 test reads a missing blob with real git under each setting that names a partial clone, and each spelling of false. |
| `src/noldova.git.window/tests/app/components/git-file-group/git-file-group-focus.spec.ts` | 2.2 s | 9 specs focus the file rows in a browser by mouse, script and keyboard, in forced colours too. |
| `src/noldova.git.window/tests/app/components/git-pull-request-files/git-pull-request-files-look.spec.ts` | 1.4 s | 5 look tests draw a pull request's folder, file and conflict rows in both modes, and a deep file's row at the narrowest dock. |
| `src/noldova.git.window/tests/app/components/git-commit-detail/git-commit-detail.component.spec.ts` | 1.4 s | 37 specs render a commit's details in a browser, its message, files, parents and their diffs. |
| `src/noldova.git.window/tests/app/components/git-file-group/git-file-group-look.spec.ts` | 10 s | 27 look tests draw a folder row's actions, the rows of a deep tree and of conflicts at the narrowest dock, a file row's long counts hidden while its buttons show, every row at rest, under the pointer and with the keyboard focus at three widths, the fill of only the row under the pointer, not one clicked and left, an open diff's colours, and the line above files with only changed line endings, in both modes. |
| `src/noldova.git/tests/services/save-file.writer.test.ts` | 1.3 s | 36 tests save edited files in real repositories, whole or not at all, keeping their line endings, byte order mark and access control entries, and refuse each unsafe write. |
| `src/noldova.git.window/tests/app/components/git-history/git-history-selection.spec.ts` | 1.2 s | 7 specs select and scroll to commits asked for in a browser, from the keyboard and from a message's reference. |
| `src/noldova.git.window/tests/app/components/git-conflict-detail/git-conflict-detail-look.spec.ts` | 1.2 s | 4 look tests draw the Conflict view at the dock's width and narrow, in both modes. |
| `src/noldova.git.window/tests/app/services/git-runtime-client.spec.ts` | 1.1 s | 34 specs send the window's reads and writes to the runtime and parse each answer, its pages too. |
| `src/noldova.git.window/tests/app/services/git-asked-writes.spec.ts` | 1.0 s | 17 specs open each question an action asks before it writes in a browser, and answer or repeat it once the view shows another repository. |
| `src/noldova.git.window/tests/app/components/git-repository/git-repository.component.spec.ts` | 1.1 s | 38 specs render the repository's branches, remotes, tags and stashes in a browser and switch branches. |
| `src/noldova.git.window/tests/app/components/git-file-group/git-file-group-current.spec.ts` | 1.5 s | 11 specs mark the row of the diff in the active tab in a browser, scroll to it and draw it in light, dark and forced colours. |
| `src/noldova.git.window/tests/app/components/git-file-group/git-file-group.component.spec.ts` | 1.0 s | 18 specs render the file groups in a browser, stage, unstage and discard their rows, and open and read each row's diff. |
| `src/noldova.git.window/tests/app/components/git-file-group/git-file-group-tooltips.spec.ts` | 1.0 s | 2 specs move a real pointer over the file and folder rows and over an open diff's hunk header in a browser, and see no tooltip on them. |
| `src/noldova.git/tests/fixtures/file-events.fixture.test.ts` | 1.0 s | 3 tests wait on real file events and name a stall or a slow machine when none arrives. |
| `src/noldova.git.window/tests/app/components/git-history/git-history-drop.spec.ts` | 1.2 s | 18 specs drag branches onto others in a browser, and merge, switch or refuse as what the menu showed still holds. |
| `src/noldova.git.window/tests/app/components/git-history/git-history-reads.spec.ts` | 1.0 s | 20 specs read the history again in a browser as its folder changes, filter it by path and run its writes. |
| `src/noldova.git.window/tests/app/components/git-commit-detail-view/git-commit-detail-view-look.spec.ts` | 1.0 s | 6 look tests draw the Commit view at the dock's width, in a narrow column and empty, in both modes. |

A test that never finishes fails at the run's one limit, 160 seconds for each test and hook in `vitest.config.ts`, over three times the slowest file above (3 × 53.0 s is 159.0 s), so a hang fails, naming the test, while a slow machine never fails a test that passes; no test sets a limit of its own.

## Flake proof

The "Flake proof" workflow, `.github/workflows/flake-proof.yml`, calls the organization's shared flake proof, which the `.github` repository's README describes under "Proving flakes", pinned to a full commit SHA.
It runs an npm script, `npm test` unless another is named, many times on GitHub-hosted Linux, Windows and macOS runners, as "Build and test" does, to show that a fix holds a flaky test steady.
A member starts it by hand, and each job builds once and then runs the tests in a loop:

```bash
gh workflow run flake-proof.yml -R noldova-com/git --ref <branch> -f runs=10 -f jobs=2 -f "targets=linux-x64 windows-x64"
```

| Input | What it takes | Default |
|---|---|---|
| `ref` | The branch, tag or commit to test. | The branch the run starts on. |
| `filter` | The arguments the script takes, separated by spaces; for `npm test`, the arguments it passes to Vitest, such as a test file's path: a root suite file keeps measuring coverage but drops its gates, and a window spec runs without coverage; empty runs the whole suite. | Empty. |
| `script` | The npm script each run runs with the filter. | `test` |
| `prepare` | The npm scripts each job runs once after the build and before the runs, separated by spaces. | Empty. |
| `display` | Runs each run on Linux under a virtual display and a session bus, for a script that opens windows and starts no display. | Off. |
| `runs` | The runs per target, 1 to 200, shared among the jobs, each of which stops after 120 minutes. | 10 |
| `jobs` | The parallel jobs per target, 1 to 4, so that CI keeps runners free. | 2 |
| `targets` | The targets, separated by spaces, from `linux-x64`, `linux-arm64`, `windows-x64`, `windows-arm64`, `macos-x64` and `macos-arm64`. | `linux-x64 windows-x64` |

The run's summary gives each job's runs, passes and failures; a failed run's last 60 log lines are in the job's log, and its whole log in the job's artifact for the days the shared settings name. Each run may take an even share of the job's time still left, keeping three minutes for the artifact; a run that reaches its share is stopped, named as having reached its limit and counted as failed.

The flake-proof job's concurrency group is named by `ref` and the first 16 hex digits of the SHA-256 of the script, the prepare scripts, the display switch and the filter, which a first job, "Concurrency group", works out, since GitHub refuses a run whose group is over 400 characters before it starts, as a filter that names several tests in full makes it.
Runs of different inputs go side by side; a second run of the same `ref` and the same four inputs shows its first job done and waits at its flake-proof job until the first run ends.

## Releases

The ten packages are published to npm together, at one version, by the "Release npm packages" workflow, `.github/workflows/release-npm.yml`, and a release never deletes a published version.
It publishes through npm's trusted publishing, with provenance, so no token is stored: each package's trusted publisher on npm is this repository's `release-npm.yml` in the `release` environment.
[documents/ARCHITECTURE.md](documents/ARCHITECTURE.md#the-package) says how a version is built, checked and released, and [CHANGELOG.md](CHANGELOG.md) what each version changed.

## License

The code in this repository is licensed under the [MIT License](LICENSE).
Its third-party packages keep their own licenses, which their packages carry.
The window parts draw icons from [Primer Octicons](https://github.com/primer/octicons), under the MIT License, and the Azure DevOps window part's reference chips from [Material Symbols](https://github.com/google/material-design-icons), under the Apache License 2.0, which each window part's `THIRD-PARTY-NOTICES.md` names and its package carries.

Angular, Azure DevOps, Git, GitHub, GitLab, Linux, macOS, npm, Vitest and Windows are names of their owners.

## Trademarks

The code is under the MIT License, while the name "Noldova" and its logo are not: the MIT License grants no right to them.
A build from this code that is published by anyone but Noldova uses another name and its own logo.
