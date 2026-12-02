/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { describe, expect, it, onTestFinished } from "vitest";

import { GitWorkspaceColumn } from "../../../src/app/enums/git-workspace-column.ts";
import { GitWorkspaceSort } from "../../../src/app/models/git-workspace-sort.ts";
import { GitWorkspaceSorts } from "../../../src/app/services/git-workspace-sorts.ts";

describe("GitWorkspaceSorts", () => {
  const key: string = "git.workspaceSorts";
  const start = (kept: string | null): void => {
    onTestFinished(() => {
      localStorage.removeItem(key);
      GitWorkspaceSorts.restore();
    });
    localStorage.removeItem(key);
    if (!Object.isNull(kept))
      localStorage.setItem(key, kept);
    GitWorkspaceSorts.restore();
  };

  it("restores each page's order, dropping an entry of another shape or with a column this version doesn't have", () => {
    start(JSON.stringify([{ page: "open", column: "Sync", isDescending: true }, { page: "w1", column: "Branch", isDescending: false },
      { page: "w2", column: "Stars", isDescending: false }, { page: "", column: "Branch", isDescending: false }, 7, { page: "w3" }]));

    expect([...GitWorkspaceSorts.chosen()]).toEqual([["open", new GitWorkspaceSort(GitWorkspaceColumn.Sync, true)],
      ["w1", new GitWorkspaceSort(GitWorkspaceColumn.Branch, false)]]);
  });

  it("starts with no page's order when nothing is kept", () => {
    start(null);

    expect(GitWorkspaceSorts.chosen().size).toBe(0);
  });

  it("keeps a page's chosen order in storage, replacing its last one and keeping the other pages'", () => {
    start(JSON.stringify([{ page: "w1", column: "Branch", isDescending: false }]));

    GitWorkspaceSorts.choose("open", new GitWorkspaceSort(GitWorkspaceColumn.Fetched, false));
    GitWorkspaceSorts.choose("open", new GitWorkspaceSort(GitWorkspaceColumn.Fetched, true));
    const kept: string | null = localStorage.getItem(key);
    GitWorkspaceSorts.restore();

    expect([kept, [...GitWorkspaceSorts.chosen()]]).toEqual([
      "[{\"page\":\"w1\",\"column\":\"Branch\",\"isDescending\":false},{\"page\":\"open\",\"column\":\"Fetched\",\"isDescending\":true}]",
      [["w1", new GitWorkspaceSort(GitWorkspaceColumn.Branch, false)], ["open", new GitWorkspaceSort(GitWorkspaceColumn.Fetched, true)]]
    ]);
  });

  it("forgets a page's order, keeping the other pages', in storage too", () => {
    start(JSON.stringify([{ page: "w1", column: "Branch", isDescending: false }, { page: "open", column: "Sync", isDescending: true }]));

    GitWorkspaceSorts.clear("w1");
    GitWorkspaceSorts.clear("w9");

    expect([[...GitWorkspaceSorts.chosen().keys()], localStorage.getItem(key)]).toEqual([["open"], "[{\"page\":\"open\",\"column\":\"Sync\",\"isDescending\":true}]"]);
  });
});
