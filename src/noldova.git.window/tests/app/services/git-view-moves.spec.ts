/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import { NotificationHandle } from "@noldova/desktop.window";
import { describe, expect, it } from "vitest";

import { FailureCode, FileState, type GitStatus } from "@noldova/git.protocol";

import { Gate } from "../../fixtures/gate.fixture.ts";
import { GitFixtures } from "../../fixtures/git-fixtures.fixture.ts";
import { GitViewFixture } from "../../fixtures/git-view.fixture.ts";
import { Wait } from "../../fixtures/wait.fixture.ts";

describe("GitViewStateService's stage and unstage", () => {
  const before: JsonValue = GitFixtures.status([
    GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified),
    GitFixtures.entry("b.ts", FileState.Modified, FileState.Unmodified)
  ]).toJson();
  const statesOf = (status: GitStatus | null): readonly unknown[] => status?.entries.map(t => [t.path, t.index, t.worktree]) ?? [];
  const groupCounts = (view: GitViewFixture): readonly number[] => view.state.groups().map(t => t.rows.length);

  it("moves the rows at once while the write runs, reads nothing for the write's own changes, and then shows the status read after it", async () => {
    const held: Gate = Gate.closed();
    let status: JsonValue = before;
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": () => status, "git.stage": null });
    view.context.answer("requestAsync", async (method: string) => {
      if (method === "git.stage")
        await held.promise;
      return GitFixtures.answerFor({ ...GitFixtures.watching, "git.status": status, "git.stage": null }, method);
    });
    await Wait.until(() => view.requested("git.status").length === 2);
    const reads: number = view.uncountedReads();

    const staging: Promise<boolean> = view.state.stageAsync(["a.ts"]);
    const moved: readonly unknown[] = statesOf(view.state.status());
    view.context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    const duringWrite: number = view.uncountedReads();
    status = GitFixtures.status([GitFixtures.entry("a.ts", FileState.Modified, FileState.Unmodified), GitFixtures.entry("b.ts", FileState.Modified, FileState.Unmodified)],
      null, { fingerprint: "f2" }).toJson();
    held.open();

    expect([await staging, moved, duringWrite - reads]).toEqual([true, [["a.ts", FileState.Modified, FileState.Unmodified], ["b.ts", FileState.Modified, FileState.Unmodified]], 0]);
    expect([view.uncountedReads() - reads, view.state.status()?.fingerprint, groupCounts(view)]).toEqual([1, "f2", [2]]);
  });

  it("puts the moved rows back before it shows the write's failure, and leaves rows a write isn't moving alone", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": before, "git.unstage": GitFixtures.failure(FailureCode.Refused) });
    await Wait.until(() => view.requested("git.status").length === 2);
    const shown: GitStatus | null = view.state.status();
    let atNotice: GitStatus | null = null;
    view.context.answer("postNotificationAsync", async () => {
      atNotice = view.state.status();
      return await Promise.resolve(new NotificationHandle("n1", () => undefined));
    });

    const unstaging: Promise<boolean> = view.state.unstageAsync(["b.ts"]);
    const moved: readonly unknown[] = statesOf(view.state.status());

    expect([await unstaging, moved, atNotice === shown]).toEqual([false, [["a.ts", FileState.Unmodified, FileState.Modified], ["b.ts", FileState.Unmodified, FileState.Modified]], true]);
    expect(view.context.callsOf("postNotificationAsync")).toHaveLength(1);
  });

  it("keeps a newer read's lists, not the ones it moved from, when the write fails after that read", async () => {
    const held: Gate = Gate.closed();
    let status: JsonValue = before;
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": () => status, "git.stage": null });
    view.context.answer("requestAsync", async (method: string) => {
      if (method === "git.stage")
        await held.promise;
      return GitFixtures.answerFor({ ...GitFixtures.watching, "git.status": status, "git.stage": GitFixtures.failure(FailureCode.Refused) }, method);
    });
    await Wait.until(() => view.requested("git.status").length === 2);

    const staging: Promise<boolean> = view.state.stageAsync(["a.ts"]);
    status = GitFixtures.status([GitFixtures.entry("c.ts", FileState.Unmodified, FileState.Modified)], null, { fingerprint: "f3" }).toJson();
    await view.state.refreshAsync();
    held.open();

    expect([await staging, view.state.status()?.fingerprint, statesOf(view.state.status())]).toEqual([false, "f3", [["c.ts", FileState.Unmodified, FileState.Modified]]]);
  });

  it("moves nothing while another write runs, and stages every change at once with Stage all", async () => {
    const held: Gate = Gate.closed();
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": before, "git.stage": null, "git.unstage": null });
    view.context.answer("requestAsync", async (method: string) => {
      if (method === "git.stage")
        await held.promise;
      return GitFixtures.answerFor({ ...GitFixtures.watching, "git.status": before, "git.stage": null, "git.unstage": null }, method);
    });
    await Wait.until(() => view.requested("git.status").length === 2);

    const all: Promise<boolean> = view.state.stageAllAsync();
    const moved: readonly unknown[] = statesOf(view.state.status());
    const refused: boolean = await view.state.unstageAsync(["b.ts"]);
    const kept: readonly unknown[] = statesOf(view.state.status());
    held.open();
    await all;

    expect([moved, refused, kept]).toEqual([[["a.ts", FileState.Modified, FileState.Unmodified], ["b.ts", FileState.Modified, FileState.Unmodified]], false, moved]);
  });
});
