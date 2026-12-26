/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "vitest";

import { TestFilesMissingException } from "../exceptions/test-files-missing.exception.ts";
import { TestFilesRepeatedException } from "../exceptions/test-files-repeated.exception.ts";
import { RootTestFiles } from "../models/root-test-files.ts";

describe("RootTestFiles", () => {
  const one = "scripts/tests/one.test.ts";
  const two = "src/noldova.git/tests/services/two.test.ts";
  const window = "src/noldova.git.window/";
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "root-test-files-"));
    for (const file of [one, two, "src/noldova.git/tests/fixtures/two.fixture.ts", `${window}tests/app/three.spec.ts`]) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(path.join(root, file), "");
    }
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("fails a whole or merged run that has no result for a test file of the root suite, and names it", async () => {
    await RootTestFiles.checkRanAsync(root, new Map([[one, 10], [two, 20]]));

    await assert.rejects(RootTestFiles.checkRanAsync(root, new Map([[one, 10]])),
      t => t instanceof TestFilesMissingException && t.message === `The run has no result for these root test files or window suites: ${two}.`);
  });

  it("fails a merge whose parts left out a root test file or a window suite, or ran one twice, and names it", async () => {
    await RootTestFiles.checkOnceAsync(root, [window], [two, one, window]);

    await assert.rejects(RootTestFiles.checkOnceAsync(root, [window], [one]),
      t => t instanceof TestFilesMissingException && t.message === `The run has no result for these root test files or window suites: ${window}, ${two}.`);
    await assert.rejects(RootTestFiles.checkOnceAsync(root, [window], [one, window, two, window, one]),
      t => t instanceof TestFilesRepeatedException && t.message === `More than one part ran these root test files or window suites: ${one}, ${window}.`);
  });
});
