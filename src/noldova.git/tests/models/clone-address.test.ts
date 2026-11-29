/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { CloneAddress } from "../../src/models/clone-address.ts";

describe("CloneAddress", () => {
  const read = (typed: string): readonly [string, boolean] => {
    const address = CloneAddress.of(typed);
    return [address.url, address.heldSecret];
  };

  test("drops the password typed into an https or http address and keeps the user name, the host, the port and the path", () => {
    assert.deepEqual(read("https://person:s3cret@host.example/team/repo.git"), ["https://person@host.example/team/repo.git", true]);
    assert.deepEqual(read("HTTP://person:@host.example:8080/repo"), ["HTTP://person@host.example:8080/repo", true]);
    assert.deepEqual(read("https://:s3cret@host.example/repo"), ["https://host.example/repo", true]);
    assert.deepEqual(read("https://person:p@ss:w@rd@host.example/repo?a=b#c"), ["https://person@host.example/repo?a=b#c", true]);
  });

  test("drops a host token typed as the user name", () => {
    for (const token of ["ghp_abc123", "gho_abc", "ghu_abc", "ghs_abc", "ghr_abc", "github_pat_11ABC_def", "glpat-abc123"])
      assert.deepEqual(read(`https://${token}@host.example/team/repo.git`), ["https://host.example/team/repo.git", true], token);
    assert.deepEqual(read("https://ghp_abc:x-oauth-basic@host.example/repo"), ["https://host.example/repo", true]);
  });

  test("keeps an address with no password or token as typed, also a user name alone, an @ in the path and the other transports", () => {
    for (const typed of [
      "https://host.example/team/repo.git",
      "https://person@host.example/team/repo.git",
      "https://organization@dev.example/organization/project/_git/repo",
      "https://host.example/team/@repo",
      "ssh://git:pass@host.example/team/repo.git",
      "git@host.example:team/repo.git",
      "file:///srv/person:pass@repo.git",
      "C:\\repos\\person:pass@one"
    ])
      assert.deepEqual(read(typed), [typed, false], typed);
  });
});
