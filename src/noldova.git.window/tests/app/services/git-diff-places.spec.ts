/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { TestBed } from "@angular/core/testing";
import { DiffPlace } from "@noldova/code.editor.diff.angular";
import { describe, expect, it } from "vitest";

import { GitDiffTarget } from "../../../src/app/models/git-diff-target.ts";
import { GitDiffTexts } from "../../../src/app/models/git-diff-texts.ts";
import { GitDiffPlaces } from "../../../src/app/services/git-diff-places.ts";

describe("GitDiffPlaces", () => {
  const texts: GitDiffTexts = GitDiffTexts.of("a", "b");
  const targetOf = (path: string, staged: boolean = false): GitDiffTarget => new GitDiffTarget("/repo", path, staged);
  const newPlace = (): DiffPlace => Object.create(DiffPlace.prototype);

  it("gives a file's place back while its texts are the same, apart for its staged and its unstaged diff", () => {
    const places: GitDiffPlaces = TestBed.inject(GitDiffPlaces);
    const [unstaged, staged]: readonly DiffPlace[] = [newPlace(), newPlace()];
    places.keep(targetOf("a.ts"), texts, unstaged ?? null);
    places.keep(targetOf("a.ts", true), texts, staged ?? null);

    expect(places.placeOf(targetOf("a.ts"), GitDiffTexts.of("a", "b"))).toBe(unstaged);
    expect(places.placeOf(targetOf("a.ts", true), texts)).toBe(staged);
    expect([places.placeOf(targetOf("a.ts"), GitDiffTexts.of("a", "c")), places.placeOf(targetOf("b.ts"), texts)]).toEqual([null, null]);
  });

  it("forgets a file's place once it is left at its start", () => {
    const places: GitDiffPlaces = TestBed.inject(GitDiffPlaces);
    places.keep(targetOf("a.ts"), texts, newPlace());
    places.keep(targetOf("a.ts"), texts, null);

    expect(places.placeOf(targetOf("a.ts"), texts)).toBeNull();
  });

  it("keeps the places of the 50 files left last", () => {
    const places: GitDiffPlaces = TestBed.inject(GitDiffPlaces);
    const keep = (index: number): void => places.keep(targetOf(`${index}.ts`), texts, newPlace());
    Array.from({ length: 50 }, (_, i) => i).forEach(keep);
    keep(0);
    keep(50);

    expect([0, 1, 2, 49, 50].map(t => Object.isNull(places.placeOf(targetOf(`${t}.ts`), texts)))).toEqual([false, true, false, false, false]);
  });
});
