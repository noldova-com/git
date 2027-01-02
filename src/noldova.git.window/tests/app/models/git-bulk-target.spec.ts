/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { GitPushDestination, GitRemote, type GitStatus, RemoteTransport, StatusUpstream } from "@noldova/git.protocol";
import { describe, expect, it } from "vitest";

import { GitBulkTarget } from "../../../src/app/models/git-bulk-target.ts";
import { GitFixtures } from "../../fixtures/git-fixtures.fixture.ts";

describe("GitBulkTarget", () => {
  const remote: GitRemote = new GitRemote("origin", "github.com", "example-owner/site", RemoteTransport.Https);

  it("keeps a repository's folder, name and shown status, and the destination a push was asked for", () => {
    const status: GitStatus = GitFixtures.status([], new StatusUpstream("origin/main", 1, 0, false), { remote });
    const target: GitBulkTarget = new GitBulkTarget("/work/site", "site", status);
    const to: GitPushDestination = new GitPushDestination("to");

    expect([target.folder, target.repository, target.status, target.upstream, target.destination]).toEqual(["/work/site", "site", status, "origin/main", null]);
    expect(target.withDestination(to)).toEqual(new GitBulkTarget("/work/site", "site", status, to));
  });

  it.each([
    ["no status was read", null, null], ["the branch follows none", remote, null], ["the branch follows a branch of the repository itself", remote, "main"],
    ["the branch follows another remote", remote, "upstream/main"], ["the repository has no remote", null, "origin/main"]
  ] as const)("has no upstream to push to when %s", (name, of, upstream) => {
    const status: GitStatus | null = name === "no status was read" ? null
      : GitFixtures.status([], Object.isNull(upstream) ? null : new StatusUpstream(upstream, 1, 0, false), { remote: of });

    expect(new GitBulkTarget("/work/site", "site", status).upstream).toBeNull();
  });
});
