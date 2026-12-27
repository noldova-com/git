/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { UntrustedSource } from "@noldova/git.protocol";

import { CommitMessageTooLongException } from "../../src/exceptions/commit-message-too-long.exception.ts";
import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { CommitMessageReader } from "../../src/services/commit-message.reader.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { ScriptedRunnerFixture } from "../fixtures/scripted-runner.fixture.ts";

describe("CommitMessageReader", () => {
  let template: RepositoryFixture;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let reader: CommitMessageReader;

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
    reader = new CommitMessageReader(new ProgramRunner(supervisor.context));
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("reads the whole message as written, with a subject of two lines and a body longer than 64 KiB", async () => {
    const message = `First line\nof the subject\n\n${"A line of the body.\n".repeat(4_000)}Last line`;
    await repository.writeAsync("message.txt", message);
    await repository.runGitAsync(["commit", "--quiet", "--allow-empty", "--file=message.txt"]);
    const id = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();

    const read = await reader.readAsync(repository.folder, id);

    assert.equal(read.id, id);
    assert.equal(read.message, message);
  });

  test("never gives a message that was cut at its limit, and fails with git's errors marked untrusted for a commit it can't find", async () => {
    const id = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();
    const runner = new ScriptedRunnerFixture(supervisor.context);
    runner.truncating = "log";

    await assert.rejects(new CommitMessageReader(runner).readAsync(repository.folder, id), CommitMessageTooLongException);
    await assert.rejects(reader.readAsync(repository.folder, "f".repeat(id.length)), (error: unknown) =>
      error instanceof GitFailedException && error.output?.source === UntrustedSource.Repository);
  });
});
