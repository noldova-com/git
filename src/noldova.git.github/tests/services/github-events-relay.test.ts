/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { GitHubEventsRelay } from "../../src/services/github-events-relay.ts";
import { DoubleIds, DoubleSockets, DoubleTimers, DoubleToken, HeardRelay, Pending, Settle } from "../fixtures/relay-doubles.fixture.ts";

const address: string = "wss://events.example.com/live";
const commit: string = "6dcb09b5b57875f334f61aebed695e2e4193db5e";

class RelayCase {
  public readonly sockets: DoubleSockets = new DoubleSockets();
  public readonly token: DoubleToken = new DoubleToken();
  public readonly ids: DoubleIds = new DoubleIds();
  public readonly timers: DoubleTimers = new DoubleTimers();
  public readonly listener: HeardRelay = new HeardRelay();
  public readonly logged: string[] = [];
  public readonly relay: GitHubEventsRelay;

  public constructor() {
    this.ids.ids.set("octocat/hello-world", "1296269");
    this.ids.ids.set("octocat/spoon-knife", "1300192");
    this.relay = new GitHubEventsRelay(address, this.sockets, this.token, this.ids, this.timers, this.listener, t => this.logged.push(t));
  }

  public async connectAsync(...paths: string[]): Promise<void> {
    for (const path of paths)
      this.relay.watch(path);
    await Settle.allAsync();
    this.sockets.last.handler.opened();
    this.sockets.last.answer({ authenticated: { server: "github.com" } });
  }
}

