/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { KeptFile } from "../../src/models/kept-file.ts";

describe("KeptFile", () => {
  test("keeps where the content is, whether it's the old one and whether the file it stands for is whole", () => {
    const kept = new KeptFile("/r/.git/kept/a.txt", true, false);

    assert.deepEqual([kept.file, kept.isOld, kept.isTargetWhole], ["/r/.git/kept/a.txt", true, false]);
  });
});
