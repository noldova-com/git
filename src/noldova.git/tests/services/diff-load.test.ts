/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { rename } from "node:fs/promises";
import path from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { DiffScope, DiffScopeKind, FailureCode, GitCode } from "@noldova/git.protocol";

import { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { AppDatabases } from "../../src/services/app-databases.ts";
import { DiffReader } from "../../src/services/diff.reader.ts";
import { FileTextsReader } from "../../src/services/file-texts.reader.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopStorage } from "../fixtures/desktop-storage.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";

describe("DiffReader", () => {
  let template: RepositoryFixture;
  let storage: DesktopStorage;
  let repository: RepositoryFixture;
  let clone: string;
  let from: string;
  let to: string;
  let runner: ProgramRunner;
  let diffs: DiffReader;
  const cleanUps: CleanUps = new CleanUps();
  const missing = { code: FailureCode.Unavailable, gitCode: GitCode.ContentMissing };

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
    for (const name of ["one", "two", "three"]) {
      for (const file of ["b.txt", "c.txt"])
        await repository.writeAsync(file, `${file} ${name}\n`);
      await repository.runGitAsync(["add", "."]);
      await repository.runGitAsync(["commit", "--quiet", "-m", name]);
    }
    await repository.runGitAsync(["config", "uploadpack.allowFilter", "true"]);
    await repository.runGitAsync(["config", "uploadpack.allowAnySHA1InWant", "true"]);
    clone = path.join(repository.root, "clone");
    await repository.runGitAsync(["clone", "--quiet", "--no-local", "--filter=blob:none", repository.folder, clone]);
    from = (await repository.runGitAsync(["rev-parse", "HEAD~2"])).trim();
    to = (await repository.runGitAsync(["rev-parse", "HEAD~1"])).trim();
    const supervisor = DesktopFixture.createOn(storage, repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    runner = new ProgramRunner(supervisor.context);
    diffs = new DiffReader(runner);
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const folders = (): RepositoryFolders => new RepositoryFolders(clone, path.join(clone, ".git"), path.join(clone, ".git"));
  const missingCountAsync = async (): Promise<number> => {
    const listed = await repository.runGitAsync(["-C", clone, "rev-list", "--objects", "--missing=print", "HEAD"]);
    return listed.split("\n").filter(t => t.startsWith("?")).length;
  };

  test("loads only what the diff of one path needs, which reads then, and what the whole diff needs", async () => {
    const scope = new DiffScope(DiffScopeKind.Range, from, to);
    const before = await missingCountAsync();
    await assert.rejects(diffs.readAsync(clone, scope, ["b.txt"]), missing);
    const afterRead = await missingCountAsync();
    await diffs.loadAsync(clone, scope, ["b.txt"]);
    const afterOne = await missingCountAsync();
    const one = await diffs.readAsync(clone, scope, ["b.txt"]);
    await assert.rejects(diffs.readAsync(clone, scope, []), missing);
    await diffs.loadAsync(clone, scope, []);
    const all = await diffs.readAsync(clone, scope, []);

    assert.deepEqual([before, afterRead, afterOne, await missingCountAsync()], [4, 4, 2, 0]);
    assert.deepEqual([one.files.map(t => t.path), all.files.map(t => t.path)], [["b.txt"], ["b.txt", "c.txt"]]);
  });

  test.each<[string, DiffScopeKind, boolean]>([
    ["staged", DiffScopeKind.Staged, true],
    ["unstaged", DiffScopeKind.Worktree, false]
  ])("loads what the two sides of a %s file need", async (_, kind, isStaged) => {
    const texts = new FileTextsReader(runner, AppDatabases.none);
    await repository.runGitAsync(["-C", clone, "reset", "--quiet", "--soft", from]);
    if (!isStaged)
      await repository.runGitAsync(["-C", clone, "update-index", "--cacheinfo", `100644,${(await repository.runGitAsync(["rev-parse", `${to}:b.txt`])).trim()},b.txt`], "",
        { GIT_NO_LAZY_FETCH: "1" });
    await assert.rejects(texts.readAsync(folders(), "b.txt", isStaged), missing);
    await diffs.loadAsync(clone, new DiffScope(kind), ["b.txt"]);
    const read = await texts.readAsync(folders(), "b.txt", isStaged);

    assert.deepEqual([read.original, read.modified], [isStaged ? "b.txt one\n" : "b.txt two\n", "b.txt three\n"]);
  });

  test("tells why the remote can't be read, and loads once it can", async () => {
    const scope = new DiffScope(DiffScopeKind.Range, from, to);
    const away = path.join(repository.root, "away");
    await rename(repository.folder, away);
    await assert.rejects(diffs.loadAsync(clone, scope, []), { gitCode: GitCode.RepositoryNotFound });
    await rename(away, repository.folder);
    await diffs.loadAsync(clone, scope, []);

    assert.equal((await diffs.readAsync(clone, scope, [])).files.length, 2);
  });

  test.each<[string, GitCode | null]>([
    ["Host key verification failed.", GitCode.HostKeyUnknown],
    ["git@example.invalid: Permission denied (publickey).", GitCode.KeyRefused],
    ["ssh: Could not resolve hostname example.invalid: Name or service not known", GitCode.HostUnreachable],
    ["Something else went wrong.", null]
  ])("tells a load the remote's connection refused with %s", async (errors, gitCode) => {
    await repository.runGitAsync(["-C", clone, "remote", "set-url", "origin", "git@example.invalid:team/repo.git"]);
    await repository.runGitAsync(["-C", clone, "config", "core.sshCommand", `echo '${errors}' >&2; exit 255; :`]);

    await assert.rejects(diffs.loadAsync(clone, new DiffScope(DiffScopeKind.Range, from, to), []), { gitCode });
    assert.equal(await missingCountAsync(), 4);
  });
});
