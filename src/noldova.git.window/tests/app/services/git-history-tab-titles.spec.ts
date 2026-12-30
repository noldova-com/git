/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { describe, expect, it } from "vitest";

import { GitHistoryTabTitles } from "../../../src/app/services/git-history-tab-titles.ts";

describe("GitHistoryTabTitles", () => {
  const titlesOf = (...open: readonly string[]): readonly string[] => open.map(t => GitHistoryTabTitles.of(open).get(t) ?? "");

  it("names a tab for its folder alone while no other open tab's folder has that name", () => {
    expect(titlesOf("/work/shop", "/work/api")).toEqual(["Git: shop", "Git: api"]);
  });

  it("adds the parent folder's name to tabs of one name, and leaves the others short", () => {
    expect(titlesOf("/work/shop", "/home/shop/", "/work/api")).toEqual(["Git: shop (work)", "Git: shop (home)", "Git: api"]);
    expect(titlesOf("C:\\work\\shop", "C:/home/shop")).toEqual(["Git: shop (work)", "Git: shop (home)"]);
  });

  it("goes up to the nearest level that differs when the parents have the same name, a drive or the root included", () => {
    expect(titlesOf("/kim/code/shop", "/lee/code/shop")).toEqual(["Git: shop (kim)", "Git: shop (lee)"]);
    expect(titlesOf("C:\\code\\shop", "D:\\code\\shop")).toEqual(["Git: shop (C:)", "Git: shop (D:)"]);
    expect(titlesOf("/shop", "/work/shop")).toEqual(["Git: shop (/)", "Git: shop (work)"]);
  });

  it("takes every name from one level, so no two of three tabs get the same one", () => {
    expect(titlesOf("/p/a/shop", "/a/b/shop", "/q/b/shop")).toEqual(["Git: shop (p)", "Git: shop (a)", "Git: shop (q)"]);
  });

  it("adds the whole parent folder when no one level tells all the tabs apart", () => {
    expect(titlesOf("/x/a/shop", "/y/a/shop", "/x/b/shop")).toEqual(["Git: shop (/x/a)", "Git: shop (/y/a)", "Git: shop (/x/b)"]);
  });

  it("goes up a level when a place would read as a folder's own name, whatever the tabs' order, and keeps that folder's name short", () => {
    expect(titlesOf("/archive/shop (work)", "/kim/work/shop", "/lee/home/shop")).toEqual(["Git: shop (work)", "Git: shop (kim)", "Git: shop (lee)"]);
    expect(titlesOf("/work/shop", "/home/shop", "/archive/shop (work)")).toEqual(["Git: shop (/work)", "Git: shop (/home)", "Git: shop (work)"]);
  });

  it("skips the empty part a doubled separator leaves inside a path", () => {
    expect(titlesOf("/work//shop", "/home/shop")).toEqual(["Git: shop (work)", "Git: shop (home)"]);
    expect(titlesOf("C:\\code\\\\shop", "D:\\\\code\\shop")).toEqual(["Git: shop (C:)", "Git: shop (D:)"]);
    expect(titlesOf("//shop", "/work/shop")).toEqual(["Git: shop (/)", "Git: shop (work)"]);
  });

  it("counts names that differ only in letter case as the same where the system ignores it", () => {
    const ignoresCase: boolean = /Windows|Macintosh/u.test(navigator.userAgent);

    expect(titlesOf("/work/Shop", "/home/shop")).toEqual(ignoresCase ? ["Git: Shop (work)", "Git: shop (home)"] : ["Git: Shop", "Git: shop"]);
    expect(titlesOf("/kim/Code/shop", "/lee/code/shop")).toEqual(ignoresCase ? ["Git: shop (kim)", "Git: shop (lee)"] : ["Git: shop (Code)", "Git: shop (code)"]);
  });
});
