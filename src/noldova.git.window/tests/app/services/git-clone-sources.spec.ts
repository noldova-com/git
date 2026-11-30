/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal } from "@angular/core";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { HostAccount, HostRepository, HostRepositoryList } from "@noldova/git.hosting.protocol";
import { describe, expect, it } from "vitest";

import { GitHostCardState } from "../../../src/app/enums/git-host-card-state.ts";
import { GitHostFeature } from "../../../src/app/enums/git-host-feature.ts";
import type { IProvidedGitHostAccount } from "../../../src/app/interfaces/i-provided-git-host-account.ts";
import { GitHostCard } from "../../../src/app/models/git-host-card.ts";
import { GitCloneSources } from "../../../src/app/services/git-clone-sources.ts";

function providedOf(context: FakeWindowPartContext, id: string, host: string, features: readonly GitHostFeature[], cards: readonly GitHostCard[]): IProvidedGitHostAccount {
  return { context, account: { id, host, column: host.split(" ")[0] ?? host, mark: "GH", markColor: "#24292f", cards: signal(cards), signIn: Object, features } };
}

function signedIn(account: string | null, login: string | null, title: string = "Kim"): GitHostCard {
  return new GitHostCard(title, "Signed in", GitHostCardState.SignedIn, "Signed in", account, login === null ? null : new HostAccount(login, null, null, []));
}

describe("GitCloneSources", () => {
  it("offers each signed-in account, by its login or its card's title, of the hosts that list repositories to clone", () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const github: IProvidedGitHostAccount = providedOf(context, "git-github.account", "GitHub", [GitHostFeature.CloneList], [signedIn("7", "octocat"),
      signedIn("8", null), new GitHostCard("GitHub", "Signed out", GitHostCardState.SignedOut, "Sign in", "9"), signedIn(null, "nobody"), signedIn("x", "odd"),
      signedIn("0", "zero"), signedIn("1.5", "half")]);
    const azure: IProvidedGitHostAccount = providedOf(context, "git-azure-devops.account", "Azure DevOps", [GitHostFeature.PullRequests], [signedIn("3", "kim")]);

    const sources = GitCloneSources.of([github, azure]);

    expect(sources.map(t => [t.key, t.label, t.host])).toEqual([["git-github.account 7", "octocat · GitHub", "GitHub"], ["git-github.account 8", "Kim · GitHub", "GitHub"]]);
  });

  it("reads an account's repositories from its host's module, named by the part of the host's id before the dot, fresh from the host when asked", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const list: HostRepositoryList = new HostRepositoryList([new HostRepository("team/site", "https://ghe.example.com/team/site.git", true, null, "team", false)], false);
    context.answer("requestAsync", async () => list.toJson());
    const [source] = GitCloneSources.of([providedOf(context, "git-github.enterprise", "GitHub Enterprise", [GitHostFeature.CloneList], [signedIn("12", "kim")])]);

    expect([await source?.readAsync(false), await source?.readAsync(true)]).toEqual([list, list]);
    expect(context.callsOf("requestAsync")).toEqual([["git-github.readRepositories", { account: 12, isFresh: false }],
      ["git-github.readRepositories", { account: 12, isFresh: true }]]);
  });

  it("searches an account's repositories through its host's module, sending the text as typed", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const list: HostRepositoryList = new HostRepositoryList([new HostRepository("team/website", "https://github.com/team/website.git", false, null, "team", true)], true);
    context.answer("requestAsync", async () => list.toJson());
    const [source] = GitCloneSources.of([providedOf(context, "git-github.account", "GitHub", [GitHostFeature.CloneList], [signedIn("7", "kim")])]);

    expect(await source?.searchAsync("Web")).toEqual(list);
    expect(context.callsOf("requestAsync")).toEqual([["git-github.searchRepositories", { account: 7, text: "Web" }]]);
  });
});
