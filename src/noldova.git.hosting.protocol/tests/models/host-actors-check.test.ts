/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { ActorsCheckState, HostActorsCheck } from "../../src/api/index.ts";

describe("HostActorsCheck", () => {
  it("holds who can write, up to 40 people, and nobody unless given", () => {
    const people = Array.from({ length: 40 }, (_, index) => String(index + 1));

    assert.deepEqual(new HostActorsCheck(ActorsCheckState.Checked, people).writerIds, people);
    for (const state of Object.values(ActorsCheckState))
      assert.deepEqual([new HostActorsCheck(state).state, new HostActorsCheck(state).writerIds], [state, []]);
    assert.equal(HostActorsCheck.maximumActors, 40);
  });

  it("refuses over 40 people, the same one twice, a blank id and anybody without a finished check", () => {
    for (const writerIds of [Array.from({ length: 41 }, (_, index) => String(index + 1)), ["7", "7"], [" "]])
      assert.throws(() => new HostActorsCheck(ActorsCheckState.Checked, writerIds), { name: "HostingArgumentException", parameterName: "writerIds" });
    for (const state of Object.values(ActorsCheckState).filter(t => t !== ActorsCheckState.Checked))
      assert.throws(() => new HostActorsCheck(state, ["7"]), { name: "HostingArgumentException", parameterName: "writerIds" });
  });
});
