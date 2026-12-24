/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { LineGroupKind } from "../../src/enums/line-group-kind.ts";
import { LineGroup } from "../../src/models/line-group.ts";

describe("LineGroup", () => {
  const block = new LineGroup(LineGroupKind.Change, 0, 6, 0, 5);

  test("keeps its kind and its range on each side", () => {
    assert.deepEqual([block.kind, block.removedStart, block.removedEnd, block.addedStart, block.addedEnd], [LineGroupKind.Change, 0, 6, 0, 5]);
  });

  test("is cut at each pair, with the lines before, between and after them as changes", () => {
    const first = new LineGroup(LineGroupKind.Pair, 1, 2, 2, 3);
    const second = new LineGroup(LineGroupKind.Alike, 4, 5, 3, 4);

    assert.deepEqual(block.cutAt([first, second]), [
      new LineGroup(LineGroupKind.Change, 0, 1, 0, 2), first,
      new LineGroup(LineGroupKind.Change, 2, 4, 3, 3), second,
      new LineGroup(LineGroupKind.Change, 5, 6, 4, 5)
    ]);
  });

  test("leaves the lines unclear only where another match joins them", () => {
    const pair = new LineGroup(LineGroupKind.Pair, 2, 3, 2, 3);
    const kindsOf = (pairs: readonly (LineGroup | null)[]): readonly LineGroupKind[] => block.cutAt(pairs).map(t => t.kind);

    assert.deepEqual(kindsOf([null, pair]), [LineGroupKind.Unclear, LineGroupKind.Pair, LineGroupKind.Change]);
    assert.deepEqual(kindsOf([pair, null]), [LineGroupKind.Change, LineGroupKind.Pair, LineGroupKind.Unclear]);
  });

  test("stays one change without a pair, whatever its own kind", () => {
    const alike = new LineGroup(LineGroupKind.Alike, 1, 3, 2, 4);

    assert.deepEqual(alike.cutAt([]), [new LineGroup(LineGroupKind.Change, 1, 3, 2, 4)]);
  });
});
