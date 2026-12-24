/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { HostActivityReference, ReferenceKind } from "@noldova/git.hosting.protocol";
import { describe, expect, it } from "vitest";

import { RunJobLink } from "../../../src/app/models/run-job-link.ts";

describe("RunJobLink", () => {
  it("reads the run and the job a check's link names, on GitHub and on a GitHub Enterprise server", () => {
    const linkOf = (place: string | null): RunJobLink =>
      new RunJobLink(new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Run, "7", undefined, place), "8");

    expect([RunJobLink.of("https://github.com/octocat/hello-world/actions/runs/7/job/8"), RunJobLink.of("https://github.com/octocat/hello-world/actions/runs/7/job/8/?pr=3#step:4:1"),
      RunJobLink.of("https://ghe.example.com/octocat/hello-world/actions/runs/7/job/8")]).toEqual([linkOf(null), linkOf(null), linkOf("ghe.example.com")]);
  });

  it("reads none from another app's link, a run without a job, a job that isn't a number or another page", () => {
    const urls: readonly string[] = ["https://ci.example.com/build/8", "https://github.com/octocat/hello-world/actions/runs/7", "https://github.com/octocat/hello-world/actions/runs/7/job/x",
      "https://github.com/octocat/hello-world/runs/8", "https://github.com/octocat/hello-world/pull/7", "http://github.com/octocat/hello-world/actions/runs/7/job/8", "not a link"];

    expect(urls.map(t => RunJobLink.of(t))).toEqual(urls.map(() => null));
  });
});
