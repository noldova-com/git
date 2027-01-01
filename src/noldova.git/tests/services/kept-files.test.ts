/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { KeptFiles } from "../../src/services/kept-files.ts";

describe("KeptFiles", () => {
  const keepAll = (names: readonly string[]): KeptFiles => new KeptFiles(new Map(names.map(t => [t, "1"]))).keep();
  const keep = (...names: readonly string[]): KeptFiles => keepAll(names);
  const isKept = (files: KeptFiles): boolean => KeptFiles.find(files.hash) === files;

  test("finds the last ones kept by their hash, which the same files and versions share", () => {
    const first = keep("a.txt", "b.txt");

    assert.deepEqual([isKept(first), new KeptFiles(new Map([["a.txt", "1"], ["b.txt", "1"]])).hash === first.hash, new KeptFiles(new Map([["a.txt", "1"], ["b.txt", "2"]])).hash === first.hash],
      [true, true, false]);
    assert.deepEqual([first.has("a.txt"), first.has("c.txt")], [true, false]);

    for (let count = 0; count < 63; count++)
      keep(`${String(count)}.txt`);
    assert.equal(isKept(first), true);
    keep("a.txt", "b.txt");
    keep("63.txt");
    assert.deepEqual([KeptFiles.find(first.hash)?.hash, KeptFiles.find(keep("0.txt").hash)?.has("0.txt")], [first.hash, true]);
    for (let count = 0; count < 64; count++)
      keep(`${String(count)}.later.txt`);
    assert.equal(KeptFiles.find(first.hash), null);
  });

  test("forgets older ones once all have too many files together, and never the newest six", () => {
    const large = keepAll(Array.from({ length: 200_001 }, (_, i) => String(i)));
    for (let count = 0; count < 5; count++)
      keep(`${String(count)}.newer.txt`);
    assert.equal(isKept(large), true);

    keep("5.newer.txt");

    assert.equal(isKept(large), false);
  });
});
