/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { HostReference, ReferenceKind } from "@noldova/git.hosting.protocol";
import { describe, expect, it } from "vitest";

import { GitHubReferenceLink } from "../../../src/app/models/github-reference-link.ts";

describe("GitHubReferenceLink", () => {
  it("holds the reference and its kind, keyed by its text in lower case", () => {
    const reference: HostReference = new HostReference("git-github", "Octocat", "Hello.World_2", 42);
    const link: GitHubReferenceLink = new GitHubReferenceLink(reference, ReferenceKind.PullRequest);

    expect([link.reference, link.kind, link.key]).toEqual([reference, ReferenceKind.PullRequest, "octocat/hello.world_2#42"]);
  });

  it("keys a GitHub Enterprise reference by its server and its text, apart from github.com's of the same text", () => {
    const github: HostReference = new HostReference("git-github", "Octocat", "site", 3);
    const enterprise: HostReference = new HostReference("git-github", "Octocat", "site", 3, undefined, "ghe.example.com");

    expect([GitHubReferenceLink.keyOf(github), GitHubReferenceLink.keyOf(enterprise), new GitHubReferenceLink(enterprise, ReferenceKind.PullRequest).key])
      .toEqual(["Octocat/site#3", "ghe.example.com/Octocat/site#3", "ghe.example.com/octocat/site#3"]);
  });
});
