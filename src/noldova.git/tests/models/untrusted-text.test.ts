/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { UntrustedSource } from "@noldova/git.protocol";

import { UntrustedText } from "../../src/models/untrusted-text.ts";

describe("UntrustedText", () => {
  test("keeps the text as it came, with where it came from", () => {
    const text = new UntrustedText("a\u0007b\n", UntrustedSource.Repository);

    assert.deepEqual([text.text, text.source], ["a\u0007b\n", UntrustedSource.Repository]);
  });
});
