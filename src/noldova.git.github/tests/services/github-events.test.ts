/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import "@noldova/context.core";
import { JsonReader, type JsonValue } from "@noldova/context.json";
import { FailureCode } from "@noldova/desktop.protocol";
import { ClientClosure, MethodFailureException, RequestContext } from "@noldova/desktop.runtime";
import { DeviceCode, HostAccount, HostSignIn } from "@noldova/git.hosting.protocol";
import { afterEach, describe, it, vi } from "vitest";

import { RuntimePart } from "../../src/api/index.ts";
import { EventsOptions } from "../../src/models/events-options.ts";
import { FakeGitHub } from "../fixtures/fake-github.fixture.ts";
import { MockClock } from "../fixtures/mock-clock.fixture.ts";
import { DoubleSockets, DoubleTimers, Settle } from "../fixtures/relay-doubles.fixture.ts";
import { RuntimeContext } from "../fixtures/runtime-context.fixture.ts";

const grant = { device_code: "3584d83530557fdd1f46af8289938c8ef79f9dc5", user_code: "WDJB-MJHT", verification_uri: "https://github.com/login/device",
  expires_in: 900, interval: 5 };
const on: EventsOptions = new EventsOptions("Iv23liEventsApp", "wss://events.example.com/live");
const repository = { host: "github.com", path: "octocat/hello-world" };

class EventsRig {
  public readonly github: FakeGitHub = new FakeGitHub();
  public readonly context: RuntimeContext = new RuntimeContext();
  public readonly sockets: DoubleSockets = new DoubleSockets();
  public readonly timers: DoubleTimers = new DoubleTimers();
  public readonly part: RuntimePart;

  public constructor(options: EventsOptions = on) {
    vi.stubGlobal("fetch", this.github.fetch);
    this.part = new RuntimePart(options, this.sockets, this.timers);
  }

  public async callAsync(name: string, payload: JsonValue = null, connection: number = 1, window: number | null = 3): Promise<JsonValue> {
    const handler = this.context.methods.get(name);
    assert.ok(!Object.isUndefined(handler), `${name} isn't registered.`);
    return handler.handleAsync(new RequestContext("git-github", payload, new AbortController().signal, connection, window));
  }

  public keepEventsToken(): void {
    const kept: string = JSON.stringify({ token: "ghu_events", account: new HostAccount("octocat", null, null, []).toJson() });
    this.context.secrets.values.set("git-github.eventsSignIn", kept);
  }
}

