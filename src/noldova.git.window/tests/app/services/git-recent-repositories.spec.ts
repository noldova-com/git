/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { describe, expect, it, onTestFinished } from "vitest";

import { GitRecentRepositories } from "../../../src/app/services/git-recent-repositories.ts";

describe("GitRecentRepositories", () => {
  const key: string = "git.recentRepositories";
  const openedKey: string = "git.openedRepositories";
  const start = (kept: string | null, opened: string | null = null): void => {
    onTestFinished(() => {
      localStorage.removeItem(key);
      localStorage.removeItem(openedKey);
      GitRecentRepositories.restore();
    });
    localStorage.removeItem(key);
    localStorage.removeItem(openedKey);
    if (!Object.isNull(kept))
      localStorage.setItem(key, kept);
    if (!Object.isNull(opened))
      localStorage.setItem(openedKey, opened);
    GitRecentRepositories.restore();
  };

  it("restores the kept list's folders, newest first, and drops what isn't a folder", () => {
    start("[\"/work/b\", 7, null, \"/work/a\", {\"folder\": \"/work/c\"}]");

    expect(GitRecentRepositories.recent()).toEqual(["/work/b", "/work/a"]);
  });

  it("starts empty when nothing is kept", () => {
    start(null);

    expect([GitRecentRepositories.recent(), GitRecentRepositories.opened()]).toEqual([[], []]);
  });

  it("restores the opened set's folders, then the recent ones it doesn't hold, and drops what isn't a folder", () => {
    start("[\"/work/c\", \"/work/a\"]", "[\"/work/a\", 7, \"/work/b\"]");

    expect(GitRecentRepositories.opened()).toEqual(["/work/a", "/work/b", "/work/c"]);
  });

  it("keeps every remembered folder in the opened set, past twenty, first and once, in storage", () => {
    start(JSON.stringify(Array.from({ length: 20 }, (_, i) => `/work/${i}`)));

    GitRecentRepositories.remember("/work/new");
    GitRecentRepositories.remember("/work/3");
    const kept: readonly string[] = (localStorage.getItem(openedKey) ?? "").split(",");

    expect([GitRecentRepositories.opened().length, GitRecentRepositories.opened().slice(0, 2), GitRecentRepositories.opened().at(-1), kept.length,
      GitRecentRepositories.recent().length]).toEqual([21, ["/work/3", "/work/new"], "/work/19", 21, 20]);
  });

  it("puts a remembered folder first, once, and keeps the list in storage", () => {
    start("[\"/work/b\", \"/work/a\"]");

    GitRecentRepositories.remember("/work/c");
    GitRecentRepositories.remember("/work/a");

    expect([GitRecentRepositories.recent(), localStorage.getItem(key)]).toEqual([["/work/a", "/work/c", "/work/b"], "[\"/work/a\",\"/work/c\",\"/work/b\"]"]);
  });

  it("keeps the newest twenty, dropping the oldest", () => {
    start(JSON.stringify(Array.from({ length: 20 }, (_, i) => `/work/${i}`)));

    GitRecentRepositories.remember("/work/new");

    expect([GitRecentRepositories.recent().length, GitRecentRepositories.recent()[0], GitRecentRepositories.recent()[19], GitRecentRepositories.recent().includes("/work/19")])
      .toEqual([20, "/work/new", "/work/18", false]);
  });

  it("forgets the given folders, keeps the rest in order, and keeps the list in storage", () => {
    start("[\"/work/c\", \"/work/b\", \"/work/a\"]");

    GitRecentRepositories.forget(new Set(["/work/b", "/work/x"]));

    expect([GitRecentRepositories.recent(), localStorage.getItem(key), GitRecentRepositories.opened(), localStorage.getItem(openedKey)])
      .toEqual([["/work/c", "/work/a"], "[\"/work/c\",\"/work/a\"]", ["/work/c", "/work/a"], "[\"/work/c\",\"/work/a\"]"]);
  });

  it.each([
    ["/work/project", "project"],
    ["/work/project/", "project"],
    ["C:\\work\\project", "project"],
    ["/", "History"]
  ])("names the folder %j by %j", (folder, name) => {
    expect(GitRecentRepositories.nameOf(folder)).toBe(name);
  });
});
