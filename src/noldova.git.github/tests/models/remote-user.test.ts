/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { RemoteUser } from "../../src/models/remote-user.ts";

describe("RemoteUser", () => {
  it("holds the user name in a checkout's remote address, or none", () => {
    assert.deepEqual([new RemoteUser("hubot").name, new RemoteUser(null).name], ["hubot", null]);
  });
});
