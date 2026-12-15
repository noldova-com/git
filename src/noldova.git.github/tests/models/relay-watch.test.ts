/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "vitest";

import { RelayWatch } from "../../src/models/relay-watch.ts";

describe("RelayWatch", () => {
  it("starts as one watch of its path with no id and no try, and cancels what it asked for once it ends", () => {
    const watch: RelayWatch = new RelayWatch("octocat/hello-world");
    const other: RelayWatch = new RelayWatch("octocat/hello-world");
    const before: readonly unknown[] = [watch.path, watch.count, watch.id, watch.isAsking, watch.tries, watch.signal.aborted];

    watch.end();

    assert.deepEqual(before, ["octocat/hello-world", 1, null, false, 0, false]);
    assert.deepEqual([watch.signal.aborted, other.signal.aborted], [true, false]);
  });
});
