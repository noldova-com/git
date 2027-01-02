/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import "@noldova/context.core";
import { afterEach, beforeEach, describe, test } from "vitest";

import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { PushDestinationReader } from "../../src/services/push-destination.reader.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";

describe("PushDestinationReader", () => {
  const cleanUps = new CleanUps();
  let repository: RepositoryFixture;
  let reader: PushDestinationReader;

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync();
    cleanUps.add(() => repository.disposeAsync());
    const supervisor = await DesktopFixture.createAsync(repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    reader = new PushDestinationReader(new ProgramRunner(supervisor.context));
    await repository.runGitAsync(["remote", "add", "origin", "https://person:hidden@example.com/team/one.git"]);
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const readAsync = async (): Promise<string> => (await reader.readAsync(repository.folder, "origin")).id;

  test("gives the same mark for the same addresses, without the address or its password, and another one for each change of where a push goes", async () => {
    const marks: string[] = [await readAsync()];
    const again: string = await readAsync();
    for (const change of [
      ["remote", "set-url", "--push", "origin", "https://example.com/team/two.git"], ["remote", "set-url", "--push", "--add", "origin", "https://example.com/team/three.git"],
      ["config", "url.https://mirror.example.com/.insteadOf", "https://example.com/"]
    ]) {
      await repository.runGitAsync(change);
      marks.push(await readAsync());
    }

    assert.equal(again, marks[0]);
    assert.equal(new Set(marks).size, 4);
    assert.ok(marks.every(t => /^[0-9a-f]{64}$/u.test(t)));
  });

  test("shows each address a push goes to by its host and path, and one without a host by nothing", async () => {
    await repository.runGitAsync(["remote", "set-url", "--push", "origin", "https://person:hidden@example.com:8443/team/two.git"]);
    await repository.runGitAsync(["remote", "set-url", "--push", "--add", "origin", repository.folder]);

    assert.deepEqual((await reader.readAsync(repository.folder, "origin")).places, ["example.com:8443/team/two", ""]);
  });

  test("tells two remotes with the same address apart, and fails for one that isn't there", async () => {
    await repository.runGitAsync(["remote", "add", "copy", "https://person:hidden@example.com/team/one.git"]);

    assert.notEqual((await reader.readAsync(repository.folder, "copy")).id, await readAsync());
    await assert.rejects(reader.readAsync(repository.folder, "gone"), (error: unknown) => error instanceof GitFailedException);
  });
});
