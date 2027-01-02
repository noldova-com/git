/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";
import { appendFile, chmod, cp, mkdir, readdir, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { MethodFailureException, RequestContext } from "@noldova/desktop.runtime";
import {
  DiffScope, DiffScopeKind, FailureCode, FileState, GitCommitDetailParams, GitConflictParams, GitDiffParams, GitFileTextsParams, GitGraphParams, GitLogParams, GitMessageReferenceKind,
  GitMessageReferencesParams, GitNames, GitPrediction, GitPredictParams, GitPushDestinationParams, GitRebaseCheck, GitRebaseCheckParams, GitRebasePlanParams, GitStatus, GitStatusEntriesParams,
  GitStatusParams, GitVisibleParams, type JsonValue, PredictionAction, PredictionOutcome, RebaseAction, RebaseCheckOutcome, RebaseStep
} from "@noldova/git.protocol";

import { RuntimePart } from "../../src/api/index.ts";
import { GitArguments } from "../../src/models/git-arguments.ts";
import { ProgramLimits } from "../../src/models/program-limits.ts";
import { ProgramRun } from "../../src/models/program-run.ts";
import { Resources } from "../../src/resources.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { RefSnapshotReader } from "../../src/services/ref-snapshot.reader.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopStorage } from "../fixtures/desktop-storage.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";

// One command a repository names, which leaves a file of its name when it runs, and the person's own git command that runs it.
class Trap {
  public readonly name: string;
  public readonly proof: readonly string[];

  public constructor(name: string, proof: readonly string[]) {
    this.name = name;
    this.proof = proof;
  }
}

