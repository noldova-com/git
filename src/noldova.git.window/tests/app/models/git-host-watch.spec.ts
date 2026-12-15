/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { describe, expect, it } from "vitest";

import { GitHostWatch } from "../../../src/app/models/git-host-watch.ts";
import { QuietListener } from "../../fixtures/quiet-listener.fixture.ts";

describe("GitHostWatch", () => {
  it("is the watch of its own host, path and listener only", () => {
    const listener: QuietListener = new QuietListener();
    const watch: GitHostWatch = new GitHostWatch("github.com", "octocat/hello-world", listener);

    expect([watch.host, watch.path, watch.listener]).toEqual(["github.com", "octocat/hello-world", listener]);
    expect([watch.is("github.com", "octocat/hello-world", listener), watch.is("gitlab.com", "octocat/hello-world", listener), watch.is("github.com", "octocat/other", listener),
      watch.is("github.com", "octocat/hello-world", new QuietListener())]).toEqual([true, false, false, false]);
  });
});
