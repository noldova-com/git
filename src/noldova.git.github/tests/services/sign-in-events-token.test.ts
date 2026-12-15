/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { FakeAppWindows, FakeModuleLog, FakeModuleSecrets } from "@noldova/desktop.runtime/testing";
import { HostAccount, SignInState } from "@noldova/git.hosting.protocol";
import { describe, it } from "vitest";

import { GitHubAvatars } from "../../src/services/github-avatars.ts";
import { GitHubDeviceFlow } from "../../src/services/github-device-flow.ts";
import { GitHubSignIn } from "../../src/services/github-sign-in.ts";
import { SignInEventsToken } from "../../src/services/sign-in-events-token.ts";
import { FakeGitHub, KeptSecrets } from "../fixtures/fake-github.fixture.ts";
import { Settle } from "../fixtures/relay-doubles.fixture.ts";

class TokenRig {
  public readonly github: FakeGitHub = new FakeGitHub();
  public readonly secrets: FakeModuleSecrets = new FakeModuleSecrets();
  public readonly signIn: GitHubSignIn = new GitHubSignIn(new GitHubDeviceFlow(this.github.fetch, new GitHubAvatars(this.github.fetch, new FakeModuleLog())), this.secrets,
    new FakeAppWindows(), new FakeModuleLog(), () => undefined);
  public readonly token: SignInEventsToken = new SignInEventsToken(this.signIn);

  public constructor() {
    const kept: string = JSON.stringify({ token: "ghu_events", account: new HostAccount("octocat", null, null, []).toJson() });
    new KeptSecrets(this.secrets).values.set("git-github.signIn", kept);
  }
}

describe("SignInEventsToken", () => {
  it("answers the events sign-in's token once it's signed in, and none before", async () => {
    const rig: TokenRig = new TokenRig();
    rig.github.answer(FakeGitHub.json({ login: "octocat", name: null, avatar_url: null }));
    const signal: AbortSignal = new AbortController().signal;

    const before: string | null = await rig.token.readAsync(signal);
    await rig.signIn.restoreAsync();
    const after: string | null = await rig.token.readAsync(signal);
    await Settle.allAsync();
    rig.signIn.dispose();

    assert.deepEqual([before, after], [null, "ghu_events"]);
  });

  it("has the sign-in check a token the relay refused, which signs out when GitHub refuses it too", async () => {
    const rig: TokenRig = new TokenRig();
    rig.github.answer(FakeGitHub.json({ login: "octocat", name: null, avatar_url: null }), FakeGitHub.json({ message: "Bad credentials" }, 401));
    await rig.signIn.restoreAsync();
    await Settle.allAsync();
    await Settle.allAsync();

    rig.token.recheck("ghu_events");
    await Settle.allAsync();
    await Settle.allAsync();

    assert.equal(rig.signIn.current.state, SignInState.SignedOut);
  });
});
