/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, beforeEach, describe, test } from "vitest";

import { ContentMissingException } from "../../src/exceptions/content-missing.exception.ts";
import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { ProgramLimits } from "../../src/models/program-limits.ts";
import { Resources } from "../../src/resources.ts";
import { BlobReader } from "../../src/services/blob.reader.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";

describe("BlobReader", () => {
  const cleanUps: CleanUps = new CleanUps();
  let repository: RepositoryFixture;
  let reader: BlobReader;

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync();
    cleanUps.add(() => repository.disposeAsync());
    const supervisor = await DesktopFixture.createAsync(repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    reader = new BlobReader(new ProgramRunner(supervisor.context), new ProgramLimits(Resources.fileTextBytes, Resources.gitReadMilliseconds));
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("tells a blob that a partial clone left out from one that a damaged repository lost", async () => {
    const id = (await repository.runGitAsync(["hash-object", "-w", "--stdin"], "lost\n")).trim();
    assert.equal(await reader.readTextAsync(repository.folder, id), "lost\n");
    await rm(path.join(repository.gitFolder, "objects", id.slice(0, 2), id.slice(2)), { force: true });

    await assert.rejects(reader.readTextAsync(repository.folder, id), (error: unknown) => error instanceof GitFailedException);

    await repository.runGitAsync(["config", "core.repositoryFormatVersion", "1"]);
    const settings = path.join(repository.gitFolder, "config");
    const plain = await readFile(settings, "utf8");
    const failures: [string, boolean][] = [];
    const missing: readonly string[] = [
      ...["promisor = true", "promisor", "promisor = 01", "promisor = 1k", "partialCloneFilter = blob:none"].map(t => `[remote "origin"]\n\t${t}`),
      "[extensions]\n\tpartialClone = origin"
    ];
    const lost: readonly string[] = ["false", "No", "", "0", "00", "+0", "0x0"].map(t => `[remote "origin"]\n\tpromisor = ${t}`);
    for (const setting of [...missing, ...lost]) {
      await writeFile(settings, `${plain}${setting}\n`);
      await assert.rejects(reader.readTextAsync(repository.folder, id), (error: unknown) => {
        failures.push([setting, error instanceof ContentMissingException]);
        return error instanceof ContentMissingException || error instanceof GitFailedException;
      });
    }
    assert.deepEqual(failures.filter(t => t[1]).map(t => t[0]), missing);
  });
});
