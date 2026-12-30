/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import { describe, expect, it } from "vitest";

import { FailureCode, FileState, LineCounts } from "@noldova/git.protocol";

import { Gate } from "../../fixtures/gate.fixture.ts";
import { GitFixtures } from "../../fixtures/git-fixtures.fixture.ts";
import { GitViewFixture } from "../../fixtures/git-view.fixture.ts";
import { PageVisibility } from "../../fixtures/page-visibility.fixture.ts";
import { UnhandledRejections } from "../../fixtures/unhandled-rejections.fixture.ts";
import { Wait } from "../../fixtures/wait.fixture.ts";

describe("GitViewStateService's line counts", () => {
  const statusOf = (fingerprint: string, counts: LineCounts | null): JsonValue =>
    GitFixtures.status(["a.ts", "b.ts"].map(t => GitFixtures.entry(t, FileState.Unmodified, FileState.Modified, counts)), null, { fingerprint }).toJson();
  const isCounted = (params: unknown): boolean => !(Object.isObject(params) && "counted" in params && params.counted === false);

  // Renders the view, lets its first reads end, then answers git.status as the test says, counted or not.
  const renderAsync = async (answer: (counted: boolean) => Promise<JsonValue>): Promise<GitViewFixture> => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": statusOf("f1", null) });
    await Wait.until(() => view.requested("git.status").length === 2);
    await view.fixture.whenStable();
    view.context.answer("requestAsync", async (method: string, params: unknown) =>
      method === "git.status" ? await answer(isCounted(params)) : GitFixtures.answerFor(GitFixtures.watching, method));
    return view;
  };
  const counts = (view: GitViewFixture): readonly string[] => view.texts(".file .counts");
  const countedReads = (view: GitViewFixture): number => view.requested("git.status").filter(isCounted).length;

  it("shows the lists from an uncounted read, then the counts from a counted read, and keeps them over the next uncounted read until its counted one", async () => {
    let fingerprint: string = "f2";
    let held: Gate = Gate.closed();
    const view: GitViewFixture = await renderAsync(async counted => {
      if (!counted)
        return statusOf(fingerprint, null);
      await held.promise;
      return statusOf(fingerprint, new LineCounts(3, 1));
    });

    view.context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    await Wait.until(() => view.state.status()?.fingerprint === "f2" && countedReads(view) === 2);
    const before: readonly string[] = counts(view);
    held.open();
    await Wait.until(() => counts(view).length === 2);
    const shown: readonly string[] = counts(view);
    fingerprint = "f3";
    held = Gate.closed();
    view.context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    await Wait.until(() => view.state.status()?.fingerprint === "f3" && countedReads(view) === 3);
    const carried: readonly string[] = counts(view);
    held.open();
    await view.fixture.whenStable();

    expect(view.requested("git.status").slice(0, 2)).toEqual([{ folder: GitFixtures.folder, counted: false }, { folder: GitFixtures.folder }]);
    expect([before, shown, carried]).toEqual([[], ["+3−1", "+3−1"], ["+3−1", "+3−1"]]);
  });

  it("takes the counts for the shown status's own only while its fingerprint is the one they were read for", async () => {
    let fingerprint: string = "f2";
    let held: Gate = Gate.closed();
    held.open();
    const view: GitViewFixture = await renderAsync(async counted => {
      if (!counted)
        return statusOf(fingerprint, null);
      await held.promise;
      return statusOf(fingerprint, new LineCounts(3, 1));
    });
    const afterReadAsync = async (next: string): Promise<boolean> => {
      fingerprint = next;
      held = Gate.closed();
      await view.state.refreshAsync();
      const isCounted: boolean = view.state.isCounted();
      held.open();
      await Wait.until(() => view.state.isCounted());
      return isCounted;
    };

    expect([await afterReadAsync("f2"), await afterReadAsync("f2"), await afterReadAsync("f3"), await afterReadAsync("f3")]).toEqual([false, true, false, true]);
  });

  it("runs one counted read at a time, drops one a newer read began after, and then runs one more, for the last read asked for meanwhile", async () => {
    const held: Gate = Gate.closed();
    let reads: number = 1;
    const view: GitViewFixture = await renderAsync(async counted => {
      if (!counted)
        return statusOf(`f${++reads}`, null);
      if (countedReads(view) === 2)
        await held.promise;
      return statusOf(`f${reads}`, new LineCounts(countedReads(view), 0));
    });

    for (let change = 0; change < 3; change++) {
      view.context.raiseEvent("git.changed", { folder: GitFixtures.folder });
      await Wait.until(() => view.state.status()?.fingerprint === `f${change + 2}`);
    }
    const whileHeld: number = countedReads(view);
    held.open();
    await Wait.until(() => counts(view).length === 2);
    await view.fixture.whenStable();

    expect([whileHeld, countedReads(view), counts(view), view.state.status()?.fingerprint]).toEqual([2, 3, ["+3−0", "+3−0"], "f4"]);
  });

  it("reads the line counts of a status shown while the window is hidden once it shows, only for the last one", async () => {
    const page: PageVisibility = new PageVisibility();
    let reads: number = 1;
    const view: GitViewFixture = await renderAsync(async counted => counted ? statusOf(`f${reads}`, new LineCounts(reads, 0)) : statusOf(`f${++reads}`, null));

    page.set(false);
    await view.state.refreshAsync();
    await view.state.refreshAsync();
    await view.fixture.whenStable();
    const hidden: readonly unknown[] = [view.state.status()?.fingerprint, countedReads(view)];
    page.set(true);
    await Wait.until(() => counts(view).length === 2);
    const shown: readonly unknown[] = [countedReads(view), counts(view)];
    page.set(false);
    await view.state.refreshAsync();
    view.context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    page.set(true);
    await Wait.until(() => counts(view)[0] === "+5−0");
    await view.fixture.whenStable();

    expect([hidden, shown, countedReads(view), view.state.status()?.fingerprint]).toEqual([["f3", 1], [2, ["+3−0", "+3−0"]], 3, "f5"]);
  });

  it("reads no line counts for a view closed while the window is hidden", async () => {
    const page: PageVisibility = new PageVisibility();
    const view: GitViewFixture = await renderAsync(async () => statusOf("f2", null));

    page.set(false);
    await view.state.refreshAsync();
    view.fixture.destroy();
    page.set(true);
    await Wait.drainedAsync();

    expect(countedReads(view)).toBe(1);
  });

  it("keeps the uncounted lists, with no failure shown, when the counted read fails, and leaves an unexpected error unhandled", async () => {
    const broken: TypeError = new TypeError("broken");
    let failure: Error = GitFixtures.failure(FailureCode.TimedOut);
    const view: GitViewFixture = await renderAsync(async counted => {
      if (counted)
        throw failure;
      return statusOf("f2", null);
    });

    view.context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    await Wait.until(() => countedReads(view) === 2);
    await view.fixture.whenStable();
    const kept: readonly unknown[] = [view.state.status()?.fingerprint, view.state.failure(), view.all(".file").length, counts(view)];
    failure = broken;
    const rejection: Promise<unknown> = UnhandledRejections.nextAsync();
    view.context.raiseEvent("git.changed", { folder: GitFixtures.folder });

    expect([kept, await rejection]).toEqual([["f2", null, 2, []], broken]);
  });
});
