/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal, type WritableSignal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { describe, expect, it } from "vitest";

import { GitLanguagesAhead } from "../../../src/app/services/git-languages-ahead.ts";
import { IdlePage } from "../../fixtures/idle-page.fixture.ts";

describe("GitLanguagesAhead", () => {
  it("prepares each language of the listed files once, in the list's order, and passes over files without one", async () => {
    const page: IdlePage = IdlePage.start();
    const ahead: GitLanguagesAhead = TestBed.inject(GitLanguagesAhead);

    ahead.prepare(["src/a.ts", "notes.cobol", "b.py", "src/c.ts"]);
    await page.untilPreparedAsync(2);
    ahead.prepare(["src/a.ts", "d.py", "e.json"]);
    await page.untilPreparedAsync(3);
    await page.beIdleAsync();

    expect([page.prepared, page.waiting]).toEqual([["typescript", "python", "json"], 0]);
  });

  it("starts a language only once the page is idle, and the next one only when the last is prepared and the page is idle again", async () => {
    const page: IdlePage = IdlePage.start(true);
    const ahead: GitLanguagesAhead = TestBed.inject(GitLanguagesAhead);
    const steps: string[] = [];

    ahead.prepare(["a.ts", "b.py"]);
    steps.push(page.prepared.join());
    await page.beIdleAsync();
    ahead.prepare(["c.json"]);
    await page.beIdleAsync();
    steps.push(page.prepared.join());
    await page.endAsync();
    steps.push(page.prepared.join());
    await page.beIdleAsync();
    steps.push(page.prepared.join());

    expect(steps).toEqual(["", "typescript", "typescript", "typescript,python"]);
  });

  it("goes on with a long list in the next idle moment when the time of one runs out", async () => {
    const page: IdlePage = IdlePage.start();
    const ahead: GitLanguagesAhead = TestBed.inject(GitLanguagesAhead);

    ahead.prepare(["a.cobol", "b.cobol", "c.cobol", "d.py"]);
    await page.beIdleAsync(2);
    const first: string = page.prepared.join();
    await page.beIdleAsync(2);

    expect([first, page.prepared]).toEqual(["", ["python"]]);
  });

  it("prepares no other language once the window part has ended", async () => {
    const page: IdlePage = IdlePage.start(true);
    TestBed.inject(GitLanguagesAhead).prepare(["a.ts", "b.py"]);
    await page.beIdleAsync();

    TestBed.resetTestingModule();
    await page.endAsync();
    await page.beIdleAsync();

    expect([page.prepared, page.waiting]).toEqual([["typescript"], 0]);
  });

  it("stops between two languages while a file opens, also when it opens just before the page is idle, and goes on once every one is open", async () => {
    const page: IdlePage = IdlePage.start(true);
    const ahead: GitLanguagesAhead = TestBed.inject(GitLanguagesAhead);
    const diff: WritableSignal<boolean> = signal(false);
    const conflict: WritableSignal<boolean> = signal(false);
    TestBed.runInInjectionContext(() => [diff, conflict].forEach(t => ahead.holdWhile(t)));
    const steps: string[] = [];

    ahead.prepare(["a.ts", "b.py", "c.json"]);
    await page.beIdleAsync();
    diff.set(true);
    TestBed.tick();
    await page.endAsync();
    await page.beIdleAsync();
    steps.push(page.prepared.join());
    diff.set(false);
    TestBed.tick();
    conflict.set(true);
    TestBed.tick();
    await page.beIdleAsync();
    steps.push(page.prepared.join());
    conflict.set(false);
    TestBed.tick();
    await page.beIdleAsync();
    steps.push(page.prepared.join());

    expect(steps).toEqual(["typescript", "typescript", "typescript,python"]);
  });
});
