/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { TodoGroup } from "../../src/models/todo-group.ts";

describe("TodoGroup", () => {
  test("starts with one commit and its message, or none", () => {
    const [group, silent] = [new TodoGroup("c1", "First"), new TodoGroup("c1", null)];

    assert.deepEqual([group.last, group.message, group.ids, silent.message], ["c1", "First", ["c1"], null]);
  });

  test("ends with the last commit folded in, keeping their order and the last message given", () => {
    const group = new TodoGroup("c1", "First");

    group.fold("c2", null);
    assert.deepEqual([group.last, group.message, group.ids], ["c2", "First", ["c1", "c2"]]);
    group.fold("c3", "Together");

    assert.deepEqual([group.last, group.message, group.ids], ["c3", "Together", ["c1", "c2", "c3"]]);
  });
});
