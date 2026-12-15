/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { describe, expect, it, onTestFinished } from "vitest";

import { GitPart } from "../../../src/app/enums/git-part.ts";
import { GitViewOptions } from "../../../src/app/services/git-view-options.ts";

describe("GitViewOptions", () => {
  it("starts with the branch card shown and the AI features off", () => {
    expect([GitViewOptions.showsBranch(), GitViewOptions.showsAiFeatures()]).toEqual([true, false]);
  });

  it("takes an app's choices", () => {
    onTestFinished(() => {
      GitViewOptions.showsBranch.set(true);
      GitViewOptions.showsAiFeatures.set(false);
    });

    GitViewOptions.showsBranch.set(false);
    GitViewOptions.showsAiFeatures.set(true);

    expect([GitViewOptions.showsBranch(), GitViewOptions.showsAiFeatures()]).toEqual([false, true]);
  });

  it("offers the inline diff by default, or as the app chose, and keeps the choice it was fixed with until it's released", () => {
    onTestFinished(() => GitViewOptions.showsInlineDiff.set(true));
    const seen: boolean[] = [GitViewOptions.offersInlineDiff];

    GitViewOptions.showsInlineDiff.set(false);
    seen.push(GitViewOptions.offersInlineDiff);
    const release: () => void = GitViewOptions.fix();
    GitViewOptions.showsInlineDiff.set(true);
    seen.push(GitViewOptions.offersInlineDiff);
    release();
    seen.push(GitViewOptions.offersInlineDiff);

    expect(seen).toEqual([true, false, false, true]);
  });

  it("takes every part by default, and only the chosen ones once an app chooses, with History and the Commit view whenever the Repository view or Workspaces is taken, and History whenever the Commit view is", () => {
    onTestFinished(() => GitViewOptions.parts.set(null));
    const all: readonly GitPart[] = [GitPart.View, GitPart.History, GitPart.Commit, GitPart.Repository, GitPart.Workspaces];
    const taken = (parts: readonly GitPart[] | null): readonly GitPart[] => {
      GitViewOptions.parts.set(parts);
      return all.filter(t => GitViewOptions.takes(t));
    };

    expect([
      taken(null), taken([GitPart.View]), taken([GitPart.View, GitPart.History]), taken([GitPart.Commit]), taken([GitPart.View, GitPart.Repository]),
      taken([GitPart.Workspaces]), taken([])
    ]).toEqual([
      all, [GitPart.View], [GitPart.View, GitPart.History], [GitPart.History, GitPart.Commit], [GitPart.View, GitPart.History, GitPart.Commit, GitPart.Repository],
      [GitPart.History, GitPart.Commit, GitPart.Workspaces], []
    ]);
  });
});
