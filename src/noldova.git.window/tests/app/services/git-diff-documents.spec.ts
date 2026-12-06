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
import { describe, expect, it } from "vitest";

import { GitDiffTarget } from "../../../src/app/models/git-diff-target.ts";
import { GitDiffDocuments } from "../../../src/app/services/git-diff-documents.ts";

describe("GitDiffDocuments", () => {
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
});
