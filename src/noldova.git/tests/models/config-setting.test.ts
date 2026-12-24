/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { ConfigSetting } from "../../src/models/config-setting.ts";

describe("ConfigSetting", () => {
  test("keeps the key and its value", () => {
    const setting = new ConfigSetting("remote.origin.url", "https://example.com/a.git");

    assert.deepEqual([setting.key, setting.value], ["remote.origin.url", "https://example.com/a.git"]);
  });
});
