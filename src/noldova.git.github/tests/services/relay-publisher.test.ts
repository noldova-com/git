/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import type { JsonValue } from "@noldova/context.json";
import { EventChannel } from "@noldova/desktop.runtime";
import { FakeModuleLog } from "@noldova/desktop.runtime/testing";
import { HostEventKey, HostEventKind, RepositoryQuery } from "@noldova/git.hosting.protocol";
import { afterEach, beforeEach, describe, it, vi } from "vitest";

import { GitHubApi } from "../../src/services/github-api.ts";
import { GitHubAvatars } from "../../src/services/github-avatars.ts";
import { GitHubReads } from "../../src/services/github-reads.ts";
import { RelayPublisher } from "../../src/services/relay-publisher.ts";
import { FakeGitHub, FakeToken } from "../fixtures/fake-github.fixture.ts";

const signal: AbortSignal = new AbortController().signal;
const first: string = "octocat/hello-world";
const second: string = "octocat/spoon-knife";

class PublisherRig {
  public readonly github: FakeGitHub = new FakeGitHub();
  public readonly reads: GitHubReads = new GitHubReads(new GitHubApi(this.github.fetch), new FakeToken(), new GitHubAvatars(this.github.fetch, new FakeModuleLog()));
  public readonly notices: JsonValue[] = [];
  public readonly changes: JsonValue[] = [];
  public readonly publisher: RelayPublisher = new RelayPublisher(new EventChannel(t => this.notices.push(t), () => undefined),
    new EventChannel(t => this.changes.push(t), () => undefined), this.reads);

  public async readsOfAsync(path: string): Promise<number> {
    const before: number = this.github.requests.length;
    this.github.answer(FakeGitHub.json([]));
    await this.reads.readPullRequestsAsync(new RepositoryQuery("github.com", path), signal);
    const count: number = this.github.requests.length - before;
    if (count === 0)
      await this.github.fetch("https://api.github.com/unused", {});
    return count;
  }
}

function stateOf(covered: readonly string[], isOverLimit: boolean = false): JsonValue {
  return { host: "github.com", covered: [...covered], isOverLimit };
}

describe("RelayPublisher", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: 1_800_000_000_000 });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("publishes each change of the coverage, and has only a newly covered repository's answers read again", async () => {
    const rig: PublisherRig = new PublisherRig();
    const counts: number[] = [];
    for (const path of [first, second])
      counts.push(await rig.readsOfAsync(path));

    for (const covered of [[first], [first, second], [first, second]]) {
      vi.advanceTimersByTime(1);
      rig.publisher.coverageChanged(covered);
      vi.advanceTimersByTime(1);
      counts.push(await rig.readsOfAsync(first), await rig.readsOfAsync(second));
    }

    assert.deepEqual(counts, [1, 1, 1, 0, 0, 1, 0, 0]);
    assert.deepEqual(rig.changes, [stateOf([first]), stateOf([first, second]), stateOf([first, second])]);
    assert.deepEqual(rig.publisher.state.toJson(), stateOf([first, second]));
  });

  it("publishes each notice, after leaving the answers it's about out of the cache", async () => {
    const rig: PublisherRig = new PublisherRig();
    const key: HostEventKey = new HostEventKey("github.com", first, HostEventKind.PullRequest, 7, null);
    await rig.readsOfAsync(first);

    vi.advanceTimersByTime(1);
    rig.publisher.noticed(key);
    vi.advanceTimersByTime(1);

    assert.deepEqual([await rig.readsOfAsync(first), rig.notices, rig.changes], [1, [key.toJson()], []]);
  });

  it("publishes once that the limit was reached, and once that it no longer holds, when it connects or the person signs out", () => {
    const rig: PublisherRig = new PublisherRig();

    rig.publisher.connected();
    rig.publisher.signedOut();
    rig.publisher.limitReached();
    rig.publisher.limitReached();
    rig.publisher.connected();
    rig.publisher.connected();
    rig.publisher.limitReached();
    rig.publisher.signedOut();
    rig.publisher.signedOut();

    assert.deepEqual(rig.changes, [stateOf([], true), stateOf([]), stateOf([], true), stateOf([])]);
  });
});
