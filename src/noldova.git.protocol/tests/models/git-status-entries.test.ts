/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { FileState } from "../../src/enums/file-state.ts";
import { GitStatusEntries } from "../../src/models/git-status-entries.ts";
import { GitStatusEntriesParams } from "../../src/models/git-status-entries-params.ts";
import { StatusEntry } from "../../src/models/status-entry.ts";

describe("GitStatusEntries", () => {
  const entry = new StatusEntry("a.txt", undefined, null, undefined, FileState.Unmodified, FileState.Modified, null, null, null, null);

  it("keeps a page's entries and whether more follow, and reads back the same, the last page empty too", () => {
    const page = new GitStatusEntries([entry], true);

    assert.deepEqual(page.toJson(), { entries: [entry.toJson()], more: true });
    assert.deepEqual(GitStatusEntries.fromJson(JSON.parse(JSON.stringify(page.toJson()))), page);
    assert.deepEqual(GitStatusEntries.fromJson({ entries: [], more: false }), new GitStatusEntries([], false));
  });

  it("refuses more with no entries, a missing more and a field it doesn't define, naming its path", () => {
    assert.throws(() => GitStatusEntries.fromJson({ entries: [], more: true }), { name: "ProtocolFieldException", field: "$.more" });
    assert.throws(() => GitStatusEntries.fromJson({ entries: [] }), { name: "JsonException", path: "$.more" });
    assert.throws(() => GitStatusEntries.fromJson({ entries: [], more: false, next: 1 }), { name: "ProtocolFieldException", field: "$.next" });
  });
});

describe("GitStatusEntriesParams", () => {
  it("keeps its folder, fingerprint and offset, and reads back the same", () => {
    const params = new GitStatusEntriesParams("/home/a/repo", "f1", 40_000);

    assert.deepEqual(params.toJson(), { folder: "/home/a/repo", fingerprint: "f1", skip: 40_000 });
    assert.deepEqual(GitStatusEntriesParams.fromJson(JSON.parse(JSON.stringify(params.toJson()))), params);
    assert.equal(new GitStatusEntriesParams("/r", "f", 0).skip, 0);
  });

  it("refuses a relative folder, an empty fingerprint, a negative or fractional offset and a field it doesn't define, naming its path", () => {
    assert.throws(() => GitStatusEntriesParams.fromJson({ folder: "repo", fingerprint: "f", skip: 0 }), { name: "ProtocolFieldException", field: "$.folder" });
    assert.throws(() => GitStatusEntriesParams.fromJson({ folder: "/r", fingerprint: "", skip: 0 }), { name: "ProtocolFieldException", field: "$.fingerprint" });
    assert.throws(() => GitStatusEntriesParams.fromJson({ folder: "/r", fingerprint: "f", skip: -1 }), { name: "ProtocolFieldException", field: "$.skip" });
    assert.throws(() => new GitStatusEntriesParams("/r", "f", 0.5), { name: "ProtocolFieldException", field: "skip" });
    assert.throws(() => GitStatusEntriesParams.fromJson({ folder: "/r", fingerprint: "f", skip: 0, more: 1 }), { name: "ProtocolFieldException", field: "$.more" });
  });
});