describe("GitHubEventsRelay", () => {
  it("connects on the first watch, authenticates with the events token, subscribes the repository by its id and covers it once the relay accepts", async () => {
    const test: RelayCase = new RelayCase();

    await test.connectAsync("octocat/hello-world");
    const covered: boolean[] = [test.relay.covers("octocat/hello-world")];
    test.sockets.last.answer({ subscribed: { server: "github.com", repositories: ["1296269"], refused: [] } });
    covered.push(test.relay.covers("octocat/hello-world"), test.relay.covers("octocat/spoon-knife"));

    assert.deepEqual([test.sockets.opened.length, test.sockets.last.address, test.token.reads], [1, address, 1]);
    assert.deepEqual(test.sockets.last.sent, [
      { authenticate: { v: 1, server: "github.com", token: "events-token" } },
      { subscribe: { server: "github.com", repositories: ["1296269"] } }
    ]);
    assert.deepEqual(covered, [false, true, false]);
    assert.deepEqual(test.listener.heard, ["connected", "covered octocat/hello-world"]);
  });

  it("tells each notice on a watched repository by its path, and passes over other repositories, servers and kinds", async () => {
    const test: RelayCase = new RelayCase();
    await test.connectAsync("octocat/hello-world");

    for (const notice of [
      { v: 1, server: "github.com", repository: "1296269", kind: "pullRequest", pullRequest: 1347, commit, run: null, issue: null },
      { v: 1, server: "github.com", repository: "1296269", kind: "checks", pullRequest: null, commit, run: null, issue: null },
      { v: 1, server: "github.com", repository: "1296269", kind: "reviews", pullRequest: 1347, commit, run: null, issue: null },
      { v: 1, server: "github.com", repository: "1296269", kind: "run", pullRequest: null, commit, run: "30433642", issue: null },
      { v: 1, server: "github.com", repository: "1296269", kind: "issue", pullRequest: null, commit: null, run: null, issue: 9 },
      { v: 1, server: "github.com", repository: "1300192", kind: "checks", pullRequest: null, commit, run: null, issue: null },
      { v: 1, server: "github.example.com", repository: "1296269", kind: "checks", pullRequest: null, commit, run: null, issue: null },
      { v: 1, server: "github.com", repository: "1296269", kind: "release", pullRequest: null, commit, run: null, issue: null },
      { unsubscribed: { server: "github.com", repositories: [] } }
    ])
      test.sockets.last.answer(notice);

    assert.deepEqual(test.listener.heard, [
      "connected",
      `noticed {"host":"github.com","path":"octocat/hello-world","kind":"PullRequest","pullRequest":1347,"commit":"${commit}","run":null,"issue":null}`,
      `noticed {"host":"github.com","path":"octocat/hello-world","kind":"Checks","pullRequest":null,"commit":"${commit}","run":null,"issue":null}`,
      `noticed {"host":"github.com","path":"octocat/hello-world","kind":"Reviews","pullRequest":1347,"commit":"${commit}","run":null,"issue":null}`,
      `noticed {"host":"github.com","path":"octocat/hello-world","kind":"Run","pullRequest":null,"commit":"${commit}","run":"30433642","issue":null}`,
      'noticed {"host":"github.com","path":"octocat/hello-world","kind":"Issue","pullRequest":null,"commit":null,"run":null,"issue":9}'
    ]);
    assert.deepEqual(test.logged, []);
  });

  it("logs a message it can't read and goes on, and lets an error that isn't about the message through", async () => {
    const test: RelayCase = new RelayCase();
    await test.connectAsync("octocat/hello-world");

    test.sockets.last.handler.message("{");
    test.sockets.last.answer({ v: 1, server: "github.com", repository: "1296269", kind: "pullRequest", pullRequest: null, commit, run: null, issue: null });
    test.sockets.last.answer({ subscribed: { server: "github.com", repositories: [1296269] } });
    test.listener.noticed = () => {
      throw new RangeError("listener");
    };

    assert.throws(() => test.sockets.last.answer({ v: 1, server: "github.com", repository: "1296269", kind: "checks", pullRequest: null, commit, run: null, issue: null }),
      { name: "RangeError", message: "listener" });
    assert.equal(test.logged.length, 3);
    const prefix: string = "A message from the GitHub events relay was passed over, since it couldn't be read: ";
    assert.ok(test.logged.every(t => t.startsWith(prefix)), test.logged.join("\n"));
    assert.match(test.logged[1] ?? "", /HostingArgumentException|HostingFieldException/u);
  });

  it("subscribes a repository watched after authenticating at once, counts repeated watches, and unsubscribes and uncovers it on its last unwatch", async () => {
    const test: RelayCase = new RelayCase();
    await test.connectAsync("octocat/hello-world");

    test.relay.watch("octocat/spoon-knife");
    test.relay.watch("octocat/spoon-knife");
    await Settle.allAsync();
    test.sockets.last.answer({ subscribed: { server: "github.com", repositories: ["1296269", "1300192", "999"], refused: [] } });
    test.sockets.last.answer({ subscribed: { server: "github.com", repositories: ["1300192"], refused: [] } });
    test.relay.unwatch("octocat/spoon-knife");
    const stillCovered: boolean = test.relay.covers("octocat/spoon-knife");
    test.relay.unwatch("octocat/spoon-knife");
    test.relay.unwatch("octocat/spoon-knife");
    test.relay.unwatch("octocat/not-watched");

    assert.deepEqual(test.sockets.last.sent.slice(1), [
      { subscribe: { server: "github.com", repositories: ["1296269"] } },
      { subscribe: { server: "github.com", repositories: ["1300192"] } },
      { unsubscribe: { server: "github.com", repositories: ["1300192"] } }
    ]);
    assert.equal(stillCovered, true);
    assert.deepEqual(test.listener.heard, ["connected", "covered octocat/hello-world octocat/spoon-knife", "covered octocat/hello-world"]);
    assert.equal(test.sockets.last.isClosed, false);
  });

  it("closes the connection and forgets every repository once the last watch goes, and connects again on a later watch", async () => {
    const test: RelayCase = new RelayCase();
    await test.connectAsync("octocat/hello-world");
    test.sockets.last.answer({ subscribed: { server: "github.com", repositories: ["1296269"], refused: [] } });

    test.relay.unwatch("octocat/hello-world");
    const first = test.sockets.last;
    first.handler.closed(1000);
    await test.connectAsync("octocat/spoon-knife");

    assert.deepEqual([first.isClosed, test.sockets.opened.length, test.timers.started.length, test.logged], [true, 2, 0, []]);
    assert.deepEqual(test.listener.heard, ["connected", "covered octocat/hello-world", "covered ", "connected"]);
    assert.deepEqual(test.sockets.last.sent.at(-1), { subscribe: { server: "github.com", repositories: ["1300192"] } });
  });

  it("uncovers every repository when the connection drops, waits longer after each failed try up to five minutes, and tells each connection", async () => {
    const test: RelayCase = new RelayCase();
    await test.connectAsync("octocat/hello-world");
    test.sockets.last.answer({ subscribed: { server: "github.com", repositories: ["1296269"], refused: [] } });

    for (let index = 0; index < 10; index++) {
      test.sockets.last.handler.closed(1006);
      test.timers.fire();
      await Settle.allAsync();
    }
    test.timers.chance = 1;
    test.sockets.last.handler.closed(1006);
    test.timers.fire();
    await Settle.allAsync();
    test.sockets.last.handler.opened();
    test.sockets.last.answer({ authenticated: { server: "github.com" } });
    test.sockets.last.handler.closed(1006);

    assert.deepEqual(test.timers.started.map(t => t.delay), [6_000, 11_000, 21_000, 41_000, 81_000, 151_000, 151_000, 151_000, 151_000, 151_000, 301_000, 11_000]);
    assert.deepEqual(test.listener.heard, ["connected", "covered octocat/hello-world", "covered ", "connected"]);
    assert.equal(test.logged[0], "The GitHub events relay closed the connection with code 1006; GitHub is read on its poll until the relay is reached again.");
    assert.deepEqual(test.sockets.last.sent, [
      { authenticate: { v: 1, server: "github.com", token: "events-token" } },
      { subscribe: { server: "github.com", repositories: ["1296269"] } }
    ]);
  });

  it("has the token checked when the relay says GitHub refused it, and not for another close or before it sent one", async () => {
    const test: RelayCase = new RelayCase();
    test.relay.watch("octocat/hello-world");
    await Settle.allAsync();
    test.sockets.last.handler.closed(4001);
    test.timers.fire();
    await Settle.allAsync();
    test.sockets.last.handler.opened();
    test.sockets.last.handler.closed(4003);
    const before: number = test.token.rechecked.length;
    test.timers.fire();
    await Settle.allAsync();
    test.sockets.last.handler.opened();
    test.sockets.last.handler.closed(4001);

    assert.deepEqual([before, test.token.rechecked, test.timers.started.length], [0, ["events-token"], 3]);
  });

  it("waits a random time of up to 10 seconds when the relay asks it to connect again, without growing its other waits", async () => {
    const test: RelayCase = new RelayCase();
    await test.connectAsync("octocat/hello-world");

    for (const chance of [0, 0.5, 1]) {
      test.timers.chance = chance;
      test.sockets.last.handler.closed(4003);
      test.timers.fire();
      await Settle.allAsync();
      test.sockets.last.handler.opened();
    }
    test.sockets.last.handler.closed(4004);
    test.timers.fire();
    await Settle.allAsync();
    test.sockets.last.handler.closed(4004);

    assert.deepEqual(test.timers.started.map(t => t.delay), [0, 5_000, 10_000, 11_000, 21_000]);
  });

  it("tells that the person can read too many repositories when the relay says so, and tries again with growing waits", async () => {
    const test: RelayCase = new RelayCase();
    await test.connectAsync("octocat/hello-world");
    test.sockets.last.answer({ subscribed: { server: "github.com", repositories: ["1296269"], refused: [] } });

    for (let index = 0; index < 2; index++) {
      test.sockets.last.handler.closed(4005);
      test.timers.fire();
      await Settle.allAsync();
    }

    assert.deepEqual(test.listener.heard, ["connected", "covered octocat/hello-world", "covered ", "limit", "limit"]);
    assert.deepEqual([test.timers.started.map(t => t.delay), test.token.rechecked], [[6_000, 11_000], []]);
  });

  it("stays off without an events sign-in, and retries after the sign-in can't be read", async () => {
    const test: RelayCase = new RelayCase();
    test.token.answers = [null];

    test.relay.watch("octocat/hello-world");
    await Settle.allAsync();
    const unsigned: number = test.sockets.opened.length;
    test.relay.unwatch("octocat/hello-world");
    test.token.answers = [new RangeError("secrets"), "events-token"];
    test.relay.watch("octocat/hello-world");
    await Settle.allAsync();
    test.timers.fire();
    await Settle.allAsync();

    assert.deepEqual([unsigned, test.sockets.opened.length, test.timers.started.map(t => t.delay)], [0, 1, [6_000]]);
    assert.deepEqual(test.logged, ["The GitHub events relay isn't reached, since the events sign-in couldn't be read: RangeError: secrets"]);
  });

  it("doesn't open a second connection while the first sign-in read or a wait runs", async () => {
    const test: RelayCase = new RelayCase();
    const token: Pending<string | null> = new Pending<string | null>();
    test.token.answers = [token];

    test.relay.watch("octocat/hello-world");
    test.relay.watch("octocat/spoon-knife");
    token.resolve("events-token");
    await Settle.allAsync();
    test.sockets.last.handler.closed(1006);
    test.relay.unwatch("octocat/spoon-knife");
    test.relay.watch("octocat/spoon-knife");

    assert.deepEqual([test.token.reads, test.sockets.opened.length, test.timers.started.length], [1, 1, 1]);
  });

  it("logs a repository whose id can't be read each time it asks, never subscribes one the host doesn't answer, and drops an id read after its watch ends", async () => {
    const test: RelayCase = new RelayCase();
    const late: Pending<string | null> = new Pending<string | null>();
    test.ids.ids.set("octocat/broken", new RangeError("api"));
    test.ids.ids.set("octocat/late", late);

    await test.connectAsync("octocat/broken", "octocat/missing", "octocat/late");
    test.relay.unwatch("octocat/missing");
    test.relay.unwatch("octocat/late");
    late.resolve("42");
    await Settle.allAsync();

    assert.deepEqual(test.sockets.last.sent, [{ authenticate: { v: 1, server: "github.com", token: "events-token" } }]);
    const unread: string = "The GitHub events relay doesn't follow octocat/broken, since the repository couldn't be read: RangeError: api";
    assert.deepEqual([test.logged, test.timers.started.map(t => t.delay)], [[unread, unread], [6_000]]);
  });

  it("looks a repository's id up again after growing waits while connected, and subscribes it once GitHub answers", async () => {
    const test: RelayCase = new RelayCase();
    test.ids.ids.set("octocat/later", new RangeError("api"));
    await test.connectAsync("octocat/later");
    await Settle.allAsync();
    test.timers.fire();
    await Settle.allAsync();

    test.ids.ids.set("octocat/later", "42");
    test.timers.fire();
    await Settle.allAsync();
    test.sockets.last.answer({ subscribed: { server: "github.com", repositories: ["42"], refused: [] } });

    assert.deepEqual(test.sockets.last.sent.slice(1), [{ subscribe: { server: "github.com", repositories: ["42"] } }]);
    assert.deepEqual([test.timers.started.map(t => t.delay), test.relay.covers("octocat/later")], [[6_000, 11_000], true]);
  });

  it("gives up looking an id up after five more tries, until the accounts change or it connects again", async () => {
    const test: RelayCase = new RelayCase();
    await test.connectAsync("octocat/missing");
    await Settle.allAsync();
    for (let index = 0; index < 5; index++) {
      test.timers.fire();
      await Settle.allAsync();
    }
    const tried: readonly number[] = test.timers.started.map(t => t.delay);

    test.relay.lookAgain();
    await Settle.allAsync();
    const afterChange: readonly number[] = test.timers.started.slice(5).map(t => t.delay);
    test.sockets.last.handler.closed(4003);
    const isStopped: boolean | undefined = test.timers.started[5]?.isStopped;
    test.timers.fire();
    await Settle.allAsync();
    test.ids.ids.set("octocat/missing", "42");
    test.sockets.last.handler.opened();
    test.sockets.last.answer({ authenticated: { server: "github.com" } });
    await Settle.allAsync();

    assert.deepEqual([tried, afterChange, isStopped], [[6_000, 11_000, 21_000, 41_000, 81_000], [6_000], true]);
    assert.deepEqual(test.sockets.last.sent.slice(1), [{ subscribe: { server: "github.com", repositories: ["42"] } }]);
  });

  it("gives a repository watched later its own five tries, and leaves one that used up its tries alone", async () => {
    const test: RelayCase = new RelayCase();
    test.ids.ids.set("octocat/later", new RangeError("api"));
    await test.connectAsync("octocat/missing");
    await Settle.allAsync();
    for (let index = 0; index < 5; index++) {
      test.timers.fire();
      await Settle.allAsync();
    }
    const asked: number = test.ids.asked.length;

    test.relay.watch("octocat/later");
    await Settle.allAsync();
    test.timers.fire();
    await Settle.allAsync();
    test.ids.ids.set("octocat/later", "42");
    test.timers.fire();
    await Settle.allAsync();

    assert.deepEqual(test.timers.started.slice(5).map(t => t.delay), [6_000, 11_000]);
    assert.deepEqual(test.ids.asked.slice(asked), ["octocat/later", "octocat/later", "octocat/later"]);
    assert.deepEqual(test.sockets.last.sent.slice(1), [{ subscribe: { server: "github.com", repositories: ["42"] } }]);
  });

  it("looks repositories that wait together up with one timer, but none whose watch ended, which starts over once it is watched again", async () => {
    const test: RelayCase = new RelayCase();
    await test.connectAsync("octocat/first", "octocat/second");
    await Settle.allAsync();
    const asked: number = test.ids.asked.length;
    test.timers.fire();
    await Settle.allAsync();
    test.relay.unwatch("octocat/first");
    test.timers.fire();
    await Settle.allAsync();
    const together: readonly string[] = test.ids.asked.slice(asked);
    const delays: readonly number[] = test.timers.started.map(t => t.delay);

    test.relay.watch("octocat/first");
    await Settle.allAsync();
    test.relay.unwatch("octocat/second");
    test.timers.fire();
    await Settle.allAsync();

    assert.deepEqual(together, ["octocat/first", "octocat/second", "octocat/second"]);
    assert.deepEqual([delays, test.timers.started.slice(3).map(t => t.delay)], [[6_000, 11_000, 21_000], [11_000]]);
  });

  it("cancels a lookup whose watch ended, so its late answer takes no try from the same path watched again", async () => {
    const test: RelayCase = new RelayCase();
    await test.connectAsync("octocat/hello-world");
    const stale: Pending<string | null> = new Pending<string | null>();
    const current: Pending<string | null> = new Pending<string | null>();
    test.ids.ids.set("octocat/later", stale);
    test.relay.watch("octocat/later");
    test.relay.unwatch("octocat/later");
    test.ids.ids.set("octocat/later", current);
    test.relay.watch("octocat/later");
    const aborted: readonly boolean[] = test.ids.signals.slice(-2).map(t => t.aborted);
    test.ids.ids.set("octocat/later", null);
    stale.reject(new RangeError("stale"));
    current.resolve(null);
    await Settle.allAsync();
    const asked: number = test.ids.asked.length;
    for (let index = 0; index < 4; index++) {
      test.timers.fire();
      await Settle.allAsync();
    }
    test.ids.ids.set("octocat/later", "42");
    test.timers.fire();
    await Settle.allAsync();

    assert.deepEqual([aborted, test.logged], [[true, false], []]);
    assert.deepEqual([test.ids.asked.length - asked, test.timers.started.map(t => t.delay)], [5, [6_000, 11_000, 21_000, 41_000, 81_000]]);
    assert.deepEqual(test.sockets.last.sent.at(-1), { subscribe: { server: "github.com", repositories: ["42"] } });
  });

  it("uncovers a repository the relay refuses after a late answer for its ended watch had covered it", async () => {
    const test: RelayCase = new RelayCase();
    await test.connectAsync("octocat/hello-world", "octocat/spoon-knife");
    test.relay.unwatch("octocat/hello-world");
    test.relay.watch("octocat/hello-world");
    await Settle.allAsync();

    test.sockets.last.answer({ subscribed: { server: "github.com", repositories: ["1296269", "1300192"], refused: [] } });
    const late: readonly boolean[] = [test.relay.covers("octocat/hello-world"), test.relay.covers("octocat/spoon-knife")];
    test.sockets.last.answer({ subscribed: { server: "github.com", repositories: [], refused: ["1296269"] } });

    assert.deepEqual([late, test.relay.covers("octocat/hello-world"), test.relay.covers("octocat/spoon-knife")], [[true, true], false, true]);
  });

  it("follows two paths of one repository by its one id, whichever is read first, and unsubscribes it only after the last of them goes", async () => {
    const test: RelayCase = new RelayCase();
    const late: Pending<string | null> = new Pending<string | null>();
    test.ids.ids.set("octocat/old-name", late);
    await test.connectAsync("octocat/hello-world", "octocat/old-name", "octocat/spoon-knife");
    test.sockets.last.answer({ subscribed: { server: "github.com", repositories: ["1296269", "1300192"], refused: [] } });

    late.resolve("1296269");
    await Settle.allAsync();
    test.sockets.last.answer({ v: 1, server: "github.com", repository: "1296269", kind: "checks", pullRequest: null, commit: null, run: null, issue: null });
    test.relay.unwatch("octocat/hello-world");
    const isStillCovered: boolean = test.relay.covers("octocat/old-name");
    const sentBefore: number = test.sockets.last.sent.length;
    test.relay.unwatch("octocat/old-name");

    assert.deepEqual([isStillCovered, sentBefore], [true, 2]);
    assert.deepEqual(test.sockets.last.sent.slice(1), [{ subscribe: { server: "github.com", repositories: ["1296269", "1300192"] } },
      { unsubscribe: { server: "github.com", repositories: ["1296269"] } }]);
    assert.deepEqual(test.listener.heard.filter(t => t.startsWith("noticed")).map(t => JSON.parse(t.slice("noticed ".length)).path),
      ["octocat/hello-world", "octocat/old-name"]);
  });

  it("subscribes a repository again when its second path is read only after the first one went", async () => {
    const test: RelayCase = new RelayCase();
    const late: Pending<string | null> = new Pending<string | null>();
    test.ids.ids.set("octocat/old-name", late);
    await test.connectAsync("octocat/hello-world", "octocat/old-name");

    test.relay.unwatch("octocat/hello-world");
    late.resolve("1296269");
    await Settle.allAsync();

    const subscribe = { subscribe: { server: "github.com", repositories: ["1296269"] } };
    assert.deepEqual(test.sockets.last.sent.slice(1), [subscribe, { unsubscribe: { server: "github.com", repositories: ["1296269"] } }, subscribe]);
  });

  it("doesn't have a token checked when the connection that follows it is refused before it sent its own", async () => {
    const test: RelayCase = new RelayCase();
    await test.connectAsync("octocat/hello-world");
    test.sockets.last.handler.closed(4003);
    test.timers.fire();
    await Settle.allAsync();
    test.sockets.last.handler.closed(4001);
    test.timers.fire();
    await Settle.allAsync();
    test.sockets.last.handler.opened();

    test.relay.restart();
    await Settle.allAsync();
    test.sockets.last.handler.closed(4001);

    assert.deepEqual([test.sockets.opened.length, test.token.rechecked], [4, []]);
  });

  it("stops quietly: it drops pending reads, ignores the old connection's callbacks and connects again from scratch", async () => {
    const test: RelayCase = new RelayCase();
    const id: Pending<string | null> = new Pending<string | null>();
    const token: Pending<string | null> = new Pending<string | null>();
    test.ids.ids.set("octocat/late", id);
    await test.connectAsync("octocat/hello-world", "octocat/late");
    test.sockets.last.answer({ subscribed: { server: "github.com", repositories: ["1296269"], refused: [] } });
    const first = test.sockets.last;

    test.relay.stop();
    id.reject(new RangeError("aborted"));
    first.handler.opened();
    first.answer({ authenticated: { server: "github.com" } });
    first.handler.closed(1001);
    test.token.answers = [token];
    test.relay.watch("octocat/hello-world");
    test.relay.stop();
    token.reject(new RangeError("aborted"));
    await Settle.allAsync();
    test.relay.stop();

    assert.deepEqual([first.isClosed, first.sent.length, test.sockets.opened.length, test.timers.started.length], [true, 2, 1, 0]);
    assert.deepEqual(test.listener.heard, ["connected", "covered octocat/hello-world", "covered "]);
    assert.deepEqual(test.logged, []);
  });

  it("opens no connection when the last watch ends while the sign-in is read", async () => {
    const test: RelayCase = new RelayCase();
    const token: Pending<string | null> = new Pending<string | null>();
    test.token.answers = [token];

    test.relay.watch("octocat/hello-world");
    test.relay.unwatch("octocat/hello-world");
    token.resolve("events-token");
    await Settle.allAsync();

    assert.deepEqual([test.token.reads, test.sockets.opened.length, test.timers.started.length], [1, 0, 0]);
  });

  it("connects again with a new sign-in on restart, ignoring the old connection, and tells the connection once authenticated", async () => {
    const test: RelayCase = new RelayCase();
    test.relay.restart();
    await test.connectAsync("octocat/hello-world");
    test.sockets.last.answer({ subscribed: { server: "github.com", repositories: ["1296269"], refused: [] } });
    const first = test.sockets.last;
    test.token.answers = ["new-events-token"];

    test.relay.restart();
    first.handler.closed(1000);
    await Settle.allAsync();
    test.sockets.last.handler.opened();
    test.sockets.last.handler.opened();
    test.sockets.last.answer({ authenticated: { server: "github.com" } });
    test.token.answers = [null];
    test.relay.restart();
    await Settle.allAsync();

    assert.deepEqual([first.isClosed, test.sockets.opened.length, test.timers.started.length, test.logged], [true, 2, 0, []]);
    assert.deepEqual(test.sockets.opened[1]?.sent, [
      { authenticate: { v: 1, server: "github.com", token: "new-events-token" } },
      { subscribe: { server: "github.com", repositories: ["1296269"] } }
    ]);
    assert.deepEqual(test.listener.heard, ["connected", "covered octocat/hello-world", "covered ", "connected"]);
  });
});
