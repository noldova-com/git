/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal, type WritableSignal } from "@angular/core";
import { type IBackgroundRunner, SlicedRunner, TextDocument, TextEdit, TextRange, UndoHistory } from "@noldova/code.editor";
import { DocumentDiff, type LineChange } from "@noldova/code.editor.diff";
import { List } from "@noldova/context.collections";
import "@noldova/context.core";
import { describe, expect, it, onTestFinished } from "vitest";

import { GitDiffView } from "../../../src/app/models/git-diff-view.ts";
import { GitFailingRunner } from "../../fixtures/git-failing-runner.fixture.ts";

describe("GitDiffView", () => {
  const viewOf = (runner: IBackgroundRunner = new SlicedRunner(), canStage: WritableSignal<boolean> = signal(true)): GitDiffView => {
    const diff: DocumentDiff = new DocumentDiff(TextDocument.fromText("a\n b\nc"), TextDocument.fromText("A\nb\nc"), undefined, runner);
    onTestFinished(() => diff[Symbol.dispose]());
    return new GitDiffView(diff, new UndoHistory(diff.modified), false, canStage, true, signal(true), null);
  };
  const offered = (view: GitDiffView): number => view.actions().actionsOf().count();
  const actable = (view: GitDiffView): number => view.diff.changes.where(t => view.canAct(t)).count();
  const type = (view: GitDiffView): void => {
    view.diff.modified.apply(new List([new TextEdit(TextRange.of(0, 0, 0, 0), "x")]));
  };

  it.each<[string, ((view: GitDiffView) => void) | null]>([
    ["the first", null],
    ["one after an edit", type],
    ["one after the whitespace choice changed", t => {
      t.diff.showsWhitespaceChanges = true;
    }]
  ])("offers no action and takes none while a comparison runs, %s, and both once it is over", async (_, start) => {
    const view: GitDiffView = viewOf();
    if (!Object.isNull(start)) {
      await view.diff.settledAsync();
      start(view);
    }

    const during: readonly unknown[] = [offered(view), actable(view)];
    await view.diff.settledAsync();

    expect([during, offered(view), actable(view)]).toEqual([[0, 0], 2, 1]);
  });

  it("takes no action on a change of an earlier comparison", async () => {
    const view: GitDiffView = viewOf();
    await view.diff.settledAsync();
    const earlier: LineChange = view.diff.changes.get(0);
    view.diff.showsWhitespaceChanges = true;
    await view.diff.settledAsync();

    expect([view.canAct(earlier), view.canAct(view.diff.changes.get(0))]).toEqual([false, true]);
  });

  it("offers no action after a comparison that failed, until one succeeds", async () => {
    const runner: GitFailingRunner = new GitFailingRunner();
    const view: GitDiffView = viewOf(runner);
    await view.diff.settledAsync();
    runner.isFailing = true;
    type(view);
    await view.diff.settledAsync();
    const failed: readonly unknown[] = [view.diff.failed, view.diff.changes.any(), offered(view), actable(view)];
    runner.isFailing = false;
    type(view);
    await view.diff.settledAsync();

    expect([failed, offered(view)]).toEqual([[true, true, 0, 0], 2]);
  });

  it("gives other actions once staging is held, and the same ones as long as nothing about them changes", async () => {
    const canStage: WritableSignal<boolean> = signal(true);
    const view: GitDiffView = viewOf(new SlicedRunner(), canStage);
    await view.diff.settledAsync();
    const first: unknown = view.actions();
    const again: unknown = view.actions();
    canStage.set(false);

    expect([again === first, view.actions() === first, offered(view)]).toEqual([true, false, 1]);
  });
});
