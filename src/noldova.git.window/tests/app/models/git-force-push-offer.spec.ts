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
    expect(GitForcePushOffer.of(GitFixtures.folder, GitFixtures.status([], new StatusUpstream("origin/main", 1, 2, false, id))))
      .toEqual(new GitForcePushOffer(GitFixtures.folder, "main", "origin/main", id));
  });

  it("offers nothing without a status, a branch, an upstream ahead or the upstream's commit", () => {
    expect([
      GitForcePushOffer.of(GitFixtures.folder, null),
      GitForcePushOffer.of(GitFixtures.folder, GitFixtures.status([], new StatusUpstream("origin/main", 0, 2, false, id), { branch: null })),
      GitForcePushOffer.of(GitFixtures.folder, GitFixtures.status([], null)),
      GitForcePushOffer.of(GitFixtures.folder, GitFixtures.status([], new StatusUpstream("origin/main", 1, 0, false, id))),
      GitForcePushOffer.of(GitFixtures.folder, GitFixtures.status([], new StatusUpstream("origin/main", 1, 2, false)))
    ]).toEqual([null, null, null, null, null]);
  });

  it("writes its folder, branch, upstream and leased commit as a command's arguments and reads them back", () => {
    const offer: GitForcePushOffer = new GitForcePushOffer(GitFixtures.folder, "feature/kit", "origin/feature/kit", id);

    expect([offer.toJson(), GitForcePushOffer.fromJson(offer.toJson())])
      .toEqual([{ folder: GitFixtures.folder, branch: "feature/kit", upstream: "origin/feature/kit", expected: id }, offer]);
  });

  it("refuses to read arguments that are missing or lack any of the four texts", () => {
    expect(() => GitForcePushOffer.fromJson(null)).toThrow();
    expect(() => GitForcePushOffer.fromJson({ folder: GitFixtures.folder, branch: "main", upstream: "origin/main" })).toThrow();
  });
});
