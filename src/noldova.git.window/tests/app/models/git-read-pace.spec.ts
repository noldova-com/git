/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { describe, expect, it } from "vitest";

import { GitReadPace } from "../../../src/app/models/git-read-pace.ts";

describe("GitReadPace", () => {
  it("holds how many reads may start within a time: five in 30 seconds for one thing, three in a minute for a list", () => {
    expect([new GitReadPace(2, 1_000), GitReadPace.item, GitReadPace.list].map(t => [t.reads, t.milliseconds])).toEqual([[2, 1_000], [5, 30_000], [3, 60_000]]);
  });
});
