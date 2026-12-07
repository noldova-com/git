/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { signal } from "@angular/core";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { afterEach, describe, expect, it } from "vitest";

import { GitDiffTarget } from "../../../src/app/models/git-diff-target.ts";
import { GitDiffDocuments } from "../../../src/app/services/git-diff-documents.ts";
import { GitFolder } from "../../../src/app/services/git-folder.ts";

describe("GitDiffDocuments", () => {
  afterEach(() => {
    GitFolder.expectNoDocument();
  });

  it("opens one diff document per file and side, as a preview titled for its side, asking first whether it is open already", () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    context.allow("openDocument");
    context.answer("documentGroupOf", () => signal(null));
    const change: GitDiffTarget = new GitDiffTarget("/work/site", "src/a.ts", false);
    const staged: GitDiffTarget = new GitDiffTarget("/work/site", "src/a.ts", true);

    GitDiffDocuments.open(context, change);
    GitDiffDocuments.open(context, staged);

    expect(context.callsOf("openDocument")).toEqual([
      ["git.diffDocument", change.toInstance(), "a.ts (Working Tree)", { preview: true }],
      ["git.diffDocument", staged.toInstance(), "a.ts (Index)", { preview: true }]
    ]);
    expect(context.callsOf("documentGroupOf")).toEqual([["git.diffDocument", change.toInstance()], ["git.diffDocument", staged.toInstance()]]);
  });

  it("expects no document once the open throws, and passes the error on", () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    context.answer("documentGroupOf", () => signal(null));
    context.answer("openDocument", () => {
      throw new Error("The title is blank.");
    });

    expect(() => GitDiffDocuments.open(context, new GitDiffTarget("/work/site", "src/a.ts", false))).toThrow("The title is blank.");
    expect(GitFolder.isOpening()).toBe(false);
  });

  it("keeps expecting the diff another open is bringing when an open of a document already shown throws", () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    context.answer("documentGroupOf", () => signal("group-1"));
    context.answer("openDocument", () => {
      throw new Error("The title is blank.");
    });
    GitFolder.expectDocument();

    expect(() => GitDiffDocuments.open(context, new GitDiffTarget("/work/site", "src/a.ts", false))).toThrow("The title is blank.");
    expect(GitFolder.isOpening()).toBe(true);
  });
});
