/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import path from "node:path";
import { TextDecoder } from "node:util";

import { describe, onTestFinished, test, vi } from "vitest";

import { GitPathsParams } from "@noldova/git.protocol";

import { GitPath } from "../../src/models/git-path.ts";

describe("GitPath", () => {
  test("reads a UTF-8 path as text alone, keeping a leading byte order mark", () => {
    assert.deepEqual({ ...GitPath.fromBytes(Buffer.from("﻿dir/Æø.txt")) }, { text: "﻿dir/Æø.txt", bytes: undefined });
  });

  test("keeps a path that isn't UTF-8 as its bytes in base64, beside a text with the invalid byte replaced", () => {
    const bytes = Buffer.from([0x61, 0xff, 0x62]);

    assert.deepEqual({ ...GitPath.fromBytes(bytes) }, { text: "a�b", bytes: "Yf9i" });
  });

  test("lets through a failure to decode other than bytes that aren't UTF-8", () => {
    const failure = new RangeError("The decoder broke.");
    const decode = vi.spyOn(TextDecoder.prototype, "decode").mockImplementationOnce(() => {
      throw failure;
    });
    onTestFinished(() => decode.mockRestore());

    assert.throws(() => GitPath.fromBytes(Buffer.from("a.txt")), failure);
  });

  test("gives a path's bytes from its base64 bytes when it has them, else from its text", () => {
    assert.deepEqual(GitPath.toBytes("a�b", "Yf9i"), Buffer.from([0x61, 0xff, 0x62]));
    assert.deepEqual(GitPath.toBytes("Æ.txt", undefined), Buffer.from("Æ.txt"));
  });

  test("gives paths whose texts are the same a key each, and a UTF-8 path its text", () => {
    assert.deepEqual([GitPath.keyOf("a\ufffdb", undefined), GitPath.keyOf("a\ufffdb", "Yf9i"), GitPath.keyOf("a\ufffdb", "Yf5i"), GitPath.keyOf("Yf9i", undefined)],
      ["a\ufffdb", "\0Yf9i", "\0Yf5i", "Yf9i"]);
  });

  test("names a call's files by text alone, or each by its exact bytes when the call has them", () => {
    assert.deepEqual(GitPath.namedBy(new GitPathsParams("/repo", ["a\ufffdb", "dir"], "f1")), ["a\ufffdb", "dir"]);
    assert.deepEqual(GitPath.namedBy(new GitPathsParams("/repo", ["a\ufffdb", "a\ufffdb"], "f1", false, null, undefined, ["Yf9i", ""])),
      [new GitPath("a\ufffdb", "Yf9i"), new GitPath("a\ufffdb", undefined)]);
  });

  test("gives a path's bytes one character each, and paths as git reads them, without the separator at a repository's end", () => {
    const paths = [new GitPath("a\ufffdb", "Yf9i"), new GitPath("Æ/c", undefined), new GitPath("sub/", undefined)];

    assert.deepEqual(paths.map(t => t.raw), ["a\xffb", "\xc3\x86/c", "sub/"]);
    assert.deepEqual([GitPath.toInput(paths), GitPath.toInput([])], [Buffer.from("a\xffb\0\xc3\x86/c\0sub\0", "latin1"), Buffer.alloc(0)]);
  });

  test("reads the bytes it gives back, and places a file in a folder by its text, or by its bytes when they aren't UTF-8", () => {
    const paths = [new GitPath("a\ufffdb", "Yf9i"), new GitPath("Æ/c", undefined)];

    assert.deepEqual(paths.map(t => GitPath.fromRaw(t.raw)), paths);
    assert.deepEqual(paths.map(t => t.fileIn("top")), [Buffer.concat([Buffer.from(`top${path.sep}`), Buffer.from([0x61, 0xff, 0x62])]), path.join("top", "Æ", "c")]);
  });

  test("carries the text and bytes it is given", () => {
    assert.deepEqual({ ...new GitPath("a", "YQ==") }, { text: "a", bytes: "YQ==" });
  });
});
