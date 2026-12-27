/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { GitHubNames } from "@noldova/git.github.protocol";
import { HostReference, HostReferenceList } from "@noldova/git.hosting.protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RepositoryChanges } from "../../../src/app/services/repository-changes.ts";

describe("RepositoryChanges", () => {
  let context: FakeWindowPartContext;
  let changes: RepositoryChanges;

  const tell = (...references: readonly HostReference[]): void =>
    context.raiseEvent(GitHubNames.pullRequestsChangedEvent, new HostReferenceList(references).toJson());
  const site = (number: number, place: string | null = null): HostReference => new HostReference("git-github", "Octocat", "site", number, undefined, place);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now: Date.parse("2026-12-27T08:00:00Z") });
    context = new FakeWindowPartContext();
    changes = new RepositoryChanges(context);
  });

  afterEach(() => {
    changes.stop();
    vi.useRealTimers();
  });

  it("counts a change once for each event that names a pull request of the repository, in any case, on its own server only", () => {
    const shown = changes.of("github.com", "octocat/Site");
    const others = [changes.of("github.com", "octocat/docs"), changes.of("ghe.example.com", "octocat/site")];

    tell(site(7), site(8), new HostReference("git-github", "example-owner", "unlisted", 1));
    const first = [shown(), ...others.map(t => t())];
    tell(site(7, "ghe.example.com"));

    expect([first, [shown(), ...others.map(t => t())], changes.of("GitHub.com", "Octocat/site") === shown]).toEqual([[1, 0, 0], [1, 0, 1], true]);
  });

  it("holds the changes that come within a minute of the last one, and counts them as one when the minute is over", () => {
    const shown = changes.of("github.com", "octocat/site");
    tell(site(7));
    vi.advanceTimersByTime(20_000);
    tell(site(7));
    tell(site(8));
    vi.advanceTimersByTime(39_999);
    const held = shown();
    vi.advanceTimersByTime(1);
    const counted = shown();
    vi.advanceTimersByTime(60_000);
    tell(site(8));

    expect([held, counted, shown()]).toEqual([1, 2, 3]);
  });

  it("holds a change for a minute at most when the computer's clock is set back", () => {
    const shown = changes.of("github.com", "octocat/site");
    tell(site(7));
    vi.setSystemTime(Date.now() - 3_600_000);
    tell(site(7));
    const held: number = shown();
    vi.advanceTimersByTime(60_000);

    expect([held, shown()]).toEqual([1, 2]);
  });

  it("counts nothing more once it stopped, a held change included", () => {
    const shown = changes.of("github.com", "octocat/site");
    tell(site(7));
    tell(site(7));

    changes.stop();
    vi.advanceTimersByTime(120_000);

    expect([shown(), context.activeCallsOf("onEvent")]).toEqual([1, []]);
  });
});
