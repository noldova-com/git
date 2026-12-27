/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import { GitHubNames } from "@noldova/git.github.protocol";
import { HostReferenceList } from "@noldova/git.hosting.protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FollowedPullRequest } from "../../../src/app/services/followed-pull-request.ts";
import { FollowedRow } from "../../fixtures/followed-row.fixture.ts";
import { WindowFailure } from "../../fixtures/window-failure.fixture.ts";

describe("FollowedPullRequest", () => {
  let row: FollowedRow;

  beforeEach(() => {
    row = new FollowedRow().open();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await row.closeAsync();
  });

  it("asks nothing without a pull request, then follows each it is given under one name of its own, and lets go of the last", async () => {
    const other = new FollowedRow().open();
    await row.settleAsync();
    const before: string = row.numbers;
    await row.showAsync(FollowedRow.referenceTo(7));
    await row.showAsync(FollowedRow.referenceTo(8));
    await row.showAsync(null);
    await other.showAsync(FollowedRow.referenceTo(7));

    expect([before, row.numbers, new Set(row.follows.map(t => t.follower)).size]).toEqual(["", "7 8 none", 1]);
    expect(row.follows.map(t => t.isOpened)).toEqual([true, true, false]);
    expect(other.follows[0]?.follower).not.toBe(row.follows[0]?.follower);
    await other.closeAsync();
  });

  it("tells of a change only when an event names the pull request it shows, in any case of its letters", async () => {
    row.tell(FollowedRow.referenceTo(7));
    await row.showAsync(FollowedRow.referenceTo(7));
    row.tell(FollowedRow.referenceTo(8), FollowedRow.referenceTo(7, "other-owner"));
    const others: number = row.changes;
    row.tell(FollowedRow.referenceTo(8), FollowedRow.referenceTo(7, "Example-Owner"));

    expect([others, row.changes]).toEqual([0, 1]);
  });

  it("tells of a change when the pull request is live already, since an event may have come before it was followed", async () => {
    row.answerAsync = () => Promise.resolve(FollowedRow.listOf(FollowedRow.referenceTo(7)));
    await row.showAsync(FollowedRow.referenceTo(7));
    const live: number = row.changes;
    await row.showAsync(FollowedRow.referenceTo(8));

    expect([live, row.changes]).toEqual([1, 1]);
  });

  it("knows whether the pull request it shows is live, from the answer to its follow and from the events, and forgets it for another one", async () => {
    const states: boolean[] = [row.isLive()];
    row.answerAsync = () => Promise.resolve(FollowedRow.listOf(FollowedRow.referenceTo(7)));
    await row.showAsync(FollowedRow.referenceTo(7));
    states.push(row.isLive());
    row.tellLive(FollowedRow.referenceTo(8));
    states.push(row.isLive());
    row.tellLive(FollowedRow.referenceTo(8), FollowedRow.referenceTo(7, "Example-Owner"));
    states.push(row.isLive());
    await row.showAsync(FollowedRow.referenceTo(9));
    states.push(row.isLive());

    expect([states, row.changes]).toEqual([[false, true, false, true, false], 1]);
  });

  it("lets go while the part or the window is hidden, and follows again once both are shown", async () => {
    await row.showAsync(FollowedRow.referenceTo(7));
    row.isShown.set(false);
    await row.settleAsync();
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    row.isShown.set(true);
    await row.settleAsync();
    const away: string = row.numbers;
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    await row.settleAsync();

    expect([away, row.numbers]).toEqual(["7 none", "7 none 7"]);
  });

  it("follows again when the window reconnects to the runtime, which may be new", async () => {
    await row.showAsync(FollowedRow.referenceTo(7));
    FollowedPullRequest.reconnected(row.context);
    await row.settleAsync();

    expect(row.numbers).toBe("7 7");
  });

  it("sends one request after the other, only the newest of those that waited, and drops the answer for one it left", async () => {
    let release: (payload: JsonValue) => void = () => undefined;
    row.answerAsync = () => new Promise<JsonValue>(resolve => {
      release = resolve;
    });
    await row.showAsync(FollowedRow.referenceTo(7));
    await row.showAsync(FollowedRow.referenceTo(8));
    await row.showAsync(FollowedRow.referenceTo(9));
    const waiting: string = row.numbers;
    row.answerAsync = () => Promise.resolve(FollowedRow.listOf());
    release(FollowedRow.listOf(FollowedRow.referenceTo(7), FollowedRow.referenceTo(9)));
    await row.settleAsync();

    expect([waiting, row.numbers, row.changes]).toEqual(["7", "7 9", 0]);
  });

  it("logs a follow the window failed and follows the next one", async () => {
    row.answerAsync = () => Promise.reject(new WindowFailure("The runtime stopped."));
    await row.showAsync(FollowedRow.referenceTo(7));
    row.answerAsync = () => Promise.resolve(FollowedRow.listOf());
    await row.showAsync(FollowedRow.referenceTo(8));

    expect(row.numbers).toBe("7 8");
    expect(row.context.callsOf("log").map(t => t[0])).toEqual([
      `The GitHub module's ${GitHubNames.followPullRequestsMethod} request failed: WindowFailure: The runtime stopped.`]);
  });

  it("logs an answer it can't read and still lets go, and does so after any other error too", async () => {
    row.answerAsync = () => Promise.resolve({ references: "none" });
    await row.showAsync(FollowedRow.referenceTo(7));
    row.answerAsync = () => Promise.resolve(FollowedRow.listOf());
    await row.showAsync(null);
    let release: (payload: JsonValue) => void = () => undefined;
    row.answerAsync = () => new Promise<JsonValue>(resolve => {
      release = resolve;
    });
    vi.spyOn(HostReferenceList, "fromJson").mockImplementationOnce(() => {
      throw new RangeError("Unexpected.");
    });
    await row.showAsync(FollowedRow.referenceTo(8));
    row.answerAsync = () => Promise.resolve(FollowedRow.listOf());
    await row.showAsync(null);
    release(FollowedRow.listOf());
    await row.settleAsync();

    expect(row.numbers).toBe("7 none 8 none");
    expect(row.context.callsOf("log").map(t => String(t[0]).startsWith(`The GitHub module's ${GitHubNames.followPullRequestsMethod} request failed: `))).toEqual([true]);
  });

  it("logs an event it can't read, and passes on an error other than a malformed payload", async () => {
    await row.showAsync(FollowedRow.referenceTo(7));
    row.context.raiseEvent(GitHubNames.pullRequestsChangedEvent, { references: "none" });
    row.context.raiseEvent(GitHubNames.pullRequestsChangedEvent, { references: [], more: true });
    const logs: readonly boolean[] = row.context.callsOf("log")
      .map(t => String(t[0]).startsWith(`The GitHub module's ${GitHubNames.pullRequestsChangedEvent} event couldn't be read: `));
    const unexpected = new RangeError("Unexpected.");
    vi.spyOn(HostReferenceList, "fromJson").mockImplementation(() => {
      throw unexpected;
    });

    expect(() => row.tell()).toThrow(unexpected);
    expect([logs, row.changes]).toEqual([[true, true], 0]);
  });

  it("lets go and stops listening when its row goes", async () => {
    await row.showAsync(FollowedRow.referenceTo(7));
    await row.closeAsync();
    row.tell(FollowedRow.referenceTo(7));
    document.dispatchEvent(new Event("visibilitychange"));

    expect([row.numbers, row.changes, row.context.activeCallsOf("onEvent")]).toEqual(["7 none", 0, []]);
  });
});
