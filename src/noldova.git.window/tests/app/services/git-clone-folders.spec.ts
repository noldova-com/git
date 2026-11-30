/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { afterEach, describe, expect, it } from "vitest";

import { GitCloneFolders } from "../../../src/app/services/git-clone-folders.ts";

describe("GitCloneFolders", () => {
  afterEach(() => {
    localStorage.removeItem("git.cloneParent");
    GitCloneFolders.restore();
  });

  it("names the folder after the address's last part, without its .git, its trailing slashes or the spaces around it", () => {
    const urls: readonly string[] = ["https://github.com/team/site.git", "git@github.com:team/site.GIT", "https://dev.azure.com/org/project/_git/site",
      " https://host.example/team/site/ ", "C:\\work\\site", "git@host.example:site", ""];

    expect(urls.map(t => GitCloneFolders.nameOf(t))).toEqual(["site", "site", "site", "site", "site", "site", ""]);
  });

  it("refuses a name with a path character, a control character or spaces around it, and the names . and ..", () => {
    const names: readonly string[] = ["site", "my site", " site", "site ", "a/b", "a\\b", "a:b", "a*b", "a?b", "a\"b", "a<b", "a>b", "a|b", "a\u0001b", ".", "..", "..."];

    expect(names.map(t => GitCloneFolders.isName(t))).toEqual([true, true, false, false, false, false, false, false, false, false, false, false, false, false, false,
      false, true]);
  });

  it("takes a path as full when it starts at a root, a drive's root or a network share, and its folder's name as the part after the last separator", () => {
    const paths: readonly string[] = ["/work/site", "C:\\work\\site", "c:/work/site", "\\\\server\\share\\site", "work/site", "C:work", "site", "", "/work/site/", "C:\\", "/"];

    expect(paths.map(t => GitCloneFolders.isFull(t))).toEqual([true, true, true, true, false, false, false, false, true, true, true]);
    expect(paths.map(t => GitCloneFolders.leafOf(t))).toEqual(["site", "site", "site", "site", "site", "C:work", "site", "", "site", "C:", ""]);
  });

  it("joins the name to a POSIX, drive or network folder with its own separator, once", () => {
    const joined: readonly string[] = [["/work", "site"], ["/", "site"], ["C:\\work", "site"], ["C:\\", "site"], ["\\\\server\\share", "site"]]
      .map(([parent = "", name = ""]) => GitCloneFolders.join(parent, name));

    expect(joined).toEqual(["/work/site", "/site", "C:\\work\\site", "C:\\site", "\\\\server\\share\\site"]);
  });

  it("keeps the chosen folder in the window's storage for the next window, and restores none from a value that isn't a folder", () => {
    GitCloneFolders.remember("/work/clones");
    const kept: string | null = localStorage.getItem("git.cloneParent");
    GitCloneFolders.restore();
    const restored: string | null = GitCloneFolders.parent();
    localStorage.setItem("git.cloneParent", "[1]");
    GitCloneFolders.restore();

    expect([kept, restored, GitCloneFolders.parent()]).toEqual(["[\"/work/clones\"]", "/work/clones", null]);
  });
});
