/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { TokenGrant } from "../../src/models/token-grant.ts";
import { TokenRenewal } from "../../src/models/token-renewal.ts";

describe("TokenGrant", () => {
  it("holds a token and what renews it, or nothing for a token that doesn't end", () => {
    const renewal: TokenRenewal = new TokenRenewal("ghr_first", 1_800_000_000_000);
    const grants: readonly TokenGrant[] = [new TokenGrant("ghu_first", renewal), new TokenGrant("gho_token", null)];

    assert.deepEqual(grants.map(t => t.token), ["ghu_first", "gho_token"]);
    assert.deepEqual(grants.map(t => t.renewal), [renewal, null]);
  });
});
