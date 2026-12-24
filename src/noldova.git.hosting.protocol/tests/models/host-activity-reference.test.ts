/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { HostActivityReference, ReferenceKind } from "../../src/api/index.ts";

const run: HostActivityReference = new HostActivityReference("git-github", "team", "repo", ReferenceKind.Run, "48815109155");
const commit: HostActivityReference = new HostActivityReference("git-github", "team", "repo", ReferenceKind.Commit, "5f8d627d1a2b");

describe("HostActivityReference", () => {
  it("keeps its parts as given", () => {
    assert.deepEqual([run.host, run.owner, run.repository, run.kind, run.id, run.place], ["git-github", "team", "repo", "Run", "48815109155", null]);
  });

  it("writes a run as the repository and its id, and a commit as the repository and its hash's first 7 digits", () => {
    assert.deepEqual([run.text, commit.text, new HostActivityReference("git-github", "team", "repo", ReferenceKind.Commit, "5f8d627").text],
      ["team/repo run 48815109155", "team/repo@5f8d627", "team/repo@5f8d627"]);
  });

  it("returns its parts as JSON that reads back the same, with its place only when it has one", () => {
    const placed: HostActivityReference = new HostActivityReference("git-github", "team", "repo", ReferenceKind.Commit, "5f8d627", undefined, "github.example.com");

    assert.deepEqual([run.toJson(), placed.toJson()], [
      { host: "git-github", owner: "team", repository: "repo", kind: "Run", id: "48815109155" },
      { host: "git-github", owner: "team", repository: "repo", kind: "Commit", id: "5f8d627", place: "github.example.com" }
    ]);
    for (const reference of [run, commit, placed])
      assert.deepEqual(HostActivityReference.fromJson(JSON.parse(JSON.stringify(reference.toJson()))), reference);
    assert.equal(HostActivityReference.fromJson({ ...run.toJson(), place: null }).place, null);
  });

  it("takes a run id of up to 20 digits and a commit hash of 7 to 40 lowercase hexadecimal digits", () => {
    assert.deepEqual([
      new HostActivityReference("git-github", "team", "repo", ReferenceKind.Run, "1").id,
      new HostActivityReference("git-github", "team", "repo", ReferenceKind.Run, "9".repeat(20)).id,
      new HostActivityReference("git-github", "team", "repo", ReferenceKind.Commit, "a".repeat(40)).id
    ], ["1", "9".repeat(20), "a".repeat(40)]);
  });

  it("refuses a run id that isn't a whole number above zero of at most 20 digits, naming the parameter", () => {
    for (const id of ["0", "012", "1.5", "-1", "", "9".repeat(21), "abc"])
      assert.throws(() => new HostActivityReference("git-github", "team", "repo", ReferenceKind.Run, id),
        { name: "HostingArgumentException", parameterName: "id", message: "The argument id is invalid: expected a run id, a whole number above zero of at most 20 digits." }, id);
  });

  it("refuses a commit hash shorter than 7 or longer than 40 digits, with capitals or other letters, naming the parameter", () => {
    for (const id of ["5f8d62", "a".repeat(41), "5F8D627", "5f8d62g", "", "a".repeat(64)])
      assert.throws(() => new HostActivityReference("git-github", "team", "repo", ReferenceKind.Commit, id),
        { name: "HostingArgumentException", parameterName: "id", message: "The argument id is invalid: expected a commit hash of 7 to 40 lowercase hexadecimal digits." }, id);
  });

  it("names a branch by its name, slashes, case and signs kept, and writes it after the repository and a colon", () => {
    const names: readonly string[] = ["main", "feature/greeting", "Feature/Greeting", "fix/#7", "50%", "a.b", "a-", "@a", "lock", "a.lockb", "über/ß"];

    for (const name of names) {
      const branch: HostActivityReference = new HostActivityReference("git-github", "team", "repo", ReferenceKind.Branch, name);
      assert.deepEqual([branch.id, branch.text, HostActivityReference.fromJson(branch.toJson())], [name, `team/repo:${name}`, branch], name);
    }
  });

  it("refuses a branch's name Git doesn't allow, above all one that leaves its place in an address, naming the parameter", () => {
    for (const id of ["", "..", "a/../b", "a..b", ".", ".a", "a/.b", "/a", "a/", "a//b", "a.", "-a", "@", "a@{1}", "a.lock", "a.lock/b", "a b", "a\tb", "a\nb",
      "a\u007f", "a~", "a^", "a:b", "a?", "a*", "a[", "a\\b", "a\ud800"])
      assert.throws(() => new HostActivityReference("git-github", "team", "repo", ReferenceKind.Branch, id),
        { name: "HostingArgumentException", parameterName: "id", message: "The argument id is invalid: expected a branch's name as Git allows it." }, id);
  });

  it("refuses an issue's or a pull request's kind, naming the parameter", () => {
    for (const kind of [ReferenceKind.Issue, ReferenceKind.PullRequest])
      assert.throws(() => new HostActivityReference("git-github", "team", "repo", kind, "7"),
        { name: "HostingArgumentException", parameterName: "kind", message: "The argument kind is invalid: expected Run, Commit or Branch, the kinds of a run, commit or branch reference." }, kind);
  });

  it("refuses a blank host, an owner or repository outside a host's names and a place with a scheme, naming the parameter", () => {
    assert.throws(() => new HostActivityReference(" ", "team", "repo", ReferenceKind.Run, "7"), { name: "HostingArgumentException", parameterName: "host" });
    assert.throws(() => new HostActivityReference("git-github", "..", "repo", ReferenceKind.Run, "7"), { name: "HostingArgumentException", parameterName: "owner" });
    assert.throws(() => new HostActivityReference("git-github", "team", "a/b", ReferenceKind.Run, "7"), { name: "HostingArgumentException", parameterName: "repository" });
    assert.throws(() => new HostActivityReference("git-github", "team", "repo", ReferenceKind.Run, "7", undefined, "https://github.example.com"),
      { name: "HostingArgumentException", parameterName: "place" });
  });

  it("refuses JSON with a field it doesn't define, a kind it doesn't take or a part out of its range, naming the field by its path", () => {
    assert.throws(() => HostActivityReference.fromJson({ ...run.toJson(), number: 7 }), { name: "HostingFieldException", field: "$.number" });
    assert.throws(() => HostActivityReference.fromJson({ ...run.toJson(), kind: "Issue" }), { name: "JsonException", path: "$.kind" });
    assert.throws(() => HostActivityReference.fromJson({ ...commit.toJson(), id: "XYZ1234" }, "$.reference"), { name: "HostingFieldException", field: "$.reference.id" });
    assert.throws(() => HostActivityReference.fromJson({ ...run.toJson(), id: 7 }), { name: "JsonException", path: "$.id" });
  });
});
