/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { beforeEach, describe, expect, it, onTestFinished } from "vitest";

import { GitCommitDrafts } from "../../../src/app/services/git-commit-drafts.ts";

describe("GitCommitDrafts", () => {
  const key: string = "git.commitDrafts";

  beforeEach(() => {
    localStorage.removeItem(key);
    onTestFinished(() => localStorage.removeItem(key));
  });

  it("keeps a message for each folder, however its path ends, until it is forgotten or blank, and none without a folder", () => {
    GitCommitDrafts.keep("/work/one", "First");
    GitCommitDrafts.keep("/work/two", "Second");
    GitCommitDrafts.keep("/work/one/", "First again");
    GitCommitDrafts.keep(null, "Nowhere");
    const kept: readonly string[] = ["/work/one", "/work/two", "/work/three", null].map(t => GitCommitDrafts.messageOf(t));
    GitCommitDrafts.forget("/work/one");
    GitCommitDrafts.keep("/work/two", "  \n");

    expect([kept, ["/work/one", "/work/two"].map(t => GitCommitDrafts.messageOf(t)), localStorage.getItem(key)])
      .toEqual([["First again", "Second", "", ""], ["", ""], "[]"]);
  });

  it("keeps a message for each of two folders whose paths differ only in letter case or by a backslash, except on Windows, where each pair is one folder", () => {
    const pairs: readonly (readonly string[])[] = [["/work/Project", "/work/project"], ["/work/a\\b", "/work/a/b"]];
    const keptOf = (folders: readonly string[]): readonly string[] => folders.map(t => GitCommitDrafts.messageOf(t));
    pairs.flat().forEach(t => GitCommitDrafts.keep(t, `For ${t}`));
    const kept: readonly (readonly string[])[] = pairs.map(keptOf);
    pairs.forEach(t => GitCommitDrafts.forget(t[1] ?? null));

    const isWindows: boolean = /Windows/u.test(navigator.userAgent);
    expect([kept, pairs.map(keptOf)]).toEqual([
      pairs.map(t => t.map(u => `For ${isWindows ? t[1] : u}`)),
      pairs.map(t => t.map((u, i) => isWindows || i === 1 ? "" : `For ${u}`))
    ]);
  });

  it("keeps the oldest message too, however many folders have one", () => {
    for (let i = 0; i <= 100; i++)
      GitCommitDrafts.keep(`/work/${i}`, `Message ${i}`);

    expect([0, 100].map(t => GitCommitDrafts.messageOf(`/work/${t}`))).toEqual(["Message 0", "Message 100"]);
  });

  it("reads past what isn't a kept message", () => {
    localStorage.setItem(key, JSON.stringify([7, null, ["/work/one"], { folder: "/work/one" }, { folder: 1, message: "One" }, { folder: "/work/one", message: "Kept" }]));

    expect(GitCommitDrafts.messageOf("/work/one")).toBe("Kept");
  });
});
