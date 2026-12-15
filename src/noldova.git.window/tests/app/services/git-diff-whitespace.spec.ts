/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { TestBed } from "@angular/core/testing";
import { DiffEditorRegistries, DiffEditorSettings } from "@noldova/code.editor.diff.angular";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { GitDiffWhitespace } from "../../../src/app/services/git-diff-whitespace.ts";

describe("GitDiffWhitespace", () => {
  const key: string = "git.diffShowsWhitespace";
  const shown = (): readonly boolean[] => [TestBed.inject(GitDiffWhitespace).isShown(),
    TestBed.inject(DiffEditorRegistries).registries.settings.get(DiffEditorSettings.showWhitespaceChanges)];

  beforeEach(() => localStorage.removeItem(key));
  afterEach(() => localStorage.removeItem(key));

  it("leaves whitespace changes out at first, and turns the diffs' setting on and off again", () => {
    const first: readonly boolean[] = shown();
    TestBed.inject(GitDiffWhitespace).toggle();
    const on: readonly boolean[] = shown();
    TestBed.inject(GitDiffWhitespace).toggle();

    expect([first, on, shown()]).toEqual([[false, false], [true, true], [false, false]]);
  });

  it("keeps the choice after a restart", () => {
    TestBed.inject(GitDiffWhitespace).toggle();
    TestBed.resetTestingModule();
    const restarted: readonly boolean[] = shown();
    TestBed.inject(GitDiffWhitespace).toggle();
    TestBed.resetTestingModule();

    expect([restarted, shown()]).toEqual([[true, true], [false, false]]);
  });

  it("leaves them out when what is kept isn't a choice", () => {
    localStorage.setItem(key, "[\"true\"]");

    expect(shown()).toEqual([false, false]);
  });
});
