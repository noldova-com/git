/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { FileLine } from "../../src/models/file-line.ts";

describe("FileLine", () => {
  test("keeps the line's mark, its text and whether it was chosen", () => {
    const line = new FileLine("+", "new\n", true);

    assert.deepEqual([line.mark, line.text, line.isChosen], ["+", "new\n", true]);
  });
});
