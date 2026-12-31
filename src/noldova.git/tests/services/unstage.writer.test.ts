/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";
import { chmod, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { PermissionDetailKind, PermissionOption, ToolRisk } from "@noldova/desktop.runtime";
import { FailureCode, FileState, GitStatus, type StatusEntry, UntrustedSource } from "@noldova/git.protocol";

import { ChangeMissingException } from "../../src/exceptions/change-missing.exception.ts";
import { FolderTakenException } from "../../src/exceptions/folder-taken.exception.ts";
import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { NameSharedException } from "../../src/exceptions/name-shared.exception.ts";
import { UnreadableOutputException } from "../../src/exceptions/unreadable-output.exception.ts";
import type { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { AppDatabases } from "../../src/services/app-databases.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { HooksReader } from "../../src/services/hooks.reader.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { StatusReader } from "../../src/services/status.reader.ts";
import { UnstageWriter } from "../../src/services/unstage.writer.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { PartialWrites } from "../fixtures/partial-writes.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { ScriptedRunnerFixture } from "../fixtures/scripted-runner.fixture.ts";

describe("UnstageWriter", () => {
  let template: RepositoryFixture;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let runner: ProgramRunner;
  let repositories: RepositoryReader;
  let statuses: StatusReader;
  let hooks: HooksReader;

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
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const readAsync = async (folder: string = repository.folder): Promise<[RepositoryFolders, GitStatus]> => {
    const folders = await repositories.readAsync(folder);
    return [folders, await statuses.readAsync(folders)];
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

  test("never asks while no hook of the repository would run: unstaging is a person's to undo", async () => {
    await hookAsync("pre-commit");
    const write = new UnstageWriter(runner, hooks, ["a.txt"]);

    const [folders, status] = await readAsync();
    assert.equal(await write.requestAsync(folders, status, call), null);
  });

  test("may run on the status the change monitor vouches for, since its undo puts the index back", () => {
    assert.equal(new UnstageWriter(runner, hooks, ["a.txt"]).isVouchable, true);
  });

  test("asks an agent's unstage at low risk when a hook would run, with the paths and the hook", async () => {
    await hookAsync("post-index-change");
    const [folders, status] = await readAsync();

    assert.deepEqual(await new UnstageWriter(runner, hooks, ["a.txt", "dir/b\u001b.txt"]).requestAsync(folders, status, call), {
      action: "git.unstage",
      subject: folders.top,
      title: "Unstage 2 paths",
      details: [
        { label: "Files", kind: PermissionDetailKind.Code, value: "a.txt\ndir/b\ufffd.txt", isBare: true },
        { label: "Hooks that will run", kind: PermissionDetailKind.Text, value: "post-index-change" }
      ],
      risk: ToolRisk.Low,
      options: [PermissionOption.AllowOnce, PermissionOption.AllowAlways, PermissionOption.Deny],
      labels: { [PermissionOption.AllowAlways]: "Always allow in this repository" }
    });
  });

  test("asks an agent's unstage at low risk when the repository's hooks can't be read, saying so", async () => {
    const hook = path.join(repository.gitFolder, "hooks", "post-index-change");
    await symlink(hook, hook, "junction");
    const [folders, status] = await readAsync();
    const write = new UnstageWriter(runner, hooks, ["a.txt"]);

    const asked = await write.requestAsync(folders, status, call);
    assert.equal(asked?.risk, ToolRisk.Low);
    assert.deepEqual(asked?.details.at(-1), { label: "Hooks that will run", kind: PermissionDetailKind.Text, value: "Unknown: the hooks couldn't be read, so any of them may run" });
  });

  test("unstages from HEAD, keeping the worktree's change", async () => {
    await repository.writeAsync("a.txt", "changed\n");
    await repository.runGitAsync(["add", "a.txt"]);

    await new UnstageWriter(runner, hooks, ["a.txt"]).runAsync(...await readAsync());

    assert.equal(await stagedAsync(), " M a.txt\n");
  });

  test("unstages before the first commit by taking the file out of the index, also when the worktree changed it since", async () => {
    const empty = path.join(repository.root, "empty");
    await repository.runGitAsync(["init", "--quiet", empty]);
    await repository.writeAsync(path.join("..", "empty", "f.txt"), "staged\n");
    await repository.runGitAsync(["-C", empty, "add", "f.txt"]);
    await repository.writeAsync(path.join("..", "empty", "f.txt"), "edited\n");

    await new UnstageWriter(runner, hooks, ["f.txt"]).runAsync(...await readAsync(empty));

    assert.equal(await stagedAsync(empty), "?? f.txt\n");
  });

  test("unstages a file whose name isn't UTF-8 by its bytes, and refuses while another staged file is shown the same", async () => {
    await repository.stageQuotedAsync("a\\377b.txt", "odd\n");
    await repository.stageQuotedAsync("a\ufffdb.txt", "other\n");
    const listedAsync = async (): Promise<string> => await repository.runGitAsync(["-c", "core.quotePath=true", "diff", "--cached", "--name-only"]);

    await assert.rejects(new UnstageWriter(runner, hooks, ["a\ufffdb.txt"]).runAsync(...await readAsync()), (error: unknown) => error instanceof NameSharedException);
    const refused = await listedAsync();
    await repository.runGitAsync(["rm", "--cached", "--quiet", "a\ufffdb.txt"]);
    await new UnstageWriter(runner, hooks, ["a\ufffdb.txt"]).runAsync(...await readAsync());

    assert.deepEqual([refused, await listedAsync()], ['"a\\357\\277\\275b.txt"\n"a\\377b.txt"\n', ""]);
  });

  test.each([["g", "g"], ["g\\377", "g\ufffd"]])("changes no other row for any choice of rows where a file and a folder named %s replaced each other", async (quoted, shown) => {
    const cases: readonly (readonly [readonly (readonly [string, string])[], readonly (readonly [string, string])[], readonly string[]])[] = [
      [[["", "1"]], [["/a", "2"], ["/b", "3"]], ["Added /a", "Added /b", "Added /a, Added /b", "Deleted , Added /a, Added /b"]],
      [[["/a", "1"], ["/b", "2"]], [["", "3"]], ["Added ", "Added , Deleted /a", "Added , Deleted /b", "Added , Deleted /a, Deleted /b"]],
      [[["", "1"]], [["/a", "1"]], ["Renamed /a"]],
      [[["/a", "1"]], [["", "1"]], ["Renamed "]],
      [[["/a", "1"]], [[".b", "1"], ["", "2"]], ["Added ", "Added , Renamed .b"]]
    ];
    const indexAsync = async (files: readonly (readonly [string, string])[]): Promise<void> => {
      await repository.runGitAsync(["read-tree", "--empty"]);
      for (const [name, text] of files)
        await repository.stageQuotedAsync(`${quoted}${name}`, `The whole text of file ${text}.\n`);
    };
    const writes = new PartialWrites(repository, readAsync, t => t.index === FileState.Unmodified || t.index === FileState.Untracked ? null : `${t.index} ${t.path.replace(shown, "")}`,
      (paths, folders, status) => new UnstageWriter(runner, hooks, paths).runAsync(folders, status));
    for (const [committed, staged, taken] of cases) {
      await indexAsync(committed);
      await repository.runGitAsync(["commit", "--quiet", "--allow-empty", "--message", "Files"]);
      await indexAsync(staged);

      const seen = await writes.takenAsync();

      assert.deepEqual([...seen].sort(), [...taken].sort());
    }
  });

  test.each([
    ["a file", ["g"], ["g/a"], "Deleted g"], ["a folder", ["g/a"], ["g"], "Deleted g/a"], ["a renamed file's folder", ["g/a"], ["g"], "Renamed b"]
  ])("keeps a file git add -N marked in the place of %s, refusing to put that back", async (_, committed, marked, row) => {
    const placeAsync = async (files: readonly string[], text: string): Promise<void> => {
      await rm(path.join(repository.folder, "g"), { recursive: true, force: true });
      for (const file of files) {
        await mkdir(path.dirname(path.join(repository.folder, file)), { recursive: true });
        await repository.writeAsync(file, text);
      }
    };
    await placeAsync(committed, "The whole text of the first file.\n");
    await repository.runGitAsync(["add", "--all"]);
    await repository.runGitAsync(["commit", "--quiet", "--message", "Files"]);
    await placeAsync(marked, "Another text.\n");
    await repository.runGitAsync(["rm", "--cached", "-r", "--quiet", "g"]);
    if (row === "Renamed b")
      await repository.stageQuotedAsync("b", "The whole text of the first file.\n");
    await repository.runGitAsync(["add", "--intent-to-add", ...marked]);
    const rowOf = (entry: StatusEntry): string | null => entry.index === FileState.Unmodified || entry.index === FileState.Untracked ? null : `${entry.index} ${entry.path}`;
    const [folders, status] = await readAsync();

    const taken = await new PartialWrites(repository, readAsync, rowOf, (paths, at, read) => new UnstageWriter(runner, hooks, paths).runAsync(at, read)).takenAsync();
    await new UnstageWriter(runner, hooks, [...status.entries.filter(t => !Object.isNull(rowOf(t))).map(t => t.path), ...marked]).runAsync(folders, status);

    assert.deepEqual([status.entries.map(t => rowOf(t)).filter(t => !Object.isNull(t)), taken], [[row], []]);
    assert.equal(await repository.runGitAsync(["diff", "--cached", "--name-status", "--ita-visible-in-index"]), "");
  });

  test("keeps a file staged in the place of the one it puts back that the status lacks, staged after it was read or cut off with its end, and changes nothing", async () => {
    await repository.runGitAsync(["rm", "--cached", "--quiet", "a.txt"]);
    const read = await readAsync();
    await repository.stageQuotedAsync("a.txt/late", "late\n");
    const [folders, whole] = await readAsync();
    const cut = new GitStatus(whole.branch, whole.head, whole.upstream, whole.entries.filter(t => t.path === "a.txt"), true, whole.fingerprint, null, null);
    const before = await repository.runGitAsync(["ls-files", "--stage"]);

    for (const [at, status] of [read, [folders, cut]] as const)
      await assert.rejects(new UnstageWriter(runner, hooks, ["a.txt"]).runAsync(at, status), (error: unknown) => error instanceof FolderTakenException && error.message.includes(" named a.txt, "));

    assert.equal(await repository.runGitAsync(["ls-files", "--stage"]), before);
  });

  test("runs no git when the status it was asked from holds nothing staged, so a file staged since stays staged", async () => {
    const read = await readAsync();
    await repository.writeAsync("late.txt", "new\n");
    await repository.runGitAsync(["add", "late.txt"]);

    await new UnstageWriter(runner, hooks, [], true).runAsync(...read);

    assert.equal(await stagedAsync(), "A  late.txt\n");
  });

  test("fails with git's output when git can't read or change what is staged, and as unreadable when it is more than the module reads, changing nothing", async () => {
    await repository.writeAsync("a.txt", "changed\n");
    await repository.runGitAsync(["add", "a.txt"]);
    const scripted = new ScriptedRunnerFixture(supervisor.context);
    const read = await readAsync();

    scripted.truncating = "diff-index";
    await assert.rejects(new UnstageWriter(scripted, hooks, ["a.txt"]).runAsync(...read), (error: unknown) => error instanceof UnreadableOutputException
      && error.message === "git diff-index printed a list of staged changes that the module can't read.");
    scripted.truncating = null;
    scripted.failing = "diff-index";
    await assert.rejects(new UnstageWriter(scripted, hooks, ["a.txt"]).runAsync(...read), unavailable("diff-index"));
    scripted.failing = "--index-info";
    await assert.rejects(new UnstageWriter(scripted, hooks, ["a.txt"]).runAsync(...read), unavailable("update-index"));

    assert.equal(await repository.runGitAsync(["show", ":a.txt"]), "changed\n");
  });

  test("puts a conflicted file back to HEAD's, and leaves the index as it is for a file with nothing staged", async () => {
    const blob = (await repository.runGitAsync(["rev-parse", "HEAD:a.txt"])).trim();
    await repository.writeAsync("a.txt", "changed\n");
    const read = await readAsync();
    await repository.runGitAsync(["update-index", "--index-info"], `0 ${"0".repeat(blob.length)}\ta.txt\n${[1, 2, 3].map(t => `100644 ${blob} ${t}\ta.txt\n`).join("")}`);
    const conflicted = await stagedAsync();
    await new UnstageWriter(runner, hooks, ["a.txt"]).runAsync(...await readAsync());
    const unstaged = await stagedAsync();
    await writeFile(path.join(repository.gitFolder, "index.lock"), "");
    await new UnstageWriter(runner, hooks, ["a.txt"]).runAsync(...read);

    assert.deepEqual([conflicted, unstaged], ["UU a.txt\n", " M a.txt\n"]);
  });

  test("refuses a file the status doesn't list before anything runs, and takes a rename's old path and the whole repository", async () => {
    await repository.runGitAsync(["mv", "a.txt", "moved.txt"]);
    const [, status] = await readAsync();

    assert.throws(() => new UnstageWriter(runner, hooks, ["moved.txt", "missing.txt"]).refuse(status),
      (error: unknown) => error instanceof ChangeMissingException && error.message.includes(" nothing at missing.txt that"));
    for (const listed of ["moved.txt", "a.txt", "."])
      assert.doesNotThrow(() => new UnstageWriter(runner, hooks, [listed]).refuse(status));
  });
});
