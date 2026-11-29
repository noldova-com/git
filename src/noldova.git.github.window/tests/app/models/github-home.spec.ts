/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { describe, expect, it } from "vitest";

import { GitHubHome } from "../../../src/app/models/github-home.ts";

describe("GitHubHome", () => {
  it("is keyed by its path on github.com, and by its server and path on a GitHub Enterprise server", () => {
    expect([new GitHubHome("noldova-com/teamrun").key, new GitHubHome("example-owner/example-repository", "ghe.example.com").key])
      .toEqual(["noldova-com/teamrun", "ghe.example.com/example-owner/example-repository"]);
  });
});
