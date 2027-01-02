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

import { AzureDevOpsAccountList } from "../../../src/app/services/azure-devops-account-list.ts";

describe("AzureDevOpsAccountList", () => {
  const entryOf = (id: number, login: string, place: string | null = "dev.azure.com/fabrikam"): HostAccountEntry =>
    new HostAccountEntry(id, HostSignIn.signedIn(new HostAccount(login, null, null, [])), place);
  const both = new HostAccountList([entryOf(1, "lee"), entryOf(2, "kim")]);
  const lee = new HostAccountList([entryOf(1, "lee")]);

  it("tells its followers each change with the list known before, also one only shown, and none once they stop or in another window", () => {
    const context = new FakeWindowPartContext();
    const told: unknown[] = [];
    const stop = AzureDevOpsAccountList.follow(context, (before, now) => void told.push([before, now, AzureDevOpsAccountList.of(context)()]));

    AzureDevOpsAccountList.change(context, lee);
    AzureDevOpsAccountList.show(context, both);
    AzureDevOpsAccountList.change(context, lee);
    AzureDevOpsAccountList.change(new FakeWindowPartContext(), both);
    stop();
    AzureDevOpsAccountList.change(context, both);

    expect(told).toEqual([[null, lee, lee], [both, lee, lee]]);
    expect(AzureDevOpsAccountList.of(context)()).toBe(both);
  });

  it("has lost an account when one signed in to the place no longer is, or when no list was known, whatever happens in another place", () => {
    const waiting = new HostAccountList([entryOf(1, "lee"), new HostAccountEntry(2, HostSignIn.signedOut(), "dev.azure.com/fabrikam")]);
    const elsewhere = new HostAccountList([entryOf(1, "lee"), entryOf(2, "kim", "dev.azure.com/contoso")]);

    expect([AzureDevOpsAccountList.hasLost(both, lee, "fabrikam"), AzureDevOpsAccountList.hasLost(both, waiting, "fabrikam"), AzureDevOpsAccountList.hasLost(both, elsewhere, "fabrikam"),
      AzureDevOpsAccountList.hasLost(null, lee, "fabrikam")]).toEqual([true, true, true, true]);
    expect([AzureDevOpsAccountList.hasLost(lee, both, "fabrikam"), AzureDevOpsAccountList.hasLost(both, both, "fabrikam"), AzureDevOpsAccountList.hasLost(elsewhere, lee, "fabrikam"),
      AzureDevOpsAccountList.hasLost(both, lee, undefined)]).toEqual([false, false, false, false]);
  });
});
