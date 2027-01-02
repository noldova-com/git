/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { HostAccount, HostAccountEntry, HostAccountList, HostSignIn } from "@noldova/git.hosting.protocol";
import { describe, expect, it } from "vitest";

import { GitHubAccountList } from "../../../src/app/services/github-account-list.ts";

describe("GitHubAccountList", () => {
  const entryOf = (id: number, login: string, place: string | null = null): HostAccountEntry =>
    new HostAccountEntry(id, HostSignIn.signedIn(new HostAccount(login, null, null, [])), place);
  const both = new HostAccountList([entryOf(1, "lee"), entryOf(2, "kim")]);
  const lee = new HostAccountList([entryOf(1, "lee")]);

  it("tells its followers each change with the list known before, also one only shown, and none once they stop or in another window", () => {
    const context = new FakeWindowPartContext();
    const told: unknown[] = [];
    const stop = GitHubAccountList.follow(context, (before, now) => void told.push([before, now, GitHubAccountList.of(context)()]));

    GitHubAccountList.change(context, lee);
    GitHubAccountList.show(context, both);
    GitHubAccountList.change(context, lee);
    GitHubAccountList.change(new FakeWindowPartContext(), both);
    stop();
    GitHubAccountList.change(context, both);

    expect(told).toEqual([[null, lee, lee], [both, lee, lee]]);
    expect(GitHubAccountList.of(context)()).toBe(both);
  });

  it("has lost an account when one signed in to the place no longer is, or when no list was known, whatever happens in another place", () => {
    const waiting = new HostAccountList([entryOf(1, "lee"), new HostAccountEntry(2, HostSignIn.signedOut(), null)]);
    const elsewhere = new HostAccountList([entryOf(1, "lee"), entryOf(2, "kim", "ghe.example.com")]);

    expect([GitHubAccountList.hasLost(both, lee, null), GitHubAccountList.hasLost(both, waiting, null), GitHubAccountList.hasLost(both, elsewhere, null),
      GitHubAccountList.hasLost(null, lee, null)]).toEqual([true, true, true, true]);
    expect([GitHubAccountList.hasLost(lee, both, null), GitHubAccountList.hasLost(both, both, null), GitHubAccountList.hasLost(elsewhere, lee, null),
      GitHubAccountList.hasLost(both, lee, undefined)]).toEqual([false, false, false, false]);
  });
});
