/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { watch } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";

import { Resources } from "../../src/resources.ts";
import { FileEventTry } from "./file-event-try.fixture.ts";

// Whether the system's file events reach a watch within the time git.watch waits to hear its cookie file before it
// counts itself started through its fallback. Where fseventsd lags, as on a busy Mac, a test that needs the watch heard
// can't pass, so it fails here naming the machine's delay rather than the module's fallback. A lagging Mac lets an event
// through in time now and then, so it takes several in a row. A try whose wait ended well after it was due says only that
// the test process stalled, so it counts neither way and the next try takes its place.
export class FileEventsFixture {
  public static readonly cookieWaitMilliseconds: number = Resources.changePollMilliseconds;
  public static readonly boundMilliseconds: number = 60_000;
  public static readonly timelyInARow: number = 3;
  public static readonly stallMilliseconds: number = 250;
  private static readonly folderMark: string = "\0";

  public static async requireTimelyAsync(folder: string, write: (file: string) => Promise<void> = async t => await writeFile(t, String.empty),
    cookieWait: number = FileEventsFixture.cookieWaitMilliseconds, bound: number = FileEventsFixture.boundMilliseconds,
    stall: number = FileEventsFixture.stallMilliseconds): Promise<void> {
    await mkdir(folder, { recursive: true });
    const written = new Map<string, number>();
    const arrived = new Map<string, number>();
    const waiters = new Map<string, () => void>();
    const watcher = watch(folder, (_, name) => {
      if (Object.isNull(name) || arrived.has(name) || !written.has(name))
        return;
      arrived.set(name, performance.now());
      waiters.get(name)?.();
    });
    const began = performance.now();
    let timely = 0;
    let late = 0;
    try {
      for (let tries = 1; ; tries++) {
        const name = `cookie-${String(tries)}`;
        const due = performance.now() + cookieWait;
        const outcome = new Promise<FileEventTry>(resolve => {
          const timer = setTimeout(() => resolve(performance.now() - due > stall ? FileEventTry.Stalled : FileEventTry.Late), cookieWait);
          waiters.set(name, () => {
            clearTimeout(timer);
            resolve(FileEventTry.Seen);
          });
        });
        written.set(name, performance.now());
        await write(path.join(folder, name));
        const result = await outcome;
        if (result === FileEventTry.Seen)
          timely++;
        else if (result === FileEventTry.Late) {
          timely = 0;
          late++;
        }
        if (timely === FileEventsFixture.timelyInARow)
          return;
        const waited = Math.round(performance.now() - began);
        if (waited >= bound)
          assert.fail(late === 0 ? FileEventsFixture.formatStalled(tries, waited, cookieWait) : FileEventsFixture.formatLate(tries, waited, cookieWait, FileEventsFixture.latestOf(written, arrived)));
      }
    } finally {
      watcher.close();
    }
  }

  // Fails when the module logged that it didn't hear a watch's cookie file in time, which a lag that began after the check
  // above leaves as its only sign. The module logs the same when a cookie's event is lost, so the message names the delay
  // as the likely cause, not the only one.
  // The line is matched by its text around the folder, which can be spelled through a link, such as macOS's /private/var.
  public static requireWatchHeard(lines: readonly string[]): void {
    const [before = String.empty, after = String.empty] = Resources.formatCookieUnseen(FileEventsFixture.folderMark).split(FileEventsFixture.folderMark);
    const unheard = lines.filter(t => t.startsWith(before) && t.endsWith(after) && t.length > before.length + after.length);
    if (unheard.length > 0)
      assert.fail(`The watch didn't hear its cookie file within the ${String(FileEventsFixture.cookieWaitMilliseconds)} ms it waits, and counted itself started through its fallback. This machine's file events reached a watch within that wait shortly before, so the likely cause is a delay in them, FSEvents on macOS, that began since; if this machine's events stay on time, look at the watch's cookie files and the folders they go in. It logged: ${unheard.join(" ")}`);
  }

  private static latestOf(written: ReadonlyMap<string, number>, arrived: ReadonlyMap<string, number>): number | null {
    let latest: number | null = null;
    for (const [name, at] of arrived) {
      const lateness = Math.round(at - (written.get(name) ?? at));
      latest = Math.max(latest ?? lateness, lateness);
    }
    return latest;
  }

  private static formatStalled(tries: number, waited: number, cookieWait: number): string {
    return `The test process stalled past the ${String(cookieWait)} ms a watch waits to hear its cookie file in each of ${String(tries)} tries over ${String(waited)} ms, so whether this machine's file events arrive in time is unknown; this is the test process's load, not the machine's file events or the module.`;
  }

  private static formatLate(tries: number, waited: number, cookieWait: number, latest: number | null): string {
    const arrival = Object.isNull(latest) ? "none of their events arrived" : `the latest of their events arrived ${String(latest)} ms after its file was written`;
    return `This machine's file events, FSEvents on macOS, are too slow for git.watch: no ${String(FileEventsFixture.timelyInARow)} files in a row of ${String(tries)} written over ${String(waited)} ms gave their events within the ${String(cookieWait)} ms a watch waits to hear its cookie file, and ${arrival}. The watch then counts itself started through its fallback, checking the worktree every few seconds; this is the machine's file-event delay, not the module's.`;
  }
}