describe("The module's own git commands", () => {
  const clicks: readonly string[] = [
    GitNames.stageMethod, GitNames.unstageMethod, GitNames.discardMethod, GitNames.createBranchMethod, GitNames.switchBranchMethod, GitNames.commitMethod,
    GitNames.pushMethod, GitNames.pullMethod, GitNames.cherryPickMethod, GitNames.revertMethod, GitNames.createBranchAtMethod, GitNames.renameBranchMethod,
    GitNames.deleteBranchMethod, GitNames.createTagMethod, GitNames.deleteTagMethod, GitNames.stageLinesMethod, GitNames.unstageLinesMethod,
    GitNames.stageChangeMethod, GitNames.unstageChangeMethod, GitNames.amendMethod, GitNames.undoMethod, GitNames.resetMethod, GitNames.undoCommitMethod,
    GitNames.forcePushMethod, GitNames.resolveConflictMethod, GitNames.saveFileMethod, GitNames.continueOperationMethod, GitNames.abortOperationMethod,
    GitNames.skipOperationMethod, GitNames.rebaseMethod, GitNames.stashMethod, GitNames.stashApplyMethod, GitNames.stashPopMethod, GitNames.stashDropMethod,
    GitNames.mergeMethod, GitNames.fetchMethod, GitNames.loadDiffMethod, GitNames.cloneMethod, GitNames.initMethod
  ];
  const withoutGit: readonly string[] = [GitNames.avatarMethod, GitNames.cancelCloneMethod, GitNames.cancelUndoMethod, GitNames.cancelStageMethod, GitNames.commandOutputMethod];
  const lineLimits = new ProgramLimits(Resources.lineOutputBytes, Resources.gitReadMilliseconds);
  const zero = "0".repeat(40);
  let template: RepositoryFixture;
  let storage: DesktopStorage;
  let repository: RepositoryFixture;
  let supervisor: DesktopFixture;
  let part: RuntimePart;
  let ran: string;
  const cleanUps: CleanUps = new CleanUps();

  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
    storage = await DesktopStorage.createAsync();
  });

  afterAll(async () => {
    await Promise.all([storage.disposeAsync(), template.disposeAsync()]);
  });

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => repository.disposeAsync());
    supervisor = DesktopFixture.createOn(storage, repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    supervisor.context.answer("findService", () => null);
    supervisor.context.settings.answer("read", () => null);
    part = new RuntimePart();
    await part.activateAsync(supervisor.context);
    cleanUps.add(() => part.deactivateAsync());
    ran = path.join(repository.root, "ran");
    await mkdir(ran);
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const posix = (file: string): string => file.replaceAll("\\", "/");
  const trapAsync = async (name: string, passesOn: boolean = false): Promise<string> => {
    const file = path.join(repository.programs, name);
    await writeFile(file, `#!/bin/sh\n: > '${posix(path.join(ran, name))}'\n${passesOn ? "cat\n" : ""}`);
    await chmod(file, 0o755);
    return posix(file);
  };
  const configureAsync = async (settings: readonly (readonly [string, string])[], folder: string = "."): Promise<void> => {
    for (const [key, value] of settings)
      await repository.runGitAsync(["-C", folder, "config", "--add", key, value]);
  };
  const idOf = async (revision: string): Promise<string> => (await repository.runGitAsync(["rev-parse", "--verify", revision])).trim();
  const ranAsync = async (): Promise<string[]> => (await readdir(ran)).sort();

  const readsOf = (from: string, to: string, side: string, file: string): Map<string, JsonValue[]> => {
    const folder = repository.folder;
    const scopes = [new DiffScope(DiffScopeKind.Worktree), new DiffScope(DiffScopeKind.Staged), new DiffScope(DiffScopeKind.Range, from, to)];
    const commit = new GitCommitDetailParams(folder, to).toJson();
    return new Map<string, JsonValue[]>([
      [GitNames.watchMethod, [{ folder }]],
      [GitNames.statusMethod, [new GitStatusParams(folder).toJson(), new GitStatusParams(folder, false).toJson()]],
      [GitNames.statusEntriesMethod, [new GitStatusEntriesParams(folder, zero, 0).toJson()]],
      [GitNames.diffMethod, scopes.map(t => new GitDiffParams(folder, t).toJson())],
      [GitNames.diffTotalsMethod, scopes.map(t => new GitDiffParams(folder, t).toJson())],
      [GitNames.branchesMethod, [{ folder }]],
      [GitNames.mergedBranchesMethod, [{ folder }]],
      [GitNames.remoteTracksMethod, [{ folder }]],
      [GitNames.logMethod, [new GitLogParams(folder, 10).toJson()]],
      [GitNames.graphMethod, [new GitGraphParams(folder, 10, 0).toJson()]],
      [GitNames.messageReferencesMethod, [new GitMessageReferencesParams(folder, GitMessageReferenceKind.AzureBoards, 10).toJson()]],
      [GitNames.commitPathsMethod, [new GitGraphParams(folder, 10, 0).toJson()]],
      [GitNames.worktreesMethod, [{ folder }]],
      [GitNames.repositoryItemsMethod, [{ folder }]],
      [GitNames.commitDetailMethod, [commit]],
      [GitNames.commitMessageMethod, [commit]],
      [GitNames.commitSignatureMethod, [commit]],
      [GitNames.commitSigningMethod, [{ folder }]],
      [GitNames.pullHooksMethod, [{ folder }]],
      [GitNames.pushDestinationMethod, [new GitPushDestinationParams(folder, "origin").toJson()]],
      [GitNames.scanRepositoriesMethod, [{ folder: repository.root }]],
      [GitNames.journalMethod, [{ folder }]],
      [GitNames.commandLogMethod, [{ folder }]],
      [GitNames.conflictMethod, [new GitConflictParams(folder, file).toJson()]],
      [GitNames.fileTextsMethod, [new GitFileTextsParams(folder, file, false).toJson(), new GitFileTextsParams(folder, file, true).toJson()]],
      [GitNames.markerCheckMethod, [{ folder }]],
      [GitNames.predictMethod, Object.values(PredictionAction).map(t => new GitPredictParams(folder, side, t).toJson())],
      [GitNames.rebasePlanMethod, [new GitRebasePlanParams(folder, side).toJson()]],
      [GitNames.rebaseCheckMethod, [new GitRebaseCheckParams(folder, side, [new RebaseStep(to, RebaseAction.Pick, null)]).toJson()]],
      [GitNames.visibleMethod, [new GitVisibleParams(false).toJson(), new GitVisibleParams(true).toJson()]],
      [GitNames.unwatchMethod, [{ folder }]]
    ]);
  };
  // Runs every read the module offers a window, the index's tree it notes around each write and the subject a reset reads, and answers the reads that failed,
  // with their messages.
  const readAllAsync = async (reads: ReadonlyMap<string, readonly JsonValue[]>): Promise<{ readonly failed: [string, string][]; readonly tree: string | null }> => {
    const failed: [string, string][] = [];
    for (const [name, payloads] of reads)
      for (const payload of payloads)
        try {
          await supervisor.methods.get(name)?.handleAsync(new RequestContext("test", payload, new AbortController().signal, 1, 1));
        } catch (error) {
          assert.ok(error instanceof MethodFailureException, name);
          failed.push([name, error.failure.message]);
        }
    const runner = new ProgramRunner(supervisor.context);
    const folders = await new RepositoryReader(runner, new GitVersionReader(runner)).readAsync(repository.folder);
    await runner.runAsync(ProgramRun.readGit(new GitArguments(Resources.subjectArguments), repository.folder, lineLimits));
    return { failed, tree: (await new RefSnapshotReader(runner, supervisor.context).readAsync(folders, true)).index };
  };

  test("are all in this table: each method either reads, runs for the person's click or runs no git", () => {
    assert.deepEqual([...readsOf(zero, zero, zero, "a.txt").keys(), ...clicks, ...withoutGit].sort(), [...supervisor.methods.keys()].sort());
  });

  test("run no hook, monitor, diff program, filter, merge driver or signature program that the repository or a submodule names, each of which the person's own git runs", async () => {
    const files = ["text.txt", "command.txt", "clean.txt", "process.txt", "lfs.txt", "merged.txt"];
    await repository.writeAsync(".gitattributes", ["text.txt diff=texts", "command.txt diff=commands", "clean.txt filter=cleans", "process.txt filter=streams",
      "lfs.txt filter=lfs", "merged.txt merge=merges", ""].join("\n"));
    for (const file of files)
      await repository.writeAsync(file, "start\n");
    const nested = path.join(repository.folder, "nested");
    await cp(template.folder, nested, { recursive: true });
    await repository.runGitAsync(["add", "--all"]);
    await repository.runGitAsync(["commit", "--quiet", "-m", "Files"]);
    await repository.runGitAsync(["switch", "--quiet", "--create", "side"]);
    await repository.writeAsync("merged.txt", "side\n");
    await repository.runGitAsync(["commit", "--quiet", "-am", "Side"]);
    await repository.runGitAsync(["switch", "--quiet", "main"]);
    await repository.writeAsync("merged.txt", "main\n");
    await repository.runGitAsync(["commit", "--quiet", "-am", "Main"]);
    await repository.runGitAsync(["remote", "add", "origin", path.join(repository.root, "remote.git")]);
    const signature = ["gpgsig -----BEGIN PGP SIGNATURE-----", " ", " none", " -----END PGP SIGNATURE-----"].join("\n");
    const signed = (await repository.runGitAsync(["cat-file", "commit", "HEAD"])).replace(/^committer .*$/mv, t => `${t}\n${signature}`);
    await repository.runGitAsync(["reset", "--quiet", "--soft", (await repository.runGitAsync(["hash-object", "-t", "commit", "-w", "--stdin"], signed)).trim()]);
    await repository.writeAsync("staged.txt", "staged\n");
    await repository.runGitAsync(["add", "staged.txt"]);
    for (const file of ["a.txt", ...files, path.join("nested", "a.txt")])
      await repository.writeAsync(file, "changed in the working folder\n");
    const [from, to, side] = [await idOf("main~2"), await idOf("main"), await idOf("side")];

    await writeFile(path.join(nested, ".git", "info", "attributes"), "a.txt filter=inner\n");
    await appendFile(path.join(repository.home, ".gitconfig"), `[filter "lfs"]\n\tclean = '${await trapAsync("lfs-extension", true)}'\n`);
    await mkdir(path.join(repository.folder, "tools"));
    const hook = await trapAsync("folder-hook");
    await cp(hook, path.join(repository.folder, "tools", "post-index-change"));
    await configureAsync([
      ["core.hooksPath", "tools"], ["core.fsmonitor", await trapAsync("monitor")], ["diff.external", await trapAsync("external-diff")],
      ["diff.texts.textconv", await trapAsync("text-conversion")], ["diff.commands.command", await trapAsync("diff-command")],
      ["filter.cleans.clean", await trapAsync("clean-filter", true)], ["filter.streams.process", await trapAsync("process-filter")],
      ["lfs.extension.trapped.clean", "any"], ["merge.merges.driver", await trapAsync("merge-driver")],
      ["log.showSignature", "true"], ["gpg.program", await trapAsync("signature-program")]
    ]);
    await configureAsync([["core.fsmonitor", await trapAsync("nested-monitor")], ["filter.inner.clean", await trapAsync("nested-filter", true)]], "nested");
    const traps = [
      new Trap("external-diff", ["diff", "--", "a.txt"]), new Trap("text-conversion", ["diff", "--no-ext-diff", "--", "text.txt"]),
      new Trap("diff-command", ["diff", "--", "command.txt"]), new Trap("clean-filter", ["diff", "--no-ext-diff", "--", "clean.txt"]),
      new Trap("process-filter", ["diff", "--no-ext-diff", "--", "process.txt"]), new Trap("lfs-extension", ["diff", "--no-ext-diff", "--", "lfs.txt"]),
      new Trap("merge-driver", ["merge-tree", "--write-tree", "main", "side"]), new Trap("signature-program", ["log", "-1"]), new Trap("monitor", ["status"]),
      new Trap("nested-monitor", ["-C", "nested", "status"]), new Trap("nested-filter", ["-C", "nested", "diff"]), new Trap("folder-hook", ["add", "a.txt"])
    ];
    if (await repository.hasGitAsync(Resources.configuredHooksVersion)) {
      await configureAsync([["hook.trapped.event", "post-index-change"], ["hook.trapped.command", await trapAsync("configured-hook")]]);
      traps.push(new Trap("configured-hook", ["add", "text.txt"]));
    }

    const { failed, tree } = await readAllAsync(readsOf(from, to, side, "a.txt"));

    assert.deepEqual(await ranAsync(), []);
    assert.deepEqual([...new Set(failed.map(t => t[0]))].sort(), [GitNames.conflictMethod, GitNames.statusEntriesMethod]);
    assert.notEqual(tree, null);
    for (const trap of traps)
      await repository.runGitAsync(trap.proof).catch(() => "");
    assert.deepEqual(await ranAsync(), traps.map(t => t.name).sort());
  });

  test("load nothing a partial clone left out, so they run no command its remotes name, and say of a diff that needs it that it isn't on the computer", async () => {
    const start = await idOf("HEAD");
    const link = (await repository.runGitAsync(["hash-object", "-w", "--stdin"], "a.txt")).trim();
    await repository.runGitAsync(["update-index", "--add", "--cacheinfo", `120000,${link},link`]);
    await repository.writeAsync("old.txt", "left out\n");
    await repository.runGitAsync(["add", "old.txt"]);
    await repository.runGitAsync(["commit", "--quiet", "-m", "Old"]);
    const old = await idOf("HEAD:old.txt");
    await repository.writeAsync("old.txt", "kept\n");
    await repository.runGitAsync(["commit", "--quiet", "-m", "New", "--", "old.txt"]);
    const [from, to] = [await idOf("HEAD~1"), await idOf("HEAD")];
    if (process.platform === "win32")
      await repository.writeAsync("link", "b.txt");
    else
      await symlink("b.txt", path.join(repository.folder, "link"));
    for (const id of [link, old])
      await rm(path.join(repository.gitFolder, "objects", id.slice(0, 2), id.slice(2)), { force: true });
    await configureAsync([
      ["core.repositoryFormatVersion", "1"], ["extensions.partialClone", "local"],
      ["remote.local.url", posix(template.folder)], ["remote.local.promisor", "true"], ["remote.local.uploadpack", await trapAsync("upload-pack")],
      ["remote.shell.url", "ssh://host.invalid/repository"], ["remote.shell.promisor", "true"], ["core.sshCommand", await trapAsync("ssh-command")],
      ["remote.proxied.url", "git://host.invalid/repository"], ["remote.proxied.promisor", "true"], ["core.gitProxy", await trapAsync("git-proxy")],
      ["remote.external.url", "outside:repository"], ["remote.external.promisor", "true"], ["protocol.ext.allow", "always"],
      [`url.ext::${await trapAsync("external-transport")} .insteadOf`, "outside:"]
    ]);

    const { failed } = await readAllAsync(readsOf(from, to, start, "old.txt"));

    assert.deepEqual(await ranAsync(), []);
    assert.ok(!failed.some(t => t[0] === GitNames.statusMethod), JSON.stringify(failed));
    assert.ok(failed.some(([name, message]) => name === GitNames.diffMethod && message === Resources.contentMissing), JSON.stringify(failed));
    await repository.runGitAsync(["cat-file", "-p", old], "", { GIT_ALLOW_PROTOCOL: "file:ssh:git:ext" }).catch(() => "");
    assert.deepEqual(await ranAsync(), ["external-transport", "git-proxy", "ssh-command", "upload-pack"]);
  });

  test("read the status of a real partial clone without the renames and line counts that need what it left out, and answer a prediction as unavailable", async () => {
    const lines = Array.from({ length: 40 }, (_, i) => `line ${i}`);
    await repository.runGitAsync(["config", "uploadpack.allowFilter", "true"]);
    await repository.writeAsync("old.txt", lines.join("\n"));
    await repository.runGitAsync(["add", "old.txt"]);
    await repository.runGitAsync(["commit", "--quiet", "-m", "Old"]);
    await repository.runGitAsync(["switch", "--quiet", "--create", "side"]);
    await repository.writeAsync("a.txt", "side\n");
    await repository.runGitAsync(["commit", "--quiet", "-am", "Side"]);
    await repository.runGitAsync(["switch", "--quiet", "main"]);
    await repository.runGitAsync(["mv", "old.txt", "new.txt"]);
    await repository.writeAsync("new.txt", ["changed", ...lines].join("\n"));
    await repository.writeAsync("a.txt", "main\n");
    await repository.runGitAsync(["commit", "--quiet", "-am", "New"]);
    const [from, to, side] = [await idOf("main~1"), await idOf("main"), await idOf("side")];
    const folder = path.join(repository.root, "clone");
    await repository.runGitAsync(["clone", "--quiet", "--no-local", "--filter=blob:none", repository.folder, folder]);
    await repository.runGitAsync(["-C", folder, "reset", "--quiet", "--soft", from]);
    const callAsync = async (name: string, payload: JsonValue): Promise<JsonValue> =>
      await supervisor.methods.get(name)?.handleAsync(new RequestContext("test", payload, new AbortController().signal, 1, 1)) ?? null;

    const status = GitStatus.fromJson(await callAsync(GitNames.statusMethod, new GitStatusParams(folder).toJson()));
    const isMissing = (error: unknown): boolean => error instanceof MethodFailureException && error.failure.message === Resources.contentMissing
      && error.failure.details?.["code"] === FailureCode.Unavailable;
    await assert.rejects(callAsync(GitNames.fileTextsMethod, new GitFileTextsParams(folder, "old.txt", true).toJson()), isMissing);
    await repository.runGitAsync(["-C", folder, "reset", "--quiet", "--soft", to]);
    const prediction = GitPrediction.fromJson(await callAsync(GitNames.predictMethod, new GitPredictParams(folder, side, PredictionAction.Merge).toJson()));
    const steps = [new RebaseStep(to, RebaseAction.Pick, null)];
    const check = GitRebaseCheck.fromJson(await callAsync(GitNames.rebaseCheckMethod, new GitRebaseCheckParams(folder, side, steps).toJson()));

    assert.deepEqual(status.entries.map(t => [t.path, t.index, t.indexCounts]),
      [["a.txt", FileState.Modified, null], ["new.txt", FileState.Added, null], ["old.txt", FileState.Deleted, null]]);
    assert.deepEqual([prediction.outcome, check.steps.map(t => t.outcome)], [PredictionOutcome.Unavailable, [RebaseCheckOutcome.Unavailable]]);
    await assert.rejects(callAsync(GitNames.diffMethod, new GitDiffParams(folder, new DiffScope(DiffScopeKind.Range, from, to)).toJson()), isMissing);
  });

  // The settings with one of the endings git gives most settings that name a command, but for those already looked at.
  const unknownOf = (settings: readonly string[], known: ReadonlySet<string>): string[] =>
    settings.filter(t => /(?:command|cmd|program|helper|driver|hook|pack|proxy)$/v.test(t) && !known.has(t));

  test("cover the settings of this git that end as one that names a command usually does, and the known ones that end otherwise are still there by their name", async () => {
    const known = new Set([
      "alias.*.command", "browser.*.cmd", "core.alternaterefscommand", "core.gitproxy", "core.sshcommand", "credential.helper", "diff.*.command", "difftool.*.cmd",
      "gc.recentobjectshook", "gitcvs.dbdriver", "gpg.*.program", "gpg.program", "gpg.ssh.defaultkeycommand", "guitool.*.cmd", "hook.*.command", "http.proxy",
      "advice.ignoredhook", "man.*.cmd", "merge.*.driver", "mergetool.*.cmd", "remote.*.proxy", "remote.*.receivepack", "remote.*.uploadpack", "sendemail.cccmd",
      "sendemail.headercmd", "sendemail.tocmd", "trailer.*.cmd", "trailer.*.command", "uploadpack.packobjectshook"
    ]);
    const otherwise = [
      "core.askpass", "core.editor", "core.fsmonitor", "core.hookspath", "core.pager", "diff.*.textconv", "diff.external", "filter.*.clean", "filter.*.smudge",
      "interactive.difffilter", "pager.*", "remote.*.vcs", "sequence.editor", "submodule.*.update", "web.browser"
    ];

    const settings = (await repository.runGitAsync(["help", "--config"])).split(/\r?\n/v).map(t => t.trim().replace(/<[^>]*>/gv, "*").toLowerCase());

    assert.ok(settings.includes("core.sshcommand"));
    assert.deepEqual(unknownOf(settings, known), []);
    assert.deepEqual(otherwise.filter(t => !settings.includes(t)), []);
  });

  test("are compared with git's settings by those endings alone, so a setting with another ending has to be found by a person", () => {
    assert.deepEqual(unknownOf(["core.newcommand", "core.sshcommand", "core.newending"], new Set(["core.sshcommand"])), ["core.newcommand"]);
  });
});
