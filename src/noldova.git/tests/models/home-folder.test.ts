/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { homedir } from "node:os";
import path from "node:path";

import { describe, test } from "vitest";

import { HomeFolder } from "../../src/models/home-folder.ts";
import { Resources } from "../../src/resources.ts";

describe("HomeFolder", () => {
  const root: string = path.parse(process.cwd()).root;
  const users: string = path.join(root, "Users");
  const me: string = path.join(users, "me");
  const home: HomeFolder = new HomeFolder(me, new Set(["Desktop", "Documents"]));

  test("counts the home folder itself, a folder above it and the file system's root as holding it, but no folder inside it or beside it", () => {
    const folders: string[] = [me, path.join(me, "."), users, root, path.join(me, "code"), path.join(users, "me2"), path.join(users, "other"),
      path.join(me, "..foo")];

    assert.deepEqual(folders.map(t => home.isWithin(t)), [true, true, true, true, false, false, false, false]);
  });

  test("protects only a protected name directly inside the home folder", () => {
    const folders: string[] = [path.join(me, "Desktop"), path.join(me, "Documents"), path.join(me, "Downloads"), path.join(me, "code", "Desktop"),
      path.join(users, "Desktop"), path.join(me, "Desktop", "site")];

    assert.deepEqual(folders.map(t => home.isProtected(t)), [true, true, false, false, false, false]);
  });

  test("says a folder that holds the home folder would ask for access only where the home folder has protected folders", () => {
    const open: HomeFolder = new HomeFolder(me, new Set());

    assert.deepEqual([home.asksForAccess(me), home.asksForAccess(root), home.asksForAccess(path.join(me, "code")), open.asksForAccess(me)],
      [true, true, false, false]);
  });

  test("takes the system's home folder and its platform's protected folders, macOS's eight and none elsewhere", () => {
    const system: HomeFolder = HomeFolder.ofSystem();

    assert.deepEqual([system.folder, system.protectedNames], [path.resolve(homedir()), Resources.homeProtectedFoldersOf(process.platform)]);
    assert.deepEqual([...Resources.homeProtectedFoldersOf("darwin")],
      ["Desktop", "Documents", "Downloads", "Library", "Movies", "Music", "Pictures", "Public"]);
    assert.deepEqual([Resources.homeProtectedFoldersOf("linux").size, Resources.homeProtectedFoldersOf("win32").size], [0, 0]);
  });
});
