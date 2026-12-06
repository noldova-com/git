/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { FileText } from "../../src/models/file-text.ts";

describe("FileText", () => {
  const bom: string = String.fromCharCode(0xfeff);

  test("decodes UTF-8 with its byte order mark kept, and refuses bytes that aren't UTF-8 or hold a NUL near the start", () => {
    assert.equal(FileText.decode(Buffer.from([0xef, 0xbb, 0xbf, 0x61, 0x0a])), `${bom}a\n`);
    assert.equal(FileText.decode(Buffer.from([0x63, 0xe9, 0x0a])), null);
    assert.equal(FileText.decode(Buffer.from([0x61, 0x00, 0x62])), null);
    assert.equal(FileText.decode(Buffer.concat([Buffer.alloc(8000, 0x61), Buffer.from([0x00])])), `${"a".repeat(8000)}\u0000`);
  });

  test("finds and leaves out a leading byte order mark only", () => {
    assert.deepEqual([FileText.hasBom(`${bom}a`), FileText.hasBom(`a${bom}`), FileText.withoutBom(`${bom}a${bom}`), FileText.withoutBom("a")],
      [true, false, `a${bom}`, "a"]);
  });

  test("turns carriage return and line feed pairs into line feeds, keeping a lone carriage return", () => {
    assert.equal(FileText.withLineFeeds("a\r\nb\nc\rd\r\n"), "a\nb\nc\rd\n");
  });
});
