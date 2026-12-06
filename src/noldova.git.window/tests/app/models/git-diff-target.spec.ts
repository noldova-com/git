/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { describe, expect, it } from "vitest";

import { GitDiffTarget } from "../../../src/app/models/git-diff-target.ts";

describe("GitDiffTarget", () => {
  it("names one side of one file as a document instance and reads it back", () => {
    const target: GitDiffTarget = GitDiffTarget.fromInstance(new GitDiffTarget("C:\\Repos\\site", "src/app/a.ts", true).toInstance());

    expect([target.folder, target.path, target.staged]).toEqual(["C:\\Repos\\site", "src/app/a.ts", true]);
    expect(new GitDiffTarget("/work/site", "src/a.ts", false).toInstance()).not.toBe(new GitDiffTarget("/work/site", "src/a.ts", true).toInstance());
  });

  it("titles a change for the working tree and a staged change for the index, by the file's name", () => {
    expect([new GitDiffTarget("/work/site", "src/app/a.ts", false).title, new GitDiffTarget("/work/site", "README.md", true).title])
      .toEqual(["a.ts (Working Tree)", "README.md (Index)"]);
  });

  it("refuses an instance that isn't a target", () => {
    expect(() => GitDiffTarget.fromInstance(JSON.stringify({ folder: "/work/site", path: "a.ts" }))).toThrow();
  });
});
