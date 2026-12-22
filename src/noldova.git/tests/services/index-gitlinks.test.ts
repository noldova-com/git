/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { IndexGitlinks } from "../../src/services/index-gitlinks.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopStorage } from "../fixtures/desktop-storage.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { ScriptedRunnerFixture } from "../fixtures/scripted-runner.fixture.ts";

describe("IndexGitlinks", () => {
  let template: RepositoryFixture;
  let storage: DesktopStorage;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;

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
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("finds a gitlink the index records with no .gitmodules entry, and none in an index of plain files", async () => {
    const gitlinks = new IndexGitlinks(new ProgramRunner(supervisor.context));
    const plain = await gitlinks.hasAsync(repository.folder);
    await repository.runGitAsync(["update-index", "--add", "--cacheinfo", `160000,${"a".repeat(40)},lib`]);

    assert.deepEqual([plain, await gitlinks.hasAsync(repository.folder)], [false, true]);
  });

  test("counts an index it can't list whole as holding a gitlink, when git fails or its listing is cut short", async () => {
    const runner = new ScriptedRunnerFixture(supervisor.context);
    const gitlinks = new IndexGitlinks(runner);
    runner.failing = "ls-files";
    const failed = await gitlinks.hasAsync(repository.folder);
    runner.failing = null;
    runner.truncating = "ls-files";

    assert.deepEqual([failed, await gitlinks.hasAsync(repository.folder)], [true, true]);
  });
});