describe("GitHubEvents", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("answers no events sign-in and refuses to start one while the events app or the relay isn't set, and follows no repository", async () => {
    const rigs: EventsRig[] = [new EventsRig(EventsOptions.shipped), new EventsRig(new EventsOptions("Iv23liEventsApp", "")),
      new EventsRig(new EventsOptions("", "wss://x"))];
    const answers: unknown[] = [];

    for (const rig of rigs) {
      await rig.part.activateAsync(rig.context.fake);
      answers.push(await rig.callAsync("git-github.readEventsSignIn"), await rig.callAsync("git-github.readEventsState"), await rig.callAsync("git-github.watchEvents", repository));
      for (const name of ["git-github.startEventsSignIn", "git-github.cancelEventsSignIn", "git-github.signOutEvents"])
        answers.push(await rig.callAsync(name).then(() => null, (error: unknown) => error instanceof MethodFailureException ? error.failure.code : error));
      await rig.part.deactivateAsync();
    }

    assert.deepEqual(answers, Array.from({ length: 3 }, () => [null, null, null, FailureCode.Unavailable, FailureCode.Unavailable, FailureCode.Unavailable]).flat());
    assert.deepEqual(rigs.map(t => t.sockets.opened.length), [0, 0, 0]);
  });

  it("signs in to the events app with its own client id and secret, apart from the account sign-in, and publishes each change", async () => {
    MockClock.use(1_800_000_000_000);
    const rig: EventsRig = new EventsRig();
    rig.github.answer(FakeGitHub.json(grant));

    await rig.part.activateAsync(rig.context.fake);
    const answers: JsonValue[] = [await rig.callAsync("git-github.readEventsSignIn"), await rig.callAsync("git-github.startEventsSignIn"),
      await rig.callAsync("git-github.cancelEventsSignIn"), await rig.callAsync("git-github.signOutEvents")];
    await rig.part.deactivateAsync();

    const waiting = HostSignIn.waiting(new DeviceCode("WDJB-MJHT", "https://github.com/login/device", 1_800_000_900_000)).toJson();
    assert.deepEqual(answers, [HostSignIn.signedOut().toJson(), waiting, HostSignIn.signedOut().toJson(), HostSignIn.signedOut().toJson()]);
    assert.deepEqual(rig.github.requests[0]?.body, { client_id: "Iv23liEventsApp" });
    assert.deepEqual([rig.context.events.get("git-github.eventsSignInChanged"), rig.context.events.get("git-github.signInChanged")],
      [[waiting, HostSignIn.signedOut().toJson()], []]);
  });

  it("follows a github.com repository a window watches with the kept events token, counts watches per window, and drops a closed window's", async () => {
    const rig: EventsRig = new EventsRig();
    rig.keepEventsToken();
    const account: string = JSON.stringify({ token: "gho_octocat", account: new HostAccount("octocat", null, null, ["repo"]).toJson() });
    rig.context.secrets.values.set("git-github.signIn", account);
    rig.github.answer(FakeGitHub.json({ login: "octocat", name: null, avatar_url: null }, 200, { "X-OAuth-Scopes": "repo" }),
      FakeGitHub.json({ login: "octocat", name: null, avatar_url: null }), FakeGitHub.json({ id: 1296269 }));

    await rig.part.activateAsync(rig.context.fake);
    await rig.callAsync("git-github.watchEvents", repository);
    await rig.callAsync("git-github.watchEvents", repository, 1, 4);
    await rig.callAsync("git-github.watchEvents", { host: "github.example.com", path: "octocat/hello-world" });
    await Settle.allAsync();
    await Settle.allAsync();
    const socket = rig.sockets.last;
    socket.handler.opened();
    socket.answer({ authenticated: { server: "github.com" } });
    socket.answer({ subscribed: { server: "github.com", repositories: ["1296269"], refused: [] } });
    socket.answer({ v: 1, server: "github.com", repository: "1296269", kind: "checks", pullRequest: null, commit: null, run: null, issue: null });
    await rig.callAsync("git-github.unwatchEvents", repository);
    await rig.callAsync("git-github.unwatchEvents", repository);
    const stillOpen: boolean = !socket.isClosed;
    await rig.context.fake.raiseClientClosedAsync(new ClientClosure(1, 4));
    await rig.part.deactivateAsync();

    assert.deepEqual([rig.sockets.opened.length, socket.address, stillOpen, socket.isClosed], [1, "wss://events.example.com/live", true, true]);
    assert.deepEqual(socket.sent, [{ authenticate: { v: 1, server: "github.com", token: "ghu_events" } },
      { subscribe: { server: "github.com", repositories: ["1296269"] } }, { unsubscribe: { server: "github.com", repositories: ["1296269"] } }]);
    assert.deepEqual(rig.context.events.get("git-github.eventsChanged"), [{ host: "github.com", covered: ["octocat/hello-world"], isOverLimit: false },
      { host: "github.com", covered: [], isOverLimit: false }]);
    assert.deepEqual(rig.context.events.get("git-github.eventsNoticed"),
      [{ host: "github.com", path: "octocat/hello-world", kind: "Checks", pullRequest: null, commit: null, run: null, issue: null }]);
  });

  it("stays signed in when the relay refuses the events token but GitHub still accepts it, and signs out when GitHub refuses it too", async () => {
    const rig: EventsRig = new EventsRig();
    rig.keepEventsToken();
    const user = { login: "octocat", name: null, avatar_url: null };
    rig.github.answer(FakeGitHub.json(user), FakeGitHub.json(user), FakeGitHub.json({ message: "Bad credentials" }, 401));
    await rig.part.activateAsync(rig.context.fake);
    await Settle.allAsync();
    await Settle.allAsync();
    await rig.callAsync("git-github.watchEvents", repository);
    const states: unknown[] = [];

    for (let index = 0; index < 2; index++) {
      await Settle.allAsync();
      await Settle.allAsync();
      rig.sockets.last.handler.opened();
      rig.sockets.last.handler.closed(4001);
      await Settle.allAsync();
      await Settle.allAsync();
      states.push(JsonReader.fromValue(await rig.callAsync("git-github.readEventsSignIn")).readString("state"));
      if (index === 0)
        rig.timers.fire();
    }
    await rig.part.deactivateAsync();

    assert.deepEqual(states, ["SignedIn", "SignedOut"]);
    assert.deepEqual(rig.github.urls(), ["https://api.github.com/user", "https://api.github.com/user", "https://api.github.com/user"]);
  });

  it("says that the person can read more repositories than the relay takes, once, until it connects", async () => {
    const rig: EventsRig = new EventsRig();
    rig.keepEventsToken();
    const user = { login: "octocat", name: null, avatar_url: null };
    rig.github.answer(FakeGitHub.json(user), FakeGitHub.json(user));
    await rig.part.activateAsync(rig.context.fake);
    await Settle.allAsync();
    await Settle.allAsync();
    await rig.callAsync("git-github.watchEvents", repository);
    const states: JsonValue[] = [];

    for (const end of [4005, 4005, null]) {
      await Settle.allAsync();
      await Settle.allAsync();
      rig.sockets.last.handler.opened();
      if (Object.isNull(end))
        rig.sockets.last.answer({ authenticated: { server: "github.com" } });
      else {
        rig.sockets.last.handler.closed(end);
        rig.timers.fire();
      }
      states.push(await rig.callAsync("git-github.readEventsState"));
    }
    await rig.part.deactivateAsync();

    const [over, connected] = [{ host: "github.com", covered: [], isOverLimit: true }, { host: "github.com", covered: [], isOverLimit: false }];
    assert.deepEqual(states, [over, over, connected]);
    assert.deepEqual(rig.context.events.get("git-github.eventsChanged"), [over, connected]);
  });

  it("forgets that the person can read too many repositories once they sign out of the events app", async () => {
    const rig: EventsRig = new EventsRig();
    rig.keepEventsToken();
    rig.github.answer(FakeGitHub.json({ login: "octocat", name: null, avatar_url: null }));
    await rig.part.activateAsync(rig.context.fake);
    await Settle.allAsync();
    await Settle.allAsync();
    await rig.callAsync("git-github.watchEvents", repository);
    await Settle.allAsync();
    rig.sockets.last.handler.opened();
    rig.sockets.last.handler.closed(4005);

    await rig.callAsync("git-github.signOutEvents");
    const state: JsonValue = await rig.callAsync("git-github.readEventsState");
    await rig.part.deactivateAsync();

    const [over, normal] = [{ host: "github.com", covered: [], isOverLimit: true }, { host: "github.com", covered: [], isOverLimit: false }];
    assert.deepEqual([state, rig.context.events.get("git-github.eventsChanged")], [normal, [over, normal]]);
  });

  it("looks a repository it couldn't read up again as soon as the person's accounts change", async () => {
    const rig: EventsRig = new EventsRig();
    rig.keepEventsToken();
    rig.github.answer(FakeGitHub.json({ login: "octocat", name: null, avatar_url: null }), FakeGitHub.json(grant));
    await rig.part.activateAsync(rig.context.fake);
    await Settle.allAsync();
    await Settle.allAsync();
    await rig.callAsync("git-github.watchEvents", repository);
    await Settle.allAsync();
    rig.sockets.last.handler.opened();
    rig.sockets.last.answer({ authenticated: { server: "github.com" } });
    await Settle.allAsync();
    const before: readonly boolean[] = rig.timers.started.map(t => t.isStopped);

    await rig.callAsync("git-github.startSignIn");
    await Settle.allAsync();
    const after: readonly boolean[] = rig.timers.started.map(t => t.isStopped);
    await rig.part.deactivateAsync();

    assert.deepEqual([before, after], [[false], [true, false]]);
  });

  it("refuses a watch whose payload isn't a repository query", async () => {
    const rig: EventsRig = new EventsRig();
    await rig.part.activateAsync(rig.context.fake);

    const failures: unknown[] = [];
    for (const payload of [null, { host: "github.com" }, { host: "github.com", path: "../x" }])
      failures.push(await rig.callAsync("git-github.watchEvents", payload).then(() => null, (error: unknown) => error instanceof MethodFailureException
        ? error.failure.code : error));
    await rig.part.deactivateAsync();

    assert.deepEqual(failures, [FailureCode.InvalidParams, FailureCode.InvalidParams, FailureCode.InvalidParams]);
  });

  it("passes on a failure that isn't the payload's shape", async () => {
    const rig: EventsRig = new EventsRig();
    await rig.part.activateAsync(rig.context.fake);
    const payload = { get host(): string {
      throw new RangeError("Unexpected.");
    }, path: "octocat/hello-world" };

    const failure: unknown = await rig.callAsync("git-github.watchEvents", payload).then(() => null, (error: unknown) => error);
    await rig.part.deactivateAsync();

    assert.equal(String(failure), "RangeError: Unexpected.");
  });
});
