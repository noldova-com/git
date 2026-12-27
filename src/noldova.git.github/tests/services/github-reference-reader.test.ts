/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import "@noldova/context.core";
import { HostItem, HostReference, ReferenceKind, ReferenceState } from "@noldova/git.hosting.protocol";
import { describe, it } from "vitest";

import { GitHubReferenceReader } from "../../src/services/github-reference-reader.ts";

describe("GitHubReferenceReader", () => {
  it("reads an issue by its host, path and number, and answers null for a path that is no owner and name without reading", async () => {
    const asked: HostReference[] = [];
    const reader = new GitHubReferenceReader({
      readReferenceAsync: reference => {
        asked.push(reference);
        return Promise.resolve(new HostItem(reference, ReferenceKind.Issue, ReferenceState.Open, "Found a bug", "https://github.com/octocat/hello-world/issues/7",
          null, 1, null, 0, null));
      }
    });
    const { signal } = new AbortController();

    const item = await reader.readAsync("github.com", "octocat/hello-world", 7, signal);
    const others = [await reader.readAsync("github.com", "octocat", 7, signal), await reader.readAsync("github.com", "octocat/hello/world", 7, signal)];

    assert.equal(item?.title, "Found a bug");
    assert.deepEqual(asked, [new HostReference("github.com", "octocat", "hello-world", 7)]);
    assert.deepEqual(others, [null, null]);
  });

  it("asks nothing for a call withdrawn before it starts", async () => {
    let isAsked = false;
    const reader = new GitHubReferenceReader({
      readReferenceAsync: () => {
        isAsked = true;
        return Promise.resolve(null);
      }
    });
    const stopped = new Error("Stopped.");

    const failure: unknown = await reader.readAsync("github.com", "octocat/hello-world", 7, AbortSignal.abort(stopped)).then(() => null, (error: unknown) => error);

    assert.deepEqual([failure, isAsked], [stopped, false]);
  });
});
