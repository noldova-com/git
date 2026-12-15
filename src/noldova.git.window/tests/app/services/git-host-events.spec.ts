/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import type { HostEventKey, IHostEvents, IHostEventsListener } from "@noldova/git.hosting.protocol";
import { describe, expect, it } from "vitest";

import { GitHostEvents } from "../../../src/app/services/git-host-events.ts";

class RecordingEvents implements IHostEvents {
  public readonly calls: string[] = [];
  private readonly covered: string;

  public constructor(covered: string) {
    this.covered = covered;
  }

  public covers(host: string, path: string): boolean {
    return `${host}/${path}` === this.covered;
  }

  public watch(host: string, path: string, _listener: IHostEventsListener): void {
    this.calls.push(`watch ${host}/${path}`);
  }

  public unwatch(host: string, path: string, _listener: IHostEventsListener): void {
    this.calls.push(`unwatch ${host}/${path}`);
  }
}

class BrokenEvents implements IHostEvents {
  public covers(): boolean {
    throw new RangeError("covers");
  }

  public watch(): void {
    throw new RangeError("watch");
  }

  public unwatch(): void {
    throw new RangeError("unwatch");
  }
}

class QuietListener implements IHostEventsListener {
  public noticed(_key: HostEventKey): void {
  }

  public covered(_host: string, _path: string): void {
  }
}

describe("GitHostEvents", () => {
  const events: GitHostEvents = GitHostEvents.shared;

  it("covers a repository that any provided host module covers, and none once they are withdrawn", () => {
    const withdrawGitHub: () => void = GitHostEvents.provide(new FakeWindowPartContext(), new RecordingEvents("github.com/octocat/hello-world"));
    const withdrawOther: () => void = GitHostEvents.provide(new FakeWindowPartContext(), new RecordingEvents("gitlab.com/group/project"));

    const covered: boolean[] = [events.covers("github.com", "octocat/hello-world"), events.covers("gitlab.com", "group/project"),
      events.covers("github.com", "octocat/other")];
    withdrawGitHub();
    withdrawOther();
    covered.push(events.covers("github.com", "octocat/hello-world"));

    expect(covered).toEqual([true, true, false, false]);
  });

  it("passes each watch to every host module once, to one provided later too, and unwatches it in each when stopped or withdrawn", () => {
    const listener: QuietListener = new QuietListener();
    const first: RecordingEvents = new RecordingEvents("");
    const later: RecordingEvents = new RecordingEvents("");
    const withdrawFirst: () => void = GitHostEvents.provide(new FakeWindowPartContext(), first);

    events.watch("github.com", "octocat/hello-world", listener);
    events.watch("github.com", "octocat/hello-world", listener);
    events.watch("github.com", "octocat/spoon-knife", listener);
    const withdrawLater: () => void = GitHostEvents.provide(new FakeWindowPartContext(), later);
    events.unwatch("github.com", "octocat/hello-world", listener);
    events.unwatch("github.com", "octocat/hello-world", listener);
    withdrawLater();
    withdrawLater();
    events.unwatch("github.com", "octocat/spoon-knife", listener);
    withdrawFirst();

    const calls: string[] = ["watch github.com/octocat/hello-world", "watch github.com/octocat/spoon-knife", "unwatch github.com/octocat/hello-world",
      "unwatch github.com/octocat/spoon-knife"];

    expect([first.calls, later.calls]).toEqual([calls, calls]);
  });

  it("tells apart watches of the same repository by their listeners", () => {
    const watched: RecordingEvents = new RecordingEvents("");
    const withdraw: () => void = GitHostEvents.provide(new FakeWindowPartContext(), watched);

    const first: QuietListener = new QuietListener();
    const second: QuietListener = new QuietListener();
    events.watch("github.com", "octocat/hello-world", first);
    events.watch("github.com", "octocat/hello-world", second);
    events.unwatch("github.com", "octocat/hello-world", second);
    withdraw();
    events.unwatch("github.com", "octocat/hello-world", first);

    expect(watched.calls).toEqual(["watch github.com/octocat/hello-world", "watch github.com/octocat/hello-world", "unwatch github.com/octocat/hello-world",
      "unwatch github.com/octocat/hello-world"]);
  });

  it("logs a host module's failing call to the part that gave it, and still asks the others", () => {
    const broken: FakeWindowPartContext = new FakeWindowPartContext();
    const next: RecordingEvents = new RecordingEvents("github.com/octocat/hello-world");
    const listener: QuietListener = new QuietListener();
    const withdrawBroken: () => void = GitHostEvents.provide(broken, new BrokenEvents());
    const withdrawNext: () => void = GitHostEvents.provide(new FakeWindowPartContext(), next);

    events.watch("github.com", "octocat/spoon-knife", listener);
    const covered: boolean = events.covers("github.com", "octocat/hello-world");
    events.unwatch("github.com", "octocat/spoon-knife", listener);
    withdrawBroken();
    withdrawNext();

    expect([covered, next.calls, broken.callsOf("log")]).toEqual([true, ["watch github.com/octocat/spoon-knife", "unwatch github.com/octocat/spoon-knife"], [
      ["Git passed over a host module's events, since a call to them failed: RangeError: watch"],
      ["Git passed over a host module's events, since a call to them failed: RangeError: covers"],
      ["Git passed over a host module's events, since a call to them failed: RangeError: unwatch"]
    ]]);
  });
});
