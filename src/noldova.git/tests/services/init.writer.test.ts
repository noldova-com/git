/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, realpath, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { FailureCode, GitCode, GitNames, UntrustedSource } from "@noldova/git.protocol";

import { AlreadyRepositoryException } from "../../src/exceptions/already-repository.exception.ts";
import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { UntrustedText } from "../../src/models/untrusted-text.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { InitWriter } from "../../src/services/init.writer.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { ScriptedRunnerFixture } from "../fixtures/scripted-runner.fixture.ts";

describe("InitWriter", () => {
  let template: RepositoryFixture;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let runner: ScriptedRunnerFixture;
  let repositories: RepositoryReader;
  let commands: string[];
  let folder: string;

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
    runner = new ScriptedRunnerFixture(supervisor.context);
    commands = [];
    runner.starting = command => commands.push(command);
    repositories = new RepositoryReader(runner, new GitVersionReader(runner));
    folder = path.join(repository.root, "fresh");
    await mkdir(folder);
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("starts a repository in a folder that holds files, leaving them as they are", async () => {
    await writeFile(path.join(folder, "notes.txt"), "mine\n");
    const writer = new InitWriter(runner, repositories, folder);

    await writer.runAsync();

    const folders = await repositories.readAsync(folder);
    assert.deepEqual([writer.method, writer.folder, folders.top], [GitNames.initMethod, path.resolve(folder), await realpath(folder)]);
    assert.equal(await repository.runGitAsync(["-C", folder, "status", "--porcelain=v1"]), "?? notes.txt\n");
    assert.ok(commands.some(t => t.startsWith("init --quiet -- ")));
  });

  test("refuses a folder already inside a repository, at its top or below it, before git init runs", async () => {
    const below = path.join(repository.folder, "below");
    await mkdir(below);

    for (const inside of [repository.folder, below])
      await assert.rejects(new InitWriter(runner, repositories, inside).runAsync(), (error: unknown) =>
        error instanceof AlreadyRepositoryException && error.code === FailureCode.Git && error.gitCode === GitCode.AlreadyRepository);

    assert.ok(!commands.some(t => t.startsWith("init ")));
  });

  test("passes on any other failure of the repository read, and fails with git's output as untrusted text when git init fails, scripted", async () => {
    await assert.rejects(new InitWriter(runner, { readAsync: () => Promise.reject(new Error("unread")) }, folder).runAsync(), { message: "unread" });
    runner.failing = "init --quiet";
    runner.failingErrors = "fatal: cannot mkdir\n";

    await assert.rejects(new InitWriter(runner, repositories, folder).runAsync(), (error: unknown): boolean => {
      assert.ok(error instanceof GitFailedException);
      assert.deepEqual([error.code, error.command, error.output], [FailureCode.Unavailable, "init", new UntrustedText("fatal: cannot mkdir\n", UntrustedSource.Repository)]);
      return true;
    });
  });
});
