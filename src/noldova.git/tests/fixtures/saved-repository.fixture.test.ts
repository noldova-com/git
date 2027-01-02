/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { cp, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, beforeEach, describe, test, vi } from "vitest";

import { CleanUps } from "./clean-ups.fixture.ts";
import { RepositoryFixture } from "./repository.fixture.ts";
import { SavedRepository } from "./saved-repository.fixture.ts";

vi.mock(import("node:fs/promises"), { spy: true });

describe("SavedRepository", () => {
  const cleanUps: CleanUps = new CleanUps();
  let repository: RepositoryFixture;

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync();
    cleanUps.add(() => repository.disposeAsync());
    vi.mocked(mkdtemp).mockClear();
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("puts the repository back as it was saved, and takes only its own copy away", async () => {
    const saved = await SavedRepository.createAsync(repository);
    const copy = vi.mocked(cp).mock.lastCall?.[1] ?? "";
    try {
      const before = await readdir(repository.root, { recursive: true });
      await repository.writeAsync("new.txt", "new\n");
      await rm(path.join(repository.folder, "a.txt"));

      await saved.restoreAsync();

      assert.deepEqual((await readdir(repository.root, { recursive: true })).sort(), before.sort());
    }
    finally {
      await saved.disposeAsync();
    }
    await assert.rejects(stat(copy), { code: "ENOENT" });
    await stat(repository.folder);
  });

  test("leaves no copy behind when saving fails, before the copy or during it, and throws what failed", async () => {
    const failure = new Error("The disk is full.");
    let begun = "";
    vi.mocked(cp).mockImplementationOnce(async (_from, to) => {
      begun = String(to);
      await writeFile(path.join(begun, "half.txt"), "half\n");
      throw failure;
    });

    await assert.rejects(SavedRepository.createAsync(repository), t => t === failure);
    await assert.rejects(stat(begun), { code: "ENOENT" });

    vi.mocked(mkdtemp).mockClear();
    await rm(repository.root, { recursive: true });
    await assert.rejects(SavedRepository.createAsync(repository), { code: "ENOENT" });
    assert.equal(vi.mocked(mkdtemp).mock.calls.length, 0);
  });
});
