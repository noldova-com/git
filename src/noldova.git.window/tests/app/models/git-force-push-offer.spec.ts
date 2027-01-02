/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { StatusUpstream } from "@noldova/git.protocol";
import { describe, expect, it } from "vitest";

import { GitForcePushOffer } from "../../../src/app/models/git-force-push-offer.ts";
import { GitFixtures } from "../../fixtures/git-fixtures.fixture.ts";

describe("GitForcePushOffer", () => {
  const id: string = "89abcdef0123456789abcdef0123456789abcdef";

  it("offers to replace the upstream's commit the status shows while the upstream is ahead, for the folder the status was read in", () => {
    expect(GitForcePushOffer.of(GitFixtures.folder, GitFixtures.status([], new StatusUpstream("origin/main", 1, 2, false, id)), "to"))
      .toEqual(new GitForcePushOffer(GitFixtures.folder, "main", "origin/main", id, "0123456789abcdef0123456789abcdef01234567", "f1", "to"));
  });

  it("offers nothing without a status, a branch, an upstream ahead or the upstream's commit", () => {
    expect([
      GitForcePushOffer.of(GitFixtures.folder, null, "to"),
      GitForcePushOffer.of(GitFixtures.folder, GitFixtures.status([], new StatusUpstream("origin/main", 0, 2, false, id), { branch: null }), "to"),
      GitForcePushOffer.of(GitFixtures.folder, GitFixtures.status([], null), "to"),
      GitForcePushOffer.of(GitFixtures.folder, GitFixtures.status([], new StatusUpstream("origin/main", 1, 0, false, id)), "to"),
      GitForcePushOffer.of(GitFixtures.folder, GitFixtures.status([], new StatusUpstream("origin/main", 1, 2, false)), "to")
    ]).toEqual([null, null, null, null, null]);
  });

  it("matches only the same folder, branch, local and remote commits, upstream and confirmed status", () => {
    const upstream = new StatusUpstream("origin/main", 1, 2, false, id);
    const status = GitFixtures.status([], upstream);
    const offer = GitForcePushOffer.of(GitFixtures.folder, status, "to");
    expect(offer?.matches(GitFixtures.folder, status)).toBe(true);
    expect(offer?.matches("/other", status)).toBe(false);
    for (const changed of [
      null, GitFixtures.status([], upstream, { branch: "other" }), GitFixtures.status([], upstream, { head: id }),
      GitFixtures.status([], upstream, { fingerprint: "other" }), GitFixtures.status([], new StatusUpstream("other/main", 1, 2, false, id)),
      GitFixtures.status([], new StatusUpstream("origin/main", 1, 2, false, status.head))
    ])
      expect(offer?.matches(GitFixtures.folder, changed)).toBe(false);
    expect(GitForcePushOffer.of(GitFixtures.folder, GitFixtures.status([], upstream, { head: null }), "to")).toBeNull();
  });

  it("writes its folder, branch, upstream and leased commit as a command's arguments and reads them back", () => {
    const offer: GitForcePushOffer = new GitForcePushOffer(GitFixtures.folder, "feature/kit", "origin/feature/kit", id, "0123456789abcdef0123456789abcdef01234567", "f1", "to");

    expect([offer.toJson(), GitForcePushOffer.fromJson(offer.toJson())])
      .toEqual([{ folder: GitFixtures.folder, branch: "feature/kit", upstream: "origin/feature/kit", expected: id, head: "0123456789abcdef0123456789abcdef01234567", basedOn: "f1", destination: "to" }, offer]);
  });

  it("offers nothing when where the refused push went couldn't be read, and matches nothing for arguments an older version wrote without it", () => {
    const status = GitFixtures.status([], new StatusUpstream("origin/main", 1, 2, false, id));
    const { destination, ...older }: Record<string, unknown> = { ...GitForcePushOffer.of(GitFixtures.folder, status, "to")?.toJson() };

    expect([destination, GitForcePushOffer.of(GitFixtures.folder, status, null), GitForcePushOffer.fromJson(older).matches(GitFixtures.folder, status)]).toEqual(["to", null, false]);
  });

  it("refuses to read arguments that are missing or lack any required text", () => {
    expect(() => GitForcePushOffer.fromJson(null)).toThrow();
    expect(() => GitForcePushOffer.fromJson({ folder: GitFixtures.folder, branch: "main", upstream: "origin/main" })).toThrow();
  });
});
