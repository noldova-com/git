/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { HostActivityReference, ReferenceKind } from "@noldova/git.hosting.protocol";
import { describe, expect, it } from "vitest";

import { RunDocument } from "../../../src/app/models/run-document.ts";

describe("RunDocument", () => {
  it("names a run's document by its server, repository and id, and reads the reference back", () => {
    const runs: readonly HostActivityReference[] = [null, "ghe.example.com", "ghe.example.com:8443"]
      .map(t => new HostActivityReference("git-github", "octocat", "hello.world", ReferenceKind.Run, "30433642", undefined, t));

    const instances: readonly string[] = runs.map(t => RunDocument.instanceOf(t));

    expect([instances, instances.map(t => RunDocument.referenceOf(t))]).toEqual([["github.com/octocat/hello.world/30433642",
      "ghe.example.com/octocat/hello.world/30433642", "ghe.example.com:8443/octocat/hello.world/30433642"], runs]);
  });

  it("reads no reference from an instance with a part missing, too many or malformed, or one that would lead to another address", () => {
    const instances: readonly string[] = ["", "github.com/octocat/hello-world", "github.com/octocat/hello-world/0", "github.com/octocat/hello-world/1/2",
      "github.com/octocat/hello-world/x", "github.com/octocat/../1", "GitHub.com/octocat/hello-world/1", "kim@github.com/octocat/hello-world/1",
      "github.com/octocat/hello-world/1?a", "github.com/octocat/hello-world/1#a", "github.com/octo cat/hello-world/1"];

    expect(instances.map(t => RunDocument.referenceOf(t))).toEqual(instances.map(() => null));
  });
});
