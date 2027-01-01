/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, test } from "vitest";

import { UntrustedSource } from "@noldova/git.protocol";

import { OperationLeftException } from "../../src/exceptions/operation-left.exception.ts";
import { LeftOperation } from "../../src/services/left-operation.ts";

describe("LeftOperation", () => {
  const output = { text: "Not committing merge; use 'git commit' to complete the merge.\n", source: UntrustedSource.Repository };
  let gitFolder: string;
  let mergeHead: string;

  beforeEach(async () => {
    gitFolder = await mkdtemp(path.join(tmpdir(), "noldova-git-test-"));
    mergeHead = path.join(gitFolder, "MERGE_HEAD");
  });

  afterEach(async () => {
    await rm(gitFolder, { recursive: true, force: true });
  });

  const requireNoneAsync = async (): Promise<unknown> => await LeftOperation.requireNoneAsync(gitFolder, "merge", output).then(() => null, (error: unknown) => error);

  test("passes when no operation is in progress", async () => {
    assert.equal(await requireNoneAsync(), null);
  });

  test("names the operation in progress with git's output, and leaves it as it is", async () => {
    await writeFile(mergeHead, "0123\n");

    const failure = await requireNoneAsync();

    assert.ok(failure instanceof OperationLeftException);
    assert.deepEqual([failure.message, failure.output, await readFile(mergeHead, "utf8")], ["The merge failed, and a merge is in progress. Continue or abort it yourself.", output, "0123\n"]);
  });

  test.each(["rebase-merge/head-name", "rebase-apply/head-name", "MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD"])("says that it can't tell when what is in progress can't be read: %s", async file => {
    await mkdir(path.join(gitFolder, file), { recursive: true });

    const failure = await requireNoneAsync();

    assert.ok(failure instanceof OperationLeftException);
    assert.equal(failure.message, "The merge failed. Couldn't check whether a merge, rebase, cherry-pick or revert is in progress. Refresh before you go on.");
  });
});
