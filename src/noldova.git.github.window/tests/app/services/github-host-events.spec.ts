/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { GitHubNames } from "@noldova/git.github.protocol";
import { type HostEventKey, HostEventKind, HostEventsState, type IHostEventsListener, RepositoryQuery } from "@noldova/git.hosting.protocol";
import { describe, expect, it } from "vitest";

import { GitHubHostEvents } from "../../../src/app/services/github-host-events.ts";
import { RequestAnswers } from "../../fixtures/request-answers.fixture.ts";
import { WindowFailure } from "../../fixtures/window-failure.fixture.ts";

const commit: string = "6dcb09b5b57875f334f61aebed695e2e4193db5e";

class HeardEvents implements IHostEventsListener {
  public readonly heard: string[];
  private readonly name: string;

  public constructor(name: string, heard: string[]) {
    this.name = name;
    this.heard = heard;
  }

  public noticed(key: HostEventKey): void {
    this.heard.push(`${this.name} ${key.path} ${key.kind} ${String(key.pullRequest)}`);
  }

  public covered(host: string, path: string): void {
    this.heard.push(`${this.name} covered ${host}/${path}`);
  }
}

class EventsCase {
  public readonly context: FakeWindowPartContext = new FakeWindowPartContext();
  public readonly requests: RequestAnswers = new RequestAnswers(this.context);
  public readonly heard: string[] = [];
  public readonly events: GitHubHostEvents;

  public constructor() {
    this.requests.always(GitHubNames.watchEventsMethod, null);
    this.requests.always(GitHubNames.unwatchEventsMethod, null);
    this.events = new GitHubHostEvents(this.context);
  }

  public listener(name: string): HeardEvents {
    return new HeardEvents(name, this.heard);
  }

  public notice(path: string, kind: HostEventKind, pullRequest: number | null, host: string = "github.com"): void {
    this.context.raiseEvent(GitHubNames.eventsNoticedEvent, { host, path, kind, pullRequest, commit, run: null, issue: null });
  }
}

describe("GitHubHostEvents", () => {
  it("asks the main process to watch a github.com repository once for all its listeners, and to unwatch it when the last one goes", async () => {
    const test: EventsCase = new EventsCase();
    const first: HeardEvents = test.listener("first");
    const second: HeardEvents = test.listener("second");

    test.events.watch("github.com", "octocat/hello-world", first);
    test.events.watch("github.com", "octocat/hello-world", second);
    test.events.watch("gitlab.com", "group/project", first);
    test.events.unwatch("github.com", "octocat/hello-world", first);
    test.events.unwatch("github.com", "octocat/hello-world", first);
    test.events.unwatch("gitlab.com", "group/project", first);
    test.events.unwatch("github.com", "octocat/spoon-knife", first);
    test.events.unwatch("github.com", "octocat/hello-world", second);
    await Promise.resolve();

    const query = new RepositoryQuery("github.com", "octocat/hello-world").toJson();
    expect([test.requests.methods, test.requests.payloads]).toEqual([[GitHubNames.watchEventsMethod, GitHubNames.unwatchEventsMethod], [query, query]]);
  });

  it("tells each notice to the listeners of its repository only, and stops telling after the window part stops", () => {
    const test: EventsCase = new EventsCase();
    test.events.watch("github.com", "octocat/hello-world", test.listener("first"));
    test.events.watch("github.com", "octocat/hello-world", test.listener("second"));
    test.events.watch("github.com", "octocat/spoon-knife", test.listener("third"));

    test.notice("octocat/hello-world", HostEventKind.PullRequest, 1347);
    test.notice("octocat/spoon-knife", HostEventKind.Checks, null);
    test.notice("octocat/other", HostEventKind.Checks, null);
    test.notice("octocat/hello-world", HostEventKind.Checks, null, "github.example.com");
    test.events.stop();
    test.notice("octocat/hello-world", HostEventKind.Checks, null);

    expect(test.heard).toEqual(["first octocat/hello-world PullRequest 1347", "second octocat/hello-world PullRequest 1347",
      "third octocat/spoon-knife Checks null"]);
  });

  it("covers what the last state covers, and tells a repository's listeners each time its coverage begins", () => {
    const test: EventsCase = new EventsCase();
    const shared: HeardEvents = test.listener("shared");
    test.events.watch("github.com", "octocat/hello-world", shared);
    test.events.watch("github.com", "octocat/spoon-knife", shared);
    test.events.watch("github.com", "octocat/spoon-knife", test.listener("other"));
    const covered: boolean[] = [test.events.covers("github.com", "octocat/hello-world")];

    test.context.raiseEvent(GitHubNames.eventsChangedEvent, new HostEventsState("github.com", ["octocat/hello-world"], 1).toJson());
    covered.push(test.events.covers("github.com", "octocat/hello-world"), test.events.covers("github.example.com", "octocat/hello-world"),
      test.events.covers("github.com", "octocat/spoon-knife"));
    test.context.raiseEvent(GitHubNames.eventsChangedEvent, new HostEventsState("github.com", [], 1).toJson());
    test.context.raiseEvent(GitHubNames.eventsChangedEvent, new HostEventsState("github.example.com", ["octocat/hello-world"], 5).toJson());
    test.context.raiseEvent(GitHubNames.eventsChangedEvent, new HostEventsState("github.com", ["octocat/hello-world"], 2).toJson());
    test.context.raiseEvent(GitHubNames.eventsChangedEvent, new HostEventsState("github.com", ["octocat/hello-world", "octocat/spoon-knife", "octocat/other"], 2).toJson());
    covered.push(test.events.covers("github.com", "octocat/hello-world"));

    expect([covered, test.heard]).toEqual([[false, true, false, false, true], ["shared covered github.com/octocat/hello-world", "shared covered github.com/octocat/hello-world",
      "shared covered github.com/octocat/spoon-knife", "other covered github.com/octocat/spoon-knife"]]);
  });

  it("logs an event it can't read and a watch the main process fails, and lets other errors through", async () => {
    const test: EventsCase = new EventsCase();
    const failing: EventsCase = new EventsCase();
    failing.requests.fail(GitHubNames.watchEventsMethod, new WindowFailure("The runtime stopped."));
    const thrower: IHostEventsListener = { noticed: () => {
      throw new RangeError("listener");
    }, covered: () => undefined };
    test.events.watch("github.com", "octocat/hello-world", thrower);

    test.context.raiseEvent(GitHubNames.eventsNoticedEvent, { host: "github.com" });
    test.context.raiseEvent(GitHubNames.eventsChangedEvent, { host: "github.com", covered: ["a/b"], connections: -1 });
    failing.events.watch("github.com", "octocat/hello-world", failing.listener("first"));
    await Promise.resolve();
    await Promise.resolve();

    expect(() => test.notice("octocat/hello-world", HostEventKind.Checks, null)).toThrow("listener");
    expect(test.context.callsOf("log").map(t => String(t[0]).split(":")[0])).toEqual([
      `The GitHub module's ${GitHubNames.eventsNoticedEvent} event couldn't be read`,
      `The GitHub module's ${GitHubNames.eventsChangedEvent} event couldn't be read`]);
    expect(failing.context.callsOf("log").map(t => String(t[0]))).toEqual([
      `The GitHub module's ${GitHubNames.watchEventsMethod} request failed: WindowFailure: The runtime stopped.`]);
  });
});
