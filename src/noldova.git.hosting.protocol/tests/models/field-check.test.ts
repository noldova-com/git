/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */


import assert from "node:assert/strict";

import { JsonReader } from "@noldova/context.json";
import { describe, it } from "vitest";

import { CheckState } from "../../src/enums/check-state.ts";
import { FieldCheck } from "../../src/models/field-check.ts";

interface IArgumentFailure {
  readonly name: string;
  readonly parameterName: string;
  readonly message: string;
}

interface IFieldFailure {
  readonly name: string;
  readonly field: string;
  readonly message: string;
}

describe("FieldCheck", () => {
  const reader = JsonReader.fromValue({ kept: "a", missing: null, state: "Queued", child: { a: 1 } }, "$.item");
  const argument = (parameterName: string, expectation: string): IArgumentFailure =>
    ({ name: "HostingArgumentException", parameterName, message: `The argument ${parameterName} is invalid: expected ${expectation}.` });
  const field = (path: string, expectation: string): IFieldFailure =>
    ({ name: "HostingFieldException", field: path, message: `The field ${path} is invalid: expected ${expectation}.` });

  it("names a parameter without a reader, and a field by its path with one", () => {
    assert.throws(() => FieldCheck.fail("title", "a title"), argument("title", "a title"));
    assert.throws(() => FieldCheck.fail("title", "a title", reader), field("$.item.title", "a title"));
  });

  it("names a field that isn't a plain name in brackets, as the reader does", () => {
    const dotted = JsonReader.fromValue({ "host.login": 1 }, "$.item");
    assert.throws(() => FieldCheck.fail("host.login", "a login", dotted), field('$.item["host.login"]', "a login"));
    assert.throws(() => FieldCheck.refuseUnknownFields(dotted, []), field('$.item["host.login"]', "none, since the model doesn't define it"));
    assert.throws(() => dotted.readString("host.login"), { name: "JsonException", path: '$.item["host.login"]' });
  });

  it("refuses the first field it doesn't know", () => {
    assert.doesNotThrow(() => FieldCheck.refuseUnknownFields(reader, ["kept", "missing", "state", "child"]));
    assert.throws(() => FieldCheck.refuseUnknownFields(reader, ["kept", "missing", "state"]), field("$.item.child", "none, since the model doesn't define it"));
  });

  it("reads a nullable model and a nullable member, null as null", () => {
    assert.deepEqual(FieldCheck.readNullableModel(reader, "child", (value, path) => [value, path]), [{ a: 1 }, "$.item.child"]);
    assert.equal(FieldCheck.readNullableModel(reader, "missing", () => "read"), null);
    assert.equal(FieldCheck.readNullableMember(reader, "state", [CheckState.Queued]), CheckState.Queued);
    assert.equal(FieldCheck.readNullableMember(reader, "missing", [CheckState.Queued]), null);
    assert.throws(() => FieldCheck.readNullableMember(reader, "state", [CheckState.Failed]), { name: "JsonException", path: "$.item.state" });
  });

  it("requires a member of a list, answering it, and names the members it takes", () => {
    assert.equal(FieldCheck.requireMember("Queued", [CheckState.Queued, CheckState.Failed], "state"), CheckState.Queued);
    assert.throws(() => FieldCheck.requireMember("Skipped", [CheckState.Queued, CheckState.Failed], "state"), argument("state", "one of Queued, Failed"));
    assert.throws(() => FieldCheck.requireMember("Skipped", [CheckState.Queued], "state", reader), field("$.item.state", "one of Queued"));
  });

  it("requires a text that isn't blank, a whole number above zero and a count of zero or more", () => {
    assert.doesNotThrow(() => FieldCheck.requireText("a", "title"));
    for (const value of ["", " ", "\t"])
      assert.throws(() => FieldCheck.requireText(value, "title"), argument("title", "a text that isn't blank"));
    assert.doesNotThrow(() => FieldCheck.requirePositive(1, "number"));
    for (const value of [0, -1, 1.5, 2 ** 53])
      assert.throws(() => FieldCheck.requirePositive(value, "number"), argument("number", "a whole number above zero"));
    assert.doesNotThrow(() => FieldCheck.requireCount(0, "comments"));
    for (const value of [-1, 0.5, 2 ** 53])
      assert.throws(() => FieldCheck.requireCount(value, "comments"), argument("comments", "a whole number, zero or more"));
  });

  it("takes a start and a finish time that are missing, or in order once finished, and refuses the rest", () => {
    const refusal: string = "a finish time only once it has finished, no earlier than its start";
    assert.doesNotThrow(() => FieldCheck.requireTimes(CheckState.Queued, null, null));
    assert.doesNotThrow(() => FieldCheck.requireTimes(CheckState.Running, 1, null));
    for (const state of [CheckState.Succeeded, CheckState.Failed, CheckState.Neutral]) {
      assert.doesNotThrow(() => FieldCheck.requireTimes(state, 5, 5));
      assert.doesNotThrow(() => FieldCheck.requireTimes(state, null, 1));
      assert.doesNotThrow(() => FieldCheck.requireTimes(state, 1, null));
      assert.throws(() => FieldCheck.requireTimes(state, 6, 5), argument("finishedAt", refusal));
    }
    for (const state of [CheckState.Queued, CheckState.Running])
      assert.throws(() => FieldCheck.requireTimes(state, 1, 2), argument("finishedAt", refusal));
    assert.throws(() => FieldCheck.requireTimes(CheckState.Running, 0, null), argument("startedAt", "a whole number above zero"));
    assert.throws(() => FieldCheck.requireTimes(CheckState.Failed, null, 0), argument("finishedAt", "a whole number above zero"));
  });

  it("requires a job id that can stand in an address as it is", () => {
    for (const value of ["159561235354", "0b1c2d3e-0000-4000-8000-123456789abc", "a".repeat(64)])
      assert.doesNotThrow(() => FieldCheck.requireJobId(value, "id"));
    for (const value of ["", "a".repeat(65), "1/2", "..", "1?x", "1 2", "1\n"])
      assert.throws(() => FieldCheck.requireJobId(value, "id"), argument("id", "a job id, at most 64 letters, digits and '-'"));
  });

  it("takes what was cancelled only when it ended without a verdict", () => {
    for (const state of Object.values(CheckState)) {
      assert.doesNotThrow(() => FieldCheck.requireCancelled(false, state));
      if (state === CheckState.Neutral)
        assert.doesNotThrow(() => FieldCheck.requireCancelled(true, state));
      else
        assert.throws(() => FieldCheck.requireCancelled(true, state), argument("isCancelled", "false, since only what ended without a verdict can be cancelled"));
    }
  });

  it("requires a name and a path of a host's names, none of them '.' or '..'", () => {
    for (const value of ["hello-world", "a.b_c", "..."])
      assert.doesNotThrow(() => FieldCheck.requireName(value, "repository"));
    for (const value of ["", ".", "..", "a/b", "a b"])
      assert.throws(() => FieldCheck.requireName(value, "repository"), argument("repository", "a name of letters, digits, '.', '_' and '-', other than '.' and '..'"));
    for (const value of ["octocat", "group/sub/project", "fabrikam/Sample%20Project/_git/site", "a/%C3%A9t%c3%a9", "a/.%2ex"])
      assert.doesNotThrow(() => FieldCheck.requirePath(value, "owner"));
    for (const value of ["", "/a", "a/", "a//b", "a/../b", "./a", "a/.", "a b", "a/%2e", "%2E%2e/a", "a/.%2E", "a/%2", "a/%zz", "a/%", "a%2F..", "a%5c..", "a/b%2fc"])
      assert.throws(() => FieldCheck.requirePath(value, "owner"), argument("owner", "names of letters, digits, '.', '_', '-' and percent escapes such as '%20' but not of '/' or '\\' joined by '/', none of them '.' or '..', '%2e' counting as a dot"));
  });

  it("requires a full commit hash, a data image avatar and an https address without a user", () => {
    for (const value of ["a".repeat(40), "b".repeat(64)])
      assert.doesNotThrow(() => FieldCheck.requireCommit(value, "headCommit"));
    for (const value of ["a".repeat(39), "A".repeat(40), "a".repeat(41)])
      assert.throws(() => FieldCheck.requireCommit(value, "headCommit"), argument("headCommit", "a full commit hash, 40 or 64 lowercase hexadecimal digits"));
    assert.doesNotThrow(() => FieldCheck.requireAvatar(`data:image/png;base64,${"A".repeat(87_384)}`, "avatar"));
    for (const value of ["data:image/png;base64,", `data:image/png;base64,${"A".repeat(87_388)}`, "data:image/svg+xml;base64,PHN2Zy8+"])
      assert.throws(() => FieldCheck.requireAvatar(value, "avatar"),
        argument("avatar", "a PNG, JPEG, GIF or WebP image of at most 64 KiB as a base64 data address"));
    assert.doesNotThrow(() => FieldCheck.requireHttps("https://example.invalid/page", "url"));
    for (const value of ["http://example.invalid", "example.invalid", "https://user@example.invalid", "https://:secret@example.invalid"])
      assert.throws(() => FieldCheck.requireHttps(value, "url"), argument("url", "an https address with no user name or password"), value);
  });
});
