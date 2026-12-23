/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { HostReference } from "@noldova/git.hosting.protocol";
import { describe, it } from "vitest";

import { PullRequestFollower } from "../../src/models/pull-request-follower.ts";

const first = new HostReference("git-github", "octocat", "hello-world", 1);
const second = new HostReference("git-github", "octocat", "hello-world", 2);

describe("PullRequestFollower", () => {
  it("keeps github.com's pull requests, each once, and leaves out other hosts, Enterprise servers and paths that aren't GitHub's", () => {
    const follower = new PullRequestFollower(1, 2, [first, new HostReference("git-github", "Octocat", "Hello-World", 1), new HostReference("git-azure-devops", "a", "b", 1),
      new HostReference("git-github", "octocat", "hello-world", 1, undefined, "github.example.com"), new HostReference("git-github", "a/b", "c", 1), second]);

    assert.deepEqual(follower.pullRequests.map(t => t.address), ["https://github.com/octocat/hello-world/pull/1", "https://github.com/octocat/hello-world/pull/2"]);
    assert.deepEqual(follower.listOf(() => true).references, [first, second]);
    assert.deepEqual(follower.listOf(t => t.endsWith("/2")).references, [second]);
  });

  it("names the pull request being looked at: the first when its view says so, and none when that isn't github.com's", () => {
    const enterprise = new HostReference("git-github", "octocat", "hello-world", 1, undefined, "github.example.com");
    const openedOf = (references: readonly HostReference[], isOpened: boolean): string | null => new PullRequestFollower(1, 2, references, isOpened).opened;

    assert.deepEqual([openedOf([first, second], true), openedOf([first, second], false), openedOf([enterprise, second], true), openedOf([], true)],
      [new PullRequestFollower(1, 2, [first]).pullRequests[0]?.key, null, null, null]);
  });

  it("joins with another follower of its window", () => {
    const one = new PullRequestFollower(1, 2, [first]);
    const other = new PullRequestFollower(1, 2, [second, first]);

    assert.deepEqual([one.place === other.place, one.place === new PullRequestFollower(1, 3, []).place], [true, false]);
    assert.deepEqual(one.with(other).listOf(() => true).references, [first, second]);
  });
});
