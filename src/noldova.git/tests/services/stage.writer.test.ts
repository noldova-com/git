/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";
import { chmod, mkdir, rename, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { FailureCode as DesktopCode } from "@noldova/desktop.protocol";
import { MethodFailureException, PermissionDetailKind, PermissionOption, ToolRisk } from "@noldova/desktop.runtime";
import { FailureCode, FileState, type GitStatus, UntrustedSource } from "@noldova/git.protocol";

import { ChangeMissingException } from "../../src/exceptions/change-missing.exception.ts";
import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { NameSharedException } from "../../src/exceptions/name-shared.exception.ts";
import { Resources } from "../../src/resources.ts";
import { AppDatabases } from "../../src/services/app-databases.ts";
import { FilterOptionsReader } from "../../src/services/filter-options.reader.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { HooksReader } from "../../src/services/hooks.reader.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { StageWriter } from "../../src/services/stage.writer.ts";
import { StatusReader } from "../../src/services/status.reader.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { PartialWrites } from "../fixtures/partial-writes.fixture.ts";
import { RepositoryState } from "../fixtures/repository-state.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";

describe("StageWriter", () => {
  let template: RepositoryFixture;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let runner: ProgramRunner;
  let repositories: RepositoryReader;
  let statuses: StatusReader;
  let hooks: HooksReader;
  let filters: FilterOptionsReader;

  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
  });

  afterAll(async () => {
    await template.disposeAsync();
  });

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => repository.disposeAsync());
    supervisor = await DesktopFixture.createAsync(repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    runner = new ProgramRunner(supervisor.context);
    repositories = new RepositoryReader(runner, new GitVersionReader(runner));
    statuses = new StatusReader(runner, AppDatabases.none);
    hooks = new HooksReader(runner, AppDatabases.none);
    filters = new FilterOptionsReader(runner);
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const readAsync = async (folder: string = repository.folder): Promise<RepositoryState> => {
    const folders = await repositories.readAsync(folder);
    return new RepositoryState(folders, await statuses.readAsync(folders));
  };
  const stagedAsync = async (folder: string = repository.folder): Promise<string> =>
    await repository.runGitAsync(["-C", folder, "status", "--porcelain=v1", "--untracked-files=all"]);
  const hookAsync = async (name: string): Promise<void> => {
    const file = path.join(repository.gitFolder, "hooks", name);
    await writeFile(file, "#!/bin/sh\nexit 0\n");
    await chmod(file, 0o755);
  };
  const call = { session: "session-1", requestPermissionAsync: () => Promise.reject(new Error("never raised here")), markSending: () => undefined };
  const unavailable = (command: string) => (error: unknown): boolean => error instanceof GitFailedException && error.code === FailureCode.Unavailable
    && error.message === `git ${command} failed; its output comes with the failure as untrusted text.`
    && error.output?.source === UntrustedSource.Repository && error.output.text.length > 0;

  test("never asks while no hook of the repository would run: staging is a person's to undo", async () => {
    await hookAsync("pre-commit");
    const write = new StageWriter(runner, hooks, filters, ["a.txt"]);

    const read = await readAsync();
    assert.equal(await read.requestAsync(write, call), null);
  });

  test("may run on the status the change monitor vouches for, since its undo puts the index back", () => {
    assert.equal(new StageWriter(runner, hooks, filters, ["a.txt"]).isVouchable, true);
  });

  test("asks an agent's stage at low risk when a hook would run, with the paths and the hook", async () => {
    await hookAsync("post-index-change");
    const { folders, status } = await readAsync();

    assert.deepEqual(await new StageWriter(runner, hooks, filters, ["a.txt", "dir/b\u001b.txt"]).requestAsync(folders, status, call), {
      action: "git.stage",
      subject: folders.top,
      title: "Stage 2 paths",
      details: [
        { label: "Files", kind: PermissionDetailKind.Code, value: "a.txt\ndir/b\ufffd.txt", isBare: true },
        { label: "Hooks that will run", kind: PermissionDetailKind.Text, value: "post-index-change" }
      ],
      risk: ToolRisk.Low,
      options: [PermissionOption.AllowOnce, PermissionOption.AllowAlways, PermissionOption.Deny],
      labels: { [PermissionOption.AllowAlways]: "Always allow in this repository" }
    });
    assert.equal((await new StageWriter(runner, hooks, filters, ["a.txt"]).requestAsync(folders, status, call))?.title, "Stage 1 path");
  });

  test("asks an agent's stage at low risk when the repository's hooks can't be read, saying so", async () => {
    const hook = path.join(repository.gitFolder, "hooks", "post-index-change");
    await symlink(hook, hook, "junction");
    const { folders, status } = await readAsync();
    const write = new StageWriter(runner, hooks, filters, ["a.txt"]);

    const asked = await write.requestAsync(folders, status, call);
    assert.equal(asked?.risk, ToolRisk.Low);
    assert.deepEqual(asked?.details.at(-1), { label: "Hooks that will run", kind: PermissionDetailKind.Text, value: "Unknown: the hooks couldn't be read, so any of them may run" });
  });

  test("asks an agent's stage at low risk when the repository's own configuration names a clean or process filter, and names it", async () => {
    const own = path.join(repository.configuration, "git");
    await mkdir(own, { recursive: true });
    await repository.runGitAsync(["config", "--file", path.join(own, "config"), "filter.own.clean", "own-filter"]);
    await repository.runGitAsync(["config", "filter.smudged.smudge", "smudge-only"]);
    const write = new StageWriter(runner, hooks, filters, ["a.txt"]);
    const unasked = await (await readAsync()).requestAsync(write, call);
    await repository.runGitAsync(["config", "filter.crypt.clean", "crypt-filter"]);
    await repository.runGitAsync(["config", "filter.lfs.process", "lfs-filter"]);

    const request = await (await readAsync()).requestAsync(write, call);

    assert.equal(unasked, null);
    assert.deepEqual([request?.risk, request?.details], [ToolRisk.Low, [
      { label: "Files", kind: PermissionDetailKind.Code, value: "a.txt", isBare: true },
      { label: "Hooks that will run", kind: PermissionDetailKind.Text, value: "None" },
      { label: "Filters that will run", kind: PermissionDetailKind.Text, value: "crypt, lfs" }
    ]]);
  });

  test("stages a change, a new file and a deletion as the worktree has them", async () => {
    await repository.writeAsync("a.txt", "changed\n");
    await repository.writeAsync("b.txt", "new\n");
    await (await readAsync()).runAsync(new StageWriter(runner, hooks, filters, ["a.txt", "b.txt"]));
    assert.equal(await stagedAsync(), "M  a.txt\nA  b.txt\n");

    await repository.runGitAsync(["commit", "--quiet", "-m", "Two"]);
    await rm(path.join(repository.folder, "b.txt"));
    await (await readAsync()).runAsync(new StageWriter(runner, hooks, filters, ["b.txt"]));
    assert.equal(await stagedAsync(), "D  b.txt\n");
  });

  test("stages a path whose name looks like a glob as that one file, never the files the glob would match", async () => {
    await repository.writeAsync("[ab].txt", "bracketed\n");
    await repository.writeAsync("a.txt", "changed\n");

    await (await readAsync()).runAsync(new StageWriter(runner, hooks, filters, ["[ab].txt"]));

    assert.equal(await stagedAsync(), "A  [ab].txt\n M a.txt\n");
  });

  test("stages a file whose name isn't UTF-8 by its bytes, and refuses while a new file has the name it is shown with", async () => {
    await repository.stageQuotedAsync("a\\377b.txt", "odd\n");
    await repository.runGitAsync(["commit", "--quiet", "-m", "Odd"]);
    await repository.writeAsync("a\ufffdb.txt", "new\n");
    const listedAsync = async (): Promise<string> => await repository.runGitAsync(["-c", "core.quotePath=true", "status", "--porcelain=v1"]);

    await assert.rejects((await readAsync()).runAsync(new StageWriter(runner, hooks, filters, ["a\ufffdb.txt"])), (error: unknown) => error instanceof NameSharedException);
    const refused = await listedAsync();
    await rm(path.join(repository.folder, "a\ufffdb.txt"));
    await (await readAsync()).runAsync(new StageWriter(runner, hooks, filters, ["a\ufffdb.txt"]));

    assert.deepEqual([refused, await listedAsync()], [' D "a\\377b.txt"\n?? "a\\357\\277\\275b.txt"\n', 'D  "a\\377b.txt"\n']);
  });

  test("runs no git when the status it was asked from holds nothing to stage, so a file changed since is left as it is", async () => {
    const read = await readAsync();
    await repository.writeAsync("late.txt", "new\n");

    await read.runAsync(new StageWriter(runner, hooks, filters, [], true));

    assert.equal(await stagedAsync(), "?? late.txt\n");
  });

  test("stages many paths in batches, and reports each batch's progress as git writes it and once more as it ends, up to the total", async () => {
    const names = Array.from({ length: Resources.stageBatchPaths + 1 }, (_, i) => `n${String(i).padStart(5, "0")}.txt`);
    await Promise.all(names.map(t => repository.writeAsync(t, "new\n")));
    const reports: [number, number][] = [];

    await (await readAsync()).runAsync(new StageWriter(runner, hooks, filters, [], true, (done, total) => reports.push([done, total])));

    assert.equal((await stagedAsync()).split("\n").filter(t => t.startsWith("A  ")).length, names.length);
    const dones = reports.map(t => t[0]);
    assert.ok(reports.every(([done, total]) => total === names.length && done <= total));
    assert.deepEqual(dones, [...dones].sort((a, b) => a - b));
    assert.ok(reports.some(([done]) => done === Resources.stageBatchPaths));
    assert.deepEqual(reports.at(-1), [names.length, names.length]);
    assert.ok(reports.length > 2);
  });

  test("keeps a batch git staged when a later batch fails, saying it has written, and reports no progress past the batch that failed", async () => {
    const names = Array.from({ length: Resources.stageBatchPaths }, (_, i) => `n${String(i).padStart(5, "0")}.txt`);
    await Promise.all(names.map(t => repository.writeAsync(t, "new\n")));
    await repository.runGitAsync(["init", "--quiet", "sub"]);
    const reports: [number, number][] = [];

    const writer = new StageWriter(runner, hooks, filters, [...names, "sub"], false, (done, total) => reports.push([done, total]));
    await assert.rejects((await readAsync()).runAsync(writer), unavailable("update-index"));

    assert.equal((await stagedAsync()).split("\n").filter(t => t.startsWith("A  ")).length, names.length);
    assert.deepEqual([reports.at(-1), writer.hasWritten], [[names.length, names.length + 1], true]);
  });

  test("stops before its next batch once cancelled, keeping what git staged and saying it has written, and fails as cancelled before its first, staging nothing", async () => {
    const names = Array.from({ length: Resources.stageBatchPaths + 1 }, (_, i) => `n${String(i).padStart(5, "0")}.txt`);
    await Promise.all(names.map(t => repository.writeAsync(t, "new\n")));
    const early = new StageWriter(runner, hooks, filters, [], true, null, () => true);
    await assert.rejects((await readAsync()).runAsync(early), (error: unknown) => error instanceof MethodFailureException
      && error.failure.code === DesktopCode.Cancelled && error.failure.message === "The stage was cancelled before it staged anything.");
    const stagedCount = async (): Promise<number> => (await stagedAsync()).split("\n").filter(t => t.startsWith("A  ")).length;
    const afterEarly = [await stagedCount(), early.hasWritten];
    let cancelled = false;
    const reports: number[] = [];

    const writer = new StageWriter(runner, hooks, filters, [], true, done => {
      reports.push(done);
      cancelled = true;
    }, () => cancelled);
    await (await readAsync()).runAsync(writer);

    assert.deepEqual([afterEarly, await stagedCount(), writer.hasWritten, reports.at(-1)], [[0, false], Resources.stageBatchPaths, true, Resources.stageBatchPaths]);
  });

  test("lets git finish the batch it runs when its signal aborts, as at an agent tool's deadline, then stops, and fails with the reason before its first", async () => {
    const names = Array.from({ length: Resources.stageBatchPaths + 1 }, (_, i) => `n${String(i).padStart(5, "0")}.txt`);
    await Promise.all(names.map(t => repository.writeAsync(t, "new\n")));
    const stagedCount = async (): Promise<number> => (await stagedAsync()).split("\n").filter(t => t.startsWith("A  ")).length;
    const reason = new Error("past the deadline");
    const early = new StageWriter(runner, hooks, filters, [], true);
    await assert.rejects((await readAsync()).runAsync(early, AbortSignal.abort(reason)), reason);
    const afterEarly = [await stagedCount(), early.hasWritten];
    const deadline = new AbortController();

    const writer = new StageWriter(runner, hooks, filters, [], true, () => deadline.abort(reason));
    await (await readAsync()).runAsync(writer, deadline.signal);

    assert.deepEqual([afterEarly, await stagedCount(), writer.hasWritten], [[0, false], Resources.stageBatchPaths, true]);
  });

  test("fails with git's output when git refuses to stage, such as a repository without a commit inside this one", async () => {
    await repository.runGitAsync(["init", "--quiet", "sub"]);

    const writer = new StageWriter(runner, hooks, filters, ["sub/"]);
    await assert.rejects((await readAsync()).runAsync(writer), unavailable("update-index"));
    assert.equal(writer.hasWritten, false);
  });

  test("refuses a file the status doesn't list, such as an ignored one, before anything runs", async () => {
    await repository.writeAsync(".gitignore", "*.log\n");
    await repository.writeAsync("x.log", "ignored\n");
    const { status } = await readAsync();

    for (const missing of ["x.log", "missing.txt"])
      assert.throws(() => new StageWriter(runner, hooks, filters, [".gitignore", missing]).refuse(status),
        (error: unknown) => error instanceof ChangeMissingException && error.message.includes(` nothing at ${missing} that`));
    assert.doesNotThrow(() => new StageWriter(runner, hooks, filters, ["."]).refuse(status));
  });

  test("refuses an ignored file at a path whose file the index lost or a staged rename left, and stages a new one there", async () => {
    await repository.runGitAsync(["mv", "a.txt", "b.txt"]);
    await repository.writeAsync("c.log", "kept\n");
    await repository.runGitAsync(["add", "--force", "c.log"]);
    await repository.runGitAsync(["commit", "--quiet", "--message", "Kept", "--", "c.log"]);
    await repository.runGitAsync(["rm", "--cached", "--quiet", "c.log"]);
    await repository.writeAsync("a.txt", "in the old place\n");
    const refusedIn = (status: GitStatus): readonly string[] => ["a.txt", "b.txt", "c.log"].filter(t => {
      try {
        new StageWriter(runner, hooks, filters, [t]).refuse(status);
        return false;
      } catch (error) {
        assert.ok(error instanceof ChangeMissingException);
        return true;
      }
    });
    const before = refusedIn((await readAsync()).status);
    await repository.writeAsync(".gitignore", "a.txt\n*.log\n");

    assert.deepEqual([before, refusedIn((await readAsync()).status)], [[], ["a.txt", "c.log"]]);
  });

  test("stages a conflicted file as it stands, and a repository inside this one", async () => {
    const blob = (await repository.runGitAsync(["rev-parse", "HEAD:a.txt"])).trim();
    await repository.runGitAsync(["update-index", "--index-info"], `0 ${"0".repeat(blob.length)}\ta.txt\n${[1, 2, 3].map(t => `100644 ${blob} ${t}\ta.txt\n`).join("")}`);
    await repository.writeAsync("a.txt", "resolved\n");
    await repository.runGitAsync(["init", "--quiet", "sub"]);
    await repository.runGitAsync(["-C", "sub", "commit", "--quiet", "--allow-empty", "--message", "Inside"]);

    await (await readAsync()).runAsync(new StageWriter(runner, hooks, filters, ["a.txt", "sub"]));

    assert.equal(await repository.runGitAsync(["diff", "--cached", "--name-status"]), "M\ta.txt\nA\tsub\n");
  });

  test("stages a file moved in the worktree and marked with git add -N with its old path, so a file in the old folder's place can go too", async () => {
    await mkdir(path.join(repository.folder, "g"));
    await repository.writeAsync("g/a", "The whole text of the moved file.\n");
    await repository.runGitAsync(["add", "--all"]);
    await repository.runGitAsync(["commit", "--quiet", "--message", "A folder"]);
    await rename(path.join(repository.folder, "g", "a"), path.join(repository.folder, "b"));
    await rm(path.join(repository.folder, "g"), { recursive: true });
    await repository.writeAsync("g", "Another text.\n");
    await repository.runGitAsync(["add", "--intent-to-add", "b"]);
    const writes = new PartialWrites(repository, async () => {
      const { folders, status } = await readAsync();

      return [folders, status];
    }, t => t.worktree === FileState.Unmodified ? null : `${t.worktree} ${t.path}`, (paths, folders, status) => new StageWriter(runner, hooks, filters, paths).runAsync(folders, status));

    assert.deepEqual(await writes.takenAsync(), ["Renamed b", "Renamed b, Untracked g"]);
  });

  // On Windows git reads a junction as the folder it leads to, so nothing in it is gone.
  test.skipIf(process.platform === "win32")("stages as deleted a file whose folder a link replaced, and leaves the link", async () => {
    await mkdir(path.join(repository.folder, "dir"));
    await repository.writeAsync("dir/f.txt", "one\n");
    await repository.runGitAsync(["add", "--all"]);
    await repository.runGitAsync(["commit", "--quiet", "--message", "A folder"]);
    await rename(path.join(repository.folder, "dir"), path.join(repository.root, "moved"));
    await symlink(path.join(repository.root, "moved"), path.join(repository.folder, "dir"));

    await (await readAsync()).runAsync(new StageWriter(runner, hooks, filters, ["dir/f.txt"]));

    assert.equal(await stagedAsync(), "D  dir/f.txt\n?? dir\n");
  });

  // Only Linux's file systems take a name that isn't UTF-8.
  test.each(process.platform === "linux" ? ["g", "g\xff"] : ["g"])("changes no other row for any choice of rows where a file and a folder named %s replaced each other", async name => {
    const placeOf = (file: string): Buffer => Buffer.concat([Buffer.from(`${repository.folder}/`), Buffer.from(file, "latin1")]);
    const rowOf = (worktree: FileState, shown: string): string | null => worktree === FileState.Unmodified ? null : `${worktree} ${shown.replace(/^g\ufffd?/v, "")}`;
    const writes = new PartialWrites(repository, async () => {
      const { folders, status } = await readAsync();

      return [folders, status];
    }, t => rowOf(t.worktree, t.path), (paths, folders, status) => new StageWriter(runner, hooks, filters, paths).runAsync(folders, status));
    await writeFile(placeOf(name), "The whole text of file 1.\n");
    await repository.runGitAsync(["add", "--all"]);
    await repository.runGitAsync(["commit", "--quiet", "--message", "A file"]);
    await rm(placeOf(name));
    await mkdir(placeOf(name));
    await writeFile(placeOf(`${name}/a`), "The whole text of file 2.\n");
    await writeFile(placeOf(`${name}/b`), "The whole text of file 3.\n");
    const toFolder = await writes.takenAsync();
    await repository.runGitAsync(["add", "--all"]);
    await repository.runGitAsync(["commit", "--quiet", "--message", "A folder"]);
    await rm(placeOf(name), { recursive: true });
    await writeFile(placeOf(name), "The whole text of file 4.\n");
    const toFile = await writes.takenAsync();

    assert.deepEqual(toFolder, ["Deleted ", "Deleted , Untracked /a", "Deleted , Untracked /b", "Deleted , Untracked /a, Untracked /b"]);
    assert.deepEqual(toFile, ["Deleted /a", "Deleted /b", "Deleted /a, Deleted /b", "Deleted /a, Deleted /b, Untracked "]);
  });
});
