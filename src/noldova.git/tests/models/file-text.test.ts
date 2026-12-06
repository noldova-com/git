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
import { Resources } from "../../src/resources.ts";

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

  test("gives the changed lines the ending most of the file's lines have, keeping the unchanged lines' own endings", () => {
    assert.deepEqual([
      FileText.withEndingsOf("a\nnew\nb\n", "a\nb\n"),
      FileText.withEndingsOf("a\r\nb\nnew\n", "a\r\nb\n"),
      FileText.withEndingsOf("a\r\nb\nnew\nc\r\n", "a\r\nb\nc\r\n"),
      FileText.withEndingsOf("a\r\nedit\r\nnew\nc", "a\r\nb\r\nc"),
      FileText.withEndingsOf("a\r\nb\r\n", "a\r\nb\r\n"),
      FileText.withEndingsOf("a\r\none\nb\ntwo\nc\r\nd\r\n", "a\r\nb\nc\r\nd\r\n"),
      FileText.withEndingsOf("", "")
    ], ["a\nnew\nb\n", "a\r\nb\nnew\n", "a\r\nb\nnew\r\nc\r\n", "a\r\nedit\r\nnew\r\nc", "a\r\nb\r\n", "a\r\none\r\nb\ntwo\r\nc\r\nd\r\n", ""]);
  });

  test("keeps the line feeds of lines outside a large replacement and of the unchanged lines within it", () => {
    const count = Resources.lineDiffEdits / 2 + 1;
    const added = Array.from({ length: count }, (_, i) => `new ${i}\n`).join("");
    const removed = Array.from({ length: count }, (_, i) => `old ${i}\r\n`).join("");
    const kept = `top\n${"crlf\r\n".repeat(count * 2)}`;

    assert.equal(FileText.withEndingsOf(`${kept}${added}inside\nbottom\n`, `${kept}inside\n${removed}bottom\n`),
      `${kept}${added.replaceAll("\n", "\r\n")}inside\nbottom\n`);
  });
});
