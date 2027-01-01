/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { GitPathsParams } from "../../src/models/git-paths-params.ts";
import { GitShownFile } from "../../src/models/git-shown-file.ts";

describe("GitPathsParams", () => {
  it("keeps its folder, paths and the fingerprint it is based on, and reads back the same", () => {
    const params = new GitPathsParams("/repo", ["a.txt", "src/b.ts"], "f1");

    assert.deepEqual(params.toJson(), { folder: "/repo", paths: ["a.txt", "src/b.ts"], basedOn: "f1" });
    assert.deepEqual(GitPathsParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
  });

  it("takes 1 to 20000 paths, past the 10,000 of the read requests", () => {
    const expected = { name: "ProtocolFieldException", field: "paths", message: "The field paths is invalid: expected 1 to 20000 paths, or none with all." };

    assert.equal(new GitPathsParams("/repo", Array.from({ length: 20000 }, (_, index) => `f${index}`), "f").paths.length, 20000);
    assert.throws(() => new GitPathsParams("/repo", [], "f"), expected);
    assert.throws(() => new GitPathsParams("/repo", Array.from({ length: 20001 }, (_, index) => `f${index}`), "f"), expected);
    assert.throws(() => GitPathsParams.fromJson({ folder: "/repo", paths: [], basedOn: "f" }, "$.params"), { name: "ProtocolFieldException", field: "$.params.paths" });
  });

  it("fits a request of the most paths, each 260 characters that take 3 bytes each, in the 16 MiB frame with room for its envelope", () => {
    const params = new GitPathsParams("/repo", Array.from({ length: 20000 }, (_, index) => `${index}`.padStart(260, "\u0800")), "f");

    assert.ok(Buffer.byteLength(JSON.stringify(params.toJson())) <= 16 * 1024 * 1024 - 64 * 1024);
  });

  it("means every change of its status with all and no paths, reading back the same, and refuses all with paths", () => {
    const params = new GitPathsParams("/repo", [], "f1", true);

    assert.deepEqual([params.all, params.toJson()], [true, { folder: "/repo", paths: [], basedOn: "f1", all: true }]);
    assert.deepEqual(GitPathsParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
    assert.equal(GitPathsParams.fromJson({ folder: "/repo", paths: ["a"], basedOn: "f1", all: false }).all, false);
    assert.throws(() => new GitPathsParams("/repo", ["a"], "f1", true), { name: "ProtocolFieldException", field: "paths" });
    assert.throws(() => GitPathsParams.fromJson({ folder: "/repo", paths: [], basedOn: "f1", all: "yes" }), { name: "JsonException", path: "$.all" });
  });

  it("refuses a path that isn't relative to the folder, naming it by its index", () => {
    assert.throws(() => new GitPathsParams("/repo", ["a.txt", "../b.txt"], "f"), { name: "ProtocolFieldException", field: "paths.1" });
    assert.throws(() => new GitPathsParams("/repo", ["/etc/passwd"], "f"), { name: "ProtocolFieldException", field: "paths.0" });
    assert.throws(() => GitPathsParams.fromJson({ folder: "/repo", paths: ["a", "b\\..\\..\\c"], basedOn: "f" }), { name: "ProtocolFieldException", field: "$.paths.1" });
    assert.throws(() => GitPathsParams.fromJson({ folder: "/repo", paths: ["a", 2], basedOn: "f" }), { name: "JsonException", path: "$.paths.1" });
  });

  it("refuses a relative folder, an empty or missing fingerprint and an unknown field, naming its path", () => {
    assert.throws(() => new GitPathsParams("repo", ["a"], "f"), { name: "ProtocolFieldException", field: "folder" });
    assert.throws(() => new GitPathsParams("/repo", ["a"], ""), { name: "ProtocolFieldException", field: "basedOn" });
    assert.throws(() => GitPathsParams.fromJson({ folder: "/repo", paths: ["a"] }), { name: "JsonException", path: "$.basedOn" });
    assert.throws(() => GitPathsParams.fromJson({ folder: "/repo", paths: "a", basedOn: "f" }), { name: "JsonException", path: "$.paths" });
    assert.throws(() => GitPathsParams.fromJson({ folder: "/repo", paths: ["a"], basedOn: "f", force: true }), { name: "ProtocolFieldException", field: "$.force" });
  });

  it("carries one text of bytes for each path only when given them, reading back the same, and refuses another count or a text that isn't base64", () => {
    const params = new GitPathsParams("/repo", ["a\ufffd", "b"], "f1", false, null, undefined, ["Yf8=", ""]);

    assert.deepEqual([params.toJson(), new GitPathsParams("/repo", ["a"], "f1").pathBytes], [{ folder: "/repo", paths: ["a\ufffd", "b"], basedOn: "f1", pathBytes: ["Yf8=", ""] }, null]);
    assert.deepEqual(GitPathsParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
    assert.throws(() => GitPathsParams.fromJson({ folder: "/repo", paths: ["a", "b"], basedOn: "f1", pathBytes: ["Yf8="] }),
      { name: "ProtocolFieldException", field: "$.pathBytes", message: "The field $.pathBytes is invalid: expected one text for each path." });
    assert.throws(() => GitPathsParams.fromJson({ folder: "/repo", paths: ["a", "b"], basedOn: "f1", pathBytes: ["", "../b"] }), { name: "ProtocolFieldException", field: "$.pathBytes.1" });
    assert.throws(() => GitPathsParams.fromJson({ folder: "/repo", paths: ["a"], basedOn: "f1", pathBytes: "Yf8=" }), { name: "JsonException", path: "$.pathBytes" });
  });

  it("carries a progress id only when given one, reading back the same, and refuses an empty or multi-line id, naming its path", () => {
    const params = new GitPathsParams("/repo", [], "f1", true, "s1");

    assert.deepEqual([params.progress, params.toJson(), new GitPathsParams("/repo", ["a"], "f1").progress], [
      "s1", { folder: "/repo", paths: [], basedOn: "f1", all: true, progress: "s1" }, null]);
    assert.deepEqual(GitPathsParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
    assert.throws(() => GitPathsParams.fromJson({ folder: "/repo", paths: ["a"], basedOn: "f1", progress: "" }), { name: "ProtocolFieldException", field: "$.progress" });
    assert.throws(() => new GitPathsParams("/repo", ["a"], "f1", false, "s\n1"), { name: "ProtocolFieldException", field: "progress" });
    assert.throws(() => GitPathsParams.fromJson({ folder: "/repo", paths: ["a"], basedOn: "f1", progress: 1 }), { name: "JsonException", path: "$.progress" });
  });

  it("carries the repository the file was read in only when given it, reading back the same, and refuses one that is empty, naming its path", () => {
    const params = new GitPathsParams("/repo", ["a.ts"], "f1", false, null, undefined, null, "r1");

    assert.deepEqual([params.repository, params.toJson()], ["r1", { folder: "/repo", paths: ["a.ts"], basedOn: "f1", repository: "r1" }]);
    assert.deepEqual(GitPathsParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
    assert.throws(() => GitPathsParams.fromJson({ folder: "/repo", paths: ["a.ts"], basedOn: "f1", repository: "" }), { name: "ProtocolFieldException", field: "$.repository" });
    assert.throws(() => GitPathsParams.fromJson({ folder: "/repo", paths: ["a.ts"], basedOn: "f1", repository: 1 }), { name: "JsonException", path: "$.repository" });
  });

  it("carries the one file as its diff showed it only when given it, reading back the same, and refuses it with no path or more than one", () => {
    const params = new GitPathsParams("/repo", ["a.ts"], "f1", false, null, undefined, [""], null, new GitShownFile("new", false));

    assert.deepEqual(params.toJson(), { folder: "/repo", paths: ["a.ts"], basedOn: "f1", pathBytes: [""], shown: { text: "new", missing: false } });
    assert.deepEqual(GitPathsParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
    assert.throws(() => new GitPathsParams("/repo", [], "f1", true, null, undefined, null, null, params.shown), { name: "ProtocolFieldException", field: "paths" });
    assert.throws(() => GitPathsParams.fromJson({ folder: "/repo", paths: ["a", "b"], basedOn: "f1", shown: { missing: false } }),
      { name: "ProtocolFieldException", field: "$.paths", message: "The field $.paths is invalid: expected one path, and no all." });
    assert.throws(() => GitPathsParams.fromJson({ folder: "/repo", paths: ["a"], basedOn: "f1", shown: { text: "x" } }), { name: "JsonException", path: "$.shown.missing" });
    for (const pathBytes of [undefined, ["Yf9i"]])
      assert.throws(() => GitPathsParams.fromJson({ folder: "/repo", paths: ["a\uFFFDb"], basedOn: "f1", ...Object.isUndefined(pathBytes) ? {} : { pathBytes }, shown: { missing: false } }),
        { name: "ProtocolFieldException", field: "$.pathBytes", message: "The field $.pathBytes is invalid: expected one empty text, which names the file shown by its exact path." });
  });
});
