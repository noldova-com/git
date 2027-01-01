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

import { afterEach, beforeEach, describe, test } from "vitest";

import { OperationMark } from "../../src/services/operation-mark.ts";

describe("OperationMark", () => {
  let gitFolder: string;

  beforeEach(async () => {
    gitFolder = await mkdtemp(path.join(tmpdir(), "noldova-git-test-"));
  });

  afterEach(async () => {
    await rm(gitFolder, { recursive: true, force: true });
  });

  const writeAsync = async (file: string, text: string): Promise<void> => {
    await mkdir(path.dirname(path.join(gitFolder, file)), { recursive: true });
    await writeFile(path.join(gitFolder, file), text);
  };

  test.each(["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge/done", "rebase-apply/next", "sequencer/todo"])("tells each step of an operation from the one before, and from none: %s", async file => {
    const none = await OperationMark.readAsync(gitFolder);
    await writeAsync(file, "first\n");
    const first = await OperationMark.readAsync(gitFolder);
    const again = await OperationMark.readAsync(gitFolder);
    await writeAsync(file, "second\n");
    const second = await OperationMark.readAsync(gitFolder);
    await rm(path.join(gitFolder, file));
    await rm(path.join(gitFolder, path.dirname(file) === "." ? file : path.dirname(file)), { recursive: true, force: true });

    assert.deepEqual([new Set([none, first, second]).size, again, await OperationMark.readAsync(gitFolder)], [3, first, none]);
  });

  test.each(["MERGE_HEAD", "sequencer"])("fails for a state it can't read, rather than taking it for none: %s", async name => {
    if (name === "sequencer")
      await writeAsync(name, "no folder\n");
    else
      await mkdir(path.join(gitFolder, name));

    await assert.rejects(OperationMark.readAsync(gitFolder));
  });
});
