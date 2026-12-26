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
import { describe, it } from "vitest";

import { TestFilesMissingException } from "../exceptions/test-files-missing.exception.ts";
import { RootTestFiles } from "../models/root-test-files.ts";

describe("RootTestFiles", () => {
  it("fails a whole or merged run that has no result for a test file of the root suite, and names it", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "root-test-files-"));
    try {
      for (const file of ["scripts/tests/one.test.ts", "src/noldova.git/tests/services/two.test.ts", "src/noldova.git/tests/fixtures/two.fixture.ts", "src/noldova.git.window/tests/app/three.spec.ts"]) {
        await mkdir(path.dirname(path.join(root, file)), { recursive: true });
        await writeFile(path.join(root, file), "");
      }
      const ran = new Map([["scripts/tests/one.test.ts", 10], ["src/noldova.git/tests/services/two.test.ts", 20]]);

      await RootTestFiles.checkRanAsync(root, ran);
      ran.delete("src/noldova.git/tests/services/two.test.ts");
      await assert.rejects(RootTestFiles.checkRanAsync(root, ran),
        t => t instanceof TestFilesMissingException && t.message === "The run has no result for these test files of the root suite: src/noldova.git/tests/services/two.test.ts.");
    }
    finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
