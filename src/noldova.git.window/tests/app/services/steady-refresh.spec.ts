/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { createEnvironmentInjector, EnvironmentInjector, runInInjectionContext, signal, type WritableSignal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SteadyRefresh } from "../../../src/app/services/steady-refresh.ts";

describe("SteadyRefresh", () => {
  const start: number = 1_800_000_000_000;
  let isShown: WritableSignal<boolean>;
  let reads: number[];
  let injector: EnvironmentInjector;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now: start });
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    isShown = signal<boolean>(true);
    reads = [];
    injector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    runInInjectionContext(injector, () => SteadyRefresh.follow(isShown, () => reads.push(Date.now() - start)));
    TestBed.tick();
  });

  afterEach(() => {
    if (!injector.destroyed)
      injector.destroy();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const show = (value: boolean): void => {
    isShown.set(value);
    TestBed.tick();
  };

  it("reads every 3 minutes, not at the start, and starts the wait over when the window takes the focus, which its owner reads on itself", () => {
    vi.advanceTimersByTime(360_000);
    vi.advanceTimersByTime(100_000);
    window.dispatchEvent(new Event("focus"));
    vi.advanceTimersByTime(180_000);

    expect(reads).toEqual([180_000, 360_000, 640_000]);
  });

  it("holds a read that comes due while hidden until it is shown again, and reads nothing on showing before one is due", () => {
    show(false);
    vi.advanceTimersByTime(100_000);
    show(true);
    show(false);
    vi.advanceTimersByTime(100_000);
    show(true);
    vi.advanceTimersByTime(180_000);

    expect(reads).toEqual([200_000, 380_000]);
  });

  it("reads nothing while the window lacks the focus, shown again or not, and waits anew once it has it", () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    vi.advanceTimersByTime(400_000);
    show(false);
    show(true);
    const away: number = reads.length;
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    window.dispatchEvent(new Event("focus"));
    vi.advanceTimersByTime(180_000);

    expect([away, reads]).toEqual([0, [580_000]]);
  });

  it("stops with its owner", () => {
    injector.destroy();
    window.dispatchEvent(new Event("focus"));
    vi.advanceTimersByTime(600_000);

    expect(reads).toEqual([]);
  });
});
