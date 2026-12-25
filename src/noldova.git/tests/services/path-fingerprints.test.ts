/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, lstat, mkdir, mkdtemp, rename, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import "@noldova/context.core";
import { afterEach, beforeEach, describe, onTestFinished, test, vi } from "vitest";

import { Resources } from "../../src/resources.ts";
import { AppDatabases } from "../../src/services/app-databases.ts";
import { PathFingerprints } from "../../src/services/path-fingerprints.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { LinkedDatabase } from "../fixtures/linked-database.fixture.ts";

vi.mock(import("node:fs/promises"), { spy: true });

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
    const before = await PathFingerprints.readAsync(folder, ["a.txt", "same.txt", "one", "link", "gone.txt"], AppDatabases.none);

    await writeFile(path.join(folder, "a.txt"), "alpha 2\n");
    await unlink(path.join(folder, "link"));
    await symlink(path.join(folder, "two"), path.join(folder, "link"), "junction");
    await writeFile(path.join(folder, "gone.txt"), "");
    const changed = await PathFingerprints.changedAsync(folder, before, AppDatabases.none, new AbortController().signal);

    assert.deepEqual([before.get("gone.txt"), before.get("a.txt") === before.get("same.txt")], [null, false]);
    assert.deepEqual(changed, ["a.txt", "link", "gone.txt"]);
  });

  test("finds a path renamed by case alone as changed, where the file system keeps one name for both", async () => {
    await writeFile(path.join(folder, "a.txt"), "alpha\n");
    const before = await PathFingerprints.readAsync(folder, ["a.txt"], AppDatabases.none);

    await rename(path.join(folder, "a.txt"), path.join(folder, "A.txt"));

    assert.deepEqual(await PathFingerprints.changedAsync(folder, before, AppDatabases.none), ["a.txt"]);
  });

  test.skipIf(process.platform === "win32")("finds a file whose owner-execute bit changed as changed (not on Windows)", async () => {
    await writeFile(path.join(folder, "a.sh"), "echo\n");
    const before = await PathFingerprints.readAsync(folder, ["a.sh"], AppDatabases.none);

    await chmod(path.join(folder, "a.sh"), 0o755);

    assert.deepEqual(await PathFingerprints.changedAsync(folder, before, AppDatabases.none), ["a.sh"]);
  });

  test.skipIf(process.platform === "win32")("reads a pipe as unread, without opening it, and finds it changed even when nothing changed (not on Windows)", async () => {
    await promisify(execFile)("mkfifo", [path.join(folder, "pipe")]);

    const before = await PathFingerprints.readAsync(folder, ["pipe"], AppDatabases.none);

    assert.deepEqual([before.get("pipe"), await PathFingerprints.changedAsync(folder, before, AppDatabases.none)], [Resources.unreadFingerprint, ["pipe"]]);
  });

  test("reads an entry that is neither a file, a folder nor a link as unread on Windows too, by the entry's kind stood in, since Windows has no pipe in a folder", async context => {
    context.skip(process.platform !== "win32", "Elsewhere the test above makes a real pipe.");
    await writeFile(path.join(folder, "device"), "");
    const entry = await lstat(path.join(folder, "device"));
    vi.mocked(lstat).mockResolvedValueOnce(Object.assign(entry, { isFile: () => false }));

    const before = await PathFingerprints.readAsync(folder, ["device"], AppDatabases.none);

    assert.equal(before.get("device"), Resources.unreadFingerprint);
  });

  test.skipIf(process.platform === "win32")("reads a file it can't read as unread rather than failing, and finds it changed even once it reads again (not on Windows)", async () => {
    await writeFile(path.join(folder, "a.txt"), "alpha\n");
    await chmod(path.join(folder, "a.txt"), 0o000);
    let before: ReadonlyMap<string, string | null>;
    try {
      before = await PathFingerprints.readAsync(folder, ["a.txt"], AppDatabases.none);
    } finally {
      await chmod(path.join(folder, "a.txt"), 0o644);
    }

    assert.deepEqual([before.get("a.txt"), await PathFingerprints.changedAsync(folder, before, AppDatabases.none)], [Resources.unreadFingerprint, ["a.txt"]]);
  });

  test("fails with an error that isn't the file system's refusal, rather than noting the path unread", async () => {
    await writeFile(path.join(folder, "a.txt"), "alpha\n");
    const failure = new Error("Not the file system's");
    vi.mocked(lstat).mockRejectedValueOnce(failure);

    await assert.rejects(PathFingerprints.readAsync(folder, ["a.txt"], AppDatabases.none), failure);
  });

  test("reads every path as unread once the signal aborts, and stops a check of what changed with the abort", async () => {
    await writeFile(path.join(folder, "a.txt"), "alpha\n");
    const before = await PathFingerprints.readAsync(folder, ["a.txt", "gone.txt"], AppDatabases.none);
    const controller = new AbortController();
    controller.abort();

    const aborted = await PathFingerprints.readAsync(folder, ["a.txt", "gone.txt"], AppDatabases.none, controller.signal);

    assert.deepEqual([...aborted.values()], [Resources.unreadFingerprint, Resources.unreadFingerprint]);
    await assert.rejects(PathFingerprints.changedAsync(folder, before, AppDatabases.none, controller.signal), { name: "AbortError" });
  });

  test("reads one of the app's databases as unread, which counts as changed", async () => {
    const cleanUps = new CleanUps();
    onTestFinished(() => cleanUps.runAsync());
    const linked = await LinkedDatabase.createAsync("alpha\n", cleanUps);
    await linked.linkAsync(folder, "a.txt");
    await writeFile(path.join(folder, "b.txt"), "beta\n");

    const before = await PathFingerprints.readAsync(folder, ["a.txt", "b.txt"], linked.databases);

    assert.deepEqual([before.get("a.txt"), await PathFingerprints.changedAsync(folder, before, linked.databases)], [Resources.unreadFingerprint, ["a.txt"]]);
  });
});
