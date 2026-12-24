/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, test } from "vitest";

import { ContentMark } from "../../src/models/content-mark.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";

describe("ContentMark", () => {
  const cleanUps: CleanUps = new CleanUps();
  let folder: string;

  beforeEach(async () => {
    folder = await realpath(await mkdtemp(path.join(tmpdir(), "git-content-mark-")));
    cleanUps.add(() => rm(folder, { recursive: true, force: true }));
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("is the first 16 digits of the content's SHA-256", () => {
    assert.deepEqual([ContentMark.ofBytes(Buffer.from("abc")), ContentMark.ofBytes(Buffer.alloc(0))], ["ba7816bf8f01cfea", "e3b0c44298fc1c14"]);
  });

  test("gives a file the mark its bytes have, also one longer than a single read", async () => {
    const file = path.join(folder, "a.txt");
    for (const content of [Buffer.alloc(0), Buffer.from("abc"), Buffer.alloc(200_000, "line\n")]) {
      await writeFile(file, content);

      assert.equal(await ContentMark.ofFileAsync(file), ContentMark.ofBytes(content), String(content.length));
    }
  });

  test("gives a folder none, and fails for a file that is gone", async () => {
    assert.equal(await ContentMark.ofFileAsync(folder), null);
    await assert.rejects(ContentMark.ofFileAsync(path.join(folder, "gone.txt")), { code: "ENOENT" });
  });
});
