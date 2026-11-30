/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { HostRepository } from "@noldova/git.hosting.protocol";
import { describe, expect, it } from "vitest";

import { GitCloneGroup } from "../../../src/app/models/git-clone-group.ts";

describe("GitCloneGroup", () => {
  it("names a repository without its owner's part, and keeps a name that doesn't start with the owner whole", () => {
    const site: HostRepository = new HostRepository("team/site", "https://github.com/team/site.git", false, null, "team", false);
    const nested: HostRepository = new HostRepository("team/web/site", "https://example.com/team/web/site.git", false, null, "team", false);
    const other: HostRepository = new HostRepository("teamwork/site", "https://github.com/teamwork/site.git", false, null, "team", false);
    const group: GitCloneGroup = new GitCloneGroup("team", "list-owner-0", [site, nested, other], 3);

    expect([group.owner, group.id, group.rows.length, group.first, ...[site, nested, other].map(t => group.nameOf(t))])
      .toEqual(["team", "list-owner-0", 3, 3, "site", "web/site", "teamwork/site"]);
  });
});
