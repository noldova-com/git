/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { createEnvironmentInjector, EnvironmentInjector, ErrorHandler, runInInjectionContext, signal, type WritableSignal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { WindowPartTokens } from "@noldova/desktop.window";
import { GitRemote, RemoteTransport } from "@noldova/git.protocol";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GitFollowedList } from "../../../src/app/models/git-followed-list.ts";
import { GitFollowedLists } from "../../../src/app/services/git-followed-lists.ts";
import { FollowedHost } from "../../fixtures/followed-host.fixture.ts";

describe("GitFollowedLists", () => {
  const listOf = (host: FollowedHost, path: string): GitFollowedList =>
    new GitFollowedList(host, "/work/site", new GitRemote("origin", "github.com", path, RemoteTransport.Https), false);
  let host: FollowedHost;
  let isShown: WritableSignal<boolean>;
  let lists: WritableSignal<readonly GitFollowedList[]>;
  let errors: unknown[];
  let injector: EnvironmentInjector;

  beforeEach(() => {
    host = new FollowedHost();
    isShown = signal(true);
    lists = signal([listOf(host, "a/one")]);
    errors = [];
    vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(error => errors.push(error));
    injector = createEnvironmentInjector([{ provide: WindowPartTokens.shown, useValue: isShown }], TestBed.inject(EnvironmentInjector));
    runInInjectionContext(injector, () => new GitFollowedLists(() => lists())).start();
    TestBed.tick();
  });

  it("follows each list once while its page shows it, and leaves the ones it no longer shows", () => {
    lists.set([listOf(host, "a/one"), listOf(host, "a/one"), listOf(host, "a/two")]);
    TestBed.tick();
    lists.set([listOf(host, "a/two")]);
    TestBed.tick();

    expect([host.calls, errors]).toEqual([["follow list /work/site a/one", "follow list /work/site a/two", "leave list /work/site a/one"], []]);
  });

  it("leaves every list while the page is hidden, follows them again once it shows, and leaves them when it closes", () => {
    isShown.set(false);
    TestBed.tick();
    const hidden: readonly string[] = [...host.calls];
    isShown.set(true);
    TestBed.tick();
    injector.destroy();
    isShown.set(false);
    TestBed.tick();

    const pair: readonly string[] = ["follow list /work/site a/one", "leave list /work/site a/one"];
    expect([hidden, host.calls]).toEqual([pair, [...pair, ...pair]]);
  });

  it("follows a list with the host that claims it now, once its module starts again", () => {
    const next: FollowedHost = new FollowedHost();
    lists.set([listOf(next, "a/one")]);
    TestBed.tick();

    expect([host.calls, next.calls]).toEqual([["follow list /work/site a/one", "leave list /work/site a/one"], ["follow list /work/site a/one"]]);
  });

  it("hands a host's failure to the app's error handler and goes on with the other lists", () => {
    const failing: FollowedHost = new FollowedHost();
    const fault: RangeError = new RangeError("follow");
    failing.fault = fault;
    host.fault = new RangeError("leave");
    const other: FollowedHost = new FollowedHost();

    lists.set([listOf(failing, "a/two"), listOf(other, "a/three")]);
    TestBed.tick();

    expect([errors, other.calls]).toEqual([[host.fault, fault], ["follow list /work/site a/three"]]);
  });
});
