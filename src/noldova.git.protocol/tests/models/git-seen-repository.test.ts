/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it, test } from "vitest";

import { RemoteTransport } from "../../src/enums/remote-transport.ts";
import { GitRemote } from "../../src/models/git-remote.ts";
import { GitSeenRepository } from "../../src/models/git-seen-repository.ts";
import { GitStatus } from "../../src/models/git-status.ts";
import { StatusUpstream } from "../../src/models/status-upstream.ts";

describe("GitSeenRepository", () => {
  const head = "a".repeat(40);
  const upstreamId = "b".repeat(40);
  const remoteAt = (location: string | null): GitRemote => new GitRemote("origin", "host.example", "team/repo", RemoteTransport.Ssh, undefined, location);
  const statusOf = (repository: string | null, branch: string | null, commit: string | null, upstream: StatusUpstream | null, remote: GitRemote | null): GitStatus =>
    new GitStatus(branch, commit, upstream, [], false, "f", null, remote, 0, null, false, undefined, repository);
  const upstream = new StatusUpstream("origin/main", 1, 0, false, upstreamId);
  const shown = statusOf("r1", "main", head, upstream, remoteAt("4f2a"));

  it("takes the repository, branch and commit of a status, with the upstream, its commit and the addresses for an action on the remote, and reads back the same", () => {
    const [local, whole] = [GitSeenRepository.of(shown), GitSeenRepository.withRemoteOf(shown)];

    assert.deepEqual(local.toJson(), { repository: "r1", branch: "main", head, upstream: null, upstreamId: null, location: null });
    assert.deepEqual(whole.toJson(), { repository: "r1", branch: "main", head, upstream: "origin/main", upstreamId, location: "4f2a" });
    assert.deepEqual(GitSeenRepository.withRemoteOf(statusOf(null, null, null, null, null)), new GitSeenRepository(null, null, null));
    for (const seen of [local, whole])
      assert.deepEqual(GitSeenRepository.fromJson(JSON.parse(JSON.stringify(seen.toJson()))), seen);
  });

  test.each([
    ["nothing", shown, true, true], ["the repository", statusOf("r2", "main", head, upstream, remoteAt("4f2a")), false, false],
    ["the branch", statusOf("r1", "topic", head, upstream, remoteAt("4f2a")), false, false], ["the commit", statusOf("r1", "main", upstreamId, upstream, remoteAt("4f2a")), false, false],
    ["the upstream", statusOf("r1", "main", head, new StatusUpstream("origin/next", 1, 0, false, upstreamId), remoteAt("4f2a")), true, false],
    ["the upstream's commit", statusOf("r1", "main", head, new StatusUpstream("origin/main", 1, 0, false, head), remoteAt("4f2a")), true, false],
    ["the addresses", statusOf("r1", "main", head, upstream, remoteAt("9c1e")), true, false], ["the remote", statusOf("r1", "main", head, upstream, null), true, false]
  ])("still holds for an action in the repository, and for one on its remote, once %s changed", (_name, now, isLocal, isWhole) => {
    assert.deepEqual([GitSeenRepository.of(shown).isStill(now), GitSeenRepository.withRemoteOf(shown).isStill(now)], [isLocal, isWhole]);
  });

  it("refuses an empty text, a shortened commit, a missing field and an unknown one, naming its path", () => {
    const json = GitSeenRepository.withRemoteOf(shown).toJson();

    for (const field of ["repository", "branch", "upstream", "location"])
      assert.throws(() => GitSeenRepository.fromJson({ ...json, [field]: "" }, "$.seen"), { name: "ProtocolFieldException", field: `$.seen.${field}` });
    for (const field of ["head", "upstreamId"])
      assert.throws(() => GitSeenRepository.fromJson({ ...json, [field]: "abc" }), { name: "ProtocolFieldException", field: `$.${field}` });
    assert.throws(() => GitSeenRepository.fromJson({ repository: null }), { name: "JsonException", path: "$.branch" });
    assert.throws(() => GitSeenRepository.fromJson({ ...json, url: "x" }), { name: "ProtocolFieldException", field: "$.url" });
  });
});
