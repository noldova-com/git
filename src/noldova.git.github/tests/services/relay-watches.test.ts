/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { RelayWatches } from "../../src/services/relay-watches.ts";

describe("RelayWatches", () => {
  it("counts each window's watches of each repository, and removes only what a window watched", () => {
    const watches: RelayWatches = new RelayWatches();

    watches.add(1, 7, "octocat/hello-world");
    watches.add(1, 7, "octocat/hello-world");
    watches.add(1, null, "octocat/hello-world");
    const removed: boolean[] = [watches.remove(1, 7, "octocat/hello-world"), watches.remove(1, 7, "octocat/spoon-knife"),
      watches.remove(2, 7, "octocat/hello-world"), watches.remove(1, 7, "octocat/hello-world"), watches.remove(1, 7, "octocat/hello-world")];

    assert.deepEqual(removed, [true, false, false, true, false]);
    assert.deepEqual(watches.removeClient(1, null), ["octocat/hello-world"]);
  });

  it("hands back every watch of a closed window, once each time it was made, and nothing for a window without watches", () => {
    const watches: RelayWatches = new RelayWatches();
    watches.add(3, 1, "octocat/hello-world");
    watches.add(3, 1, "octocat/spoon-knife");
    watches.add(3, 1, "octocat/hello-world");
    watches.add(3, 2, "octocat/hello-world");

    assert.deepEqual([watches.removeClient(3, 1), watches.removeClient(3, 1), watches.removeClient(3, 2)],
      [["octocat/hello-world", "octocat/spoon-knife", "octocat/hello-world"], [], ["octocat/hello-world"]]);
  });
});
