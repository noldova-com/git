/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { TokenRenewal } from "../../src/models/token-renewal.ts";

describe("TokenRenewal", () => {
  it("is due from five minutes before the token expires", () => {
    const renewal = new TokenRenewal("ghr_token", 1_000_000);

    assert.deepEqual([renewal.isDue(699_999), renewal.isDue(700_000), renewal.isDue(1_000_001)], [false, true, true]);
  });
});
