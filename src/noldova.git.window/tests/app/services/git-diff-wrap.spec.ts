/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";

import { GitDiffWrap } from "../../../src/app/services/git-diff-wrap.ts";
import { OtherWindow } from "../../fixtures/other-window.fixture.ts";
import { Wait } from "../../fixtures/wait.fixture.ts";

describe("GitDiffWrap", () => {
  const key: string = "git.diffWrapsLines";
  const isOn = (): boolean => TestBed.inject(GitDiffWrap).isOn();

  beforeEach(() => localStorage.removeItem(key));
  afterEach(() => localStorage.removeItem(key));

  it("is off at first, turns on and off again, and keeps the choice after a restart", () => {
    const seen: boolean[] = [isOn()];
    for (let restart: number = 0; restart < 2; restart++) {
      TestBed.inject(GitDiffWrap).toggle();
      seen.push(isOn());
      TestBed.resetTestingModule();
      seen.push(isOn());
    }

    expect(seen).toEqual([false, true, true, false, false]);
  });

  it("follows the choice made in another window, until this one closes", async () => {
    const other: OtherWindow = new OtherWindow();
    onTestFinished(() => other.close());
    const wrap: GitDiffWrap = TestBed.inject(GitDiffWrap);

    other.keep(key, "[true]");
    await Wait.until(() => wrap.isOn());
    other.keep(key, "[false]");
    await Wait.until(() => !wrap.isOn());
    TestBed.resetTestingModule();
    const next: GitDiffWrap = TestBed.inject(GitDiffWrap);
    other.keep(key, "[true]");
    await Wait.until(() => next.isOn());

    expect(wrap.isOn()).toBe(false);
  });

  it("is off when what is kept isn't a choice", () => {
    localStorage.setItem(key, "[\"true\"]");

    expect(isOn()).toBe(false);
  });
});
