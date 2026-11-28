/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { FailureCode, GitCommitPath, GitCommitPaths, UntrustedSource } from "@noldova/git.protocol";

import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { UnreadableOutputException } from "../../src/exceptions/unreadable-output.exception.ts";
import { CommitPathReader } from "../../src/services/commit-path.reader.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { ScriptedRunnerFixture } from "../fixtures/scripted-runner.fixture.ts";

describe("CommitPathReader", () => {
  let template: RepositoryFixture;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let reader: CommitPathReader;

  const idOfAsync = async (revision: string): Promise<string> => (await repository.runGitAsync(["rev-parse", revision])).trim();

  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
    await mkdir(path.join(template.folder, "src"));
    await template.writeAsync("src/Read Me.md", "read\n");
    await template.writeAsync("a.txt", "changed\n");
    await template.runGitAsync(["add", "."]);
    await template.runGitAsync(["commit", "--quiet", "-m", "Two"]);
    await mkdir(path.join(template.folder, "docs"));
    await template.runGitAsync(["mv", "src/Read Me.md", "docs/readme.md"]);
    await template.runGitAsync(["commit", "--quiet", "-m", "Move"]);
    await template.runGitAsync(["switch", "--quiet", "--create", "side"]);
    await template.writeAsync("side.txt", "side\n");
    await template.runGitAsync(["add", "side.txt"]);
    await template.runGitAsync(["commit", "--quiet", "-m", "Side"]);
    await template.runGitAsync(["commit", "--quiet", "--allow-empty", "-m", "Empty"]);
    await template.runGitAsync(["switch", "--quiet", "main"]);
    await template.runGitAsync(["merge", "--quiet", "--no-ff", "--no-edit", "side"]);
  });

  afterAll(async () => {
    await template.disposeAsync();
  });

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => repository.disposeAsync());
    supervisor = await DesktopFixture.createAsync(repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    reader = new CommitPathReader(new ProgramRunner(supervisor.context));
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("answers each commit's changed paths in the graph's order, a rename as both paths, a merge's from its first parent and none for an empty commit, a page at a time", async () => {
    const order = (await repository.runGitAsync(["log", "--all", "HEAD", "--date-order", "--format=%H"])).trim().split("\n");
    const expected = new Map([
      [await idOfAsync("main"), ["side.txt"]],
      [await idOfAsync("side"), []],
      [await idOfAsync("side~1"), ["side.txt"]],
      [await idOfAsync("main~1"), ["docs/readme.md", "src/Read Me.md"]],
      [await idOfAsync("main~2"), ["a.txt", "src/Read Me.md"]],
      [await idOfAsync("main~3"), ["a.txt"]]
    ]);
    const pathsOf = (id: string): string[] => expected.get(id) ?? ["missing"];

    assert.deepEqual(await reader.readAsync(repository.folder, 10, 0), new GitCommitPaths(order.map(id => new GitCommitPath(id, pathsOf(id)))));
    assert.deepEqual(await reader.readAsync(repository.folder, 2, 1), new GitCommitPaths(order.slice(1, 3).map(id => new GitCommitPath(id, pathsOf(id)))));
    assert.deepEqual(await reader.readAsync(repository.folder, 2, 6), new GitCommitPaths([]));
  });

  test("answers no commits for an empty repository and for an unborn HEAD beside other branches", async () => {
    const empty = path.join(repository.root, "empty");
    await repository.runGitAsync(["init", "--quiet", empty]);
    await repository.runGitAsync(["switch", "--quiet", "--orphan", "fresh"]);

    assert.deepEqual([await reader.readAsync(empty, 10, 0), await reader.readAsync(repository.folder, 10, 0)], [new GitCommitPaths([]), new GitCommitPaths([])]);
  });

  test("fails with git's errors marked untrusted outside a repository and when either read fails", async () => {
    const outside = path.join(repository.root, "outside");
    await mkdir(outside);
    const runner = new ScriptedRunnerFixture(supervisor.context);
    const scripted = new CommitPathReader(runner);
    const isFailure = (error: unknown): boolean => error instanceof GitFailedException && error.code === FailureCode.Unavailable && error.command === "log"
      && error.output?.source === UntrustedSource.Repository;

    await assert.rejects(reader.readAsync(outside, 10, 0), isFailure);
    runner.failing = "--date-order";
    runner.failingCode = 128;
    await assert.rejects(scripted.readAsync(repository.folder, 10, 0), isFailure);
    runner.failing = "--stdin";
    await assert.rejects(scripted.readAsync(repository.folder, 10, 0), isFailure);
  });

  test("refuses cut or unreadable output and a listed id that isn't one, and reads no paths when git lists no commits", async () => {
    const runner = new ScriptedRunnerFixture(supervisor.context);
    const scripted = new CommitPathReader(runner);
    const started: string[] = [];
    runner.starting = command => started.push(command);
    const id = await idOfAsync("main");
    const other = await idOfAsync("side");

    runner.truncating = "--date-order";
    await assert.rejects(scripted.readAsync(repository.folder, 1, 0), UnreadableOutputException);
    runner.truncating = "--stdin";
    await assert.rejects(scripted.readAsync(repository.folder, 1, 0), UnreadableOutputException);
    runner.truncating = null;
    for (const output of [`${id}`, `${other}\0`, `${id}\0extra\0`]) {
      runner.answering = ["--stdin", output];
      await assert.rejects(scripted.readAsync(repository.folder, 1, 0), UnreadableOutputException);
    }
    runner.answering = ["--date-order", "abc\n"];
    await assert.rejects(scripted.readAsync(repository.folder, 10, 0), UnreadableOutputException);
    runner.answering = ["--date-order", "\n"];
    started.length = 0;
    assert.deepEqual([await scripted.readAsync(repository.folder, 10, 0), started.length], [new GitCommitPaths([]), 1]);
  });

  test("leaves out only the paths the protocol refuses, keeping the rest exactly as git wrote them, in a commit made from a tree git can't check out everywhere", async () => {
    const blob = (await repository.runGitAsync(["hash-object", "-w", "--stdin"], "odd" + "\n")).trim();
    const odd = `quote" tab\t new\nline.txt`;
    const names = ["a\\..", "c:notes.txt", ":memo", odd];
    const tree = (await repository.runGitAsync(["mktree", "-z"], names.map(t => `100644 blob ${blob}\t${t}\0`).join(""))).trim();
    const id = (await repository.runGitAsync(["commit-tree", "-m", "Odd paths", tree])).trim();
    await repository.runGitAsync(["update-ref", "refs/heads/odd", id]);

    const answer = await reader.readAsync(repository.folder, 10, 0);

    assert.deepEqual(answer.commits.find(t => t.id === id), new GitCommitPath(id, [odd]));
    assert.equal(answer.commits.length, 7);
  });

  test("keeps a commit's first 10000 paths, and none when git lists none for the last commit", async () => {
    const runner = new ScriptedRunnerFixture(supervisor.context);
    const scripted = new CommitPathReader(runner);
    const id = await idOfAsync("main");
    const paths = Array.from({ length: 10_001 }, (_, index) => `file-${index}.txt`);

    runner.answering = ["--stdin", `${id}\0\n${paths.join("\0")}\0`];
    assert.deepEqual(await scripted.readAsync(repository.folder, 1, 0), new GitCommitPaths([new GitCommitPath(id, paths.slice(0, 10_000))]));
    runner.answering = ["--stdin", `${id}\0`];
    assert.deepEqual(await scripted.readAsync(repository.folder, 1, 0), new GitCommitPaths([new GitCommitPath(id, [])]));
  });
});
