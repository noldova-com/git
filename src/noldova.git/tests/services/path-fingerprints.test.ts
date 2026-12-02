/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import "@noldova/context.core";
import { afterEach, beforeEach, describe, test } from "vitest";

import { PathFingerprints } from "../../src/services/path-fingerprints.ts";

describe("PathFingerprints", () => {
  let folder: string;

  beforeEach(async () => {
    folder = await mkdtemp(path.join(tmpdir(), "path-fingerprints-"));
  });

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  test("tells a file's content, a link's target, a folder and an absent path apart, and finds the paths that changed since", async () => {
    await writeFile(path.join(folder, "a.txt"), "alpha\n");
    await writeFile(path.join(folder, "same.txt"), "same\n");
    await mkdir(path.join(folder, "one"));
    await mkdir(path.join(folder, "two"));
    await symlink(path.join(folder, "one"), path.join(folder, "link"), "junction");
    const before = await PathFingerprints.readAsync(folder, ["a.txt", "same.txt", "one", "link", "gone.txt"]);

    await writeFile(path.join(folder, "a.txt"), "alpha 2\n");
    await unlink(path.join(folder, "link"));
    await symlink(path.join(folder, "two"), path.join(folder, "link"), "junction");
    await writeFile(path.join(folder, "gone.txt"), "");
    const changed = await PathFingerprints.changedAsync(folder, before);

    assert.deepEqual([before.get("gone.txt"), before.get("one"), before.get("a.txt") === before.get("same.txt")], [null, "folder", false]);
    assert.deepEqual(changed, ["a.txt", "link", "gone.txt"]);
  });
});
