/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { type FSWatcher, type PathLike, type WatchListener, watch } from "node:fs";
import { mkdir, readdir, readFile, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import timers from "node:timers";

import "@noldova/context.core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, test, vi } from "vitest";

import { FakeModuleLog } from "@noldova/desktop.runtime/testing";
import { FileState, GitOperation, GitStatus, OperationKind, StatusEntry, SubmoduleStatus } from "@noldova/git.protocol";

import { TreeWatch } from "../../src/enums/tree-watch.ts";
import { WatchStart } from "../../src/enums/watch-start.ts";
import { ProgramTimedOutException } from "../../src/exceptions/program-timed-out.exception.ts";
import { RunYieldedException } from "../../src/exceptions/run-yielded.exception.ts";
import type { IFolderWatches } from "../../src/interfaces/i-folder-watches.ts";
import { GitVersion } from "../../src/models/git-version.ts";
import { HomeFolder } from "../../src/models/home-folder.ts";
import { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { Resources } from "../../src/resources.ts";
import { AppDatabases } from "../../src/services/app-databases.ts";
import { ChangeMonitor } from "../../src/services/change-monitor.ts";
import { FilePresence } from "../../src/services/file-presence.ts";
import { FolderTreeWatch } from "../../src/services/folder-tree-watch.ts";
import { IgnoredPaths } from "../../src/services/ignored-paths.ts";
import { IndexCopies } from "../../src/services/index-copies.ts";
import { IndexGitlinks } from "../../src/services/index-gitlinks.ts";
import { MacFolderWatches } from "../../src/services/mac-folder-watches.ts";
import { NodeFolderWatches } from "../../src/services/node-folder-watches.ts";
import { IndexRefresher } from "../../src/services/index-refresher.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { StatusReader } from "../../src/services/status.reader.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { FileEventsFixture } from "../fixtures/file-events.fixture.ts";
import { LateFolderWatches } from "../fixtures/late-folder-watches.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";

vi.mock(import("node:fs"), { spy: true });
vi.mock(import("node:fs/promises"), { spy: true });

interface IChange {
  readonly key: string;
  readonly sequence: number;
}

interface IHeldWait {
  readonly milliseconds: number;
  readonly fire: () => void;
  readonly timer: NodeJS.Timeout;
  isCleared: boolean;
  isTaken: boolean;
}

interface IWaitListener {
  readonly milliseconds: number;
  readonly resolve: (wait: IHeldWait) => void;
}

interface IHearing {
  readonly count: () => number;
  readonly resolve: () => void;
}

describe("ChangeMonitor", () => {
  const KEY = "conversation:QA-KEY-7f3c";
  const OTHER = "conversation:QA-KEY-9d2e";
  const DEBOUNCE = 200;
  const POLL = 5_000;
  const TOUCH = 100;
  const DELIVERY = Resources.eventDeliveryMilliseconds;
  const DELIVERY_MARGIN = 10_000;
  let template: RepositoryFixture;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let monitor: ChangeMonitor;
  let monitorOf: (treeWatch: TreeWatch) => ChangeMonitor;
  let home: HomeFolder;
  let watches: IFolderWatches;
  let changes: IChange[];
  let lines: string[];
  let waits: IHeldWait[];
  let asked: IWaitListener[];
  let heard: IHearing[];
  let now: number;
  let holdsDelivery: boolean;
  let stopped: string[];
  let pauses: Set<number>;

  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
  });

  afterAll(async () => {
    await template.disposeAsync();
  });

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => repository.disposeAsync());
    supervisor = await DesktopFixture.createAsync(repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    cleanUps.add(() => {
      vi.restoreAllMocks();
      // Restoring leaves a spied module's own implementation in place, so a test's watch or write stand-in would outlive it.
      for (const spied of [vi.mocked(watch), vi.mocked(writeFile), vi.mocked(readdir)])
        spied.mockReset();
    });
    changes = [];
    lines = [];
    watches = new NodeFolderWatches();
    waits = [];
    asked = [];
    heard = [];
    now = 1_000_000;
    holdsDelivery = false;
    stopped = [];
    pauses = new Set();
    home = new HomeFolder(path.join(repository.root, "elsewhere"), new Set());
    const original = timers.setTimeout;
    const originalClear = timers.clearTimeout;
    vi.spyOn(timers, "setTimeout").mockImplementation((...values: Parameters<typeof timers.setTimeout>) => {
      const [handler, delay] = values;
      // A slow test machine may take longer than the wait for the event of the file a vouch writes, so a wait no test holds gets a margin.
      if (delay === DELIVERY && !holdsDelivery)
        return original(handler, DELIVERY_MARGIN);
      if (delay !== DEBOUNCE && delay !== POLL && delay !== TOUCH && delay !== DELIVERY && !(Object.isNumber(delay) && pauses.has(delay)))
        return original(...values);
      const wait: IHeldWait = { milliseconds: delay, fire: (): void => handler(), timer: original(() => undefined, 2_147_483_647), isCleared: false, isTaken: false };
      waits.push(wait);
      const listener = asked.find(t => t.milliseconds === delay);
      if (!Object.isUndefined(listener)) {
        asked = asked.filter(t => t !== listener);
        wait.isTaken = true;
        listener.resolve(wait);
      }
      return wait.timer;
    });
    vi.spyOn(timers, "clearTimeout").mockImplementation((...values: Parameters<typeof timers.clearTimeout>) => {
      const [timer] = values;
      for (const wait of waits.filter(t => t.timer === timer))
        wait.isCleared = true;
      originalClear(...values);
    });
    const hear = (): void => {
      for (const listener of heard.filter(t => t.count() <= 0))
        listener.resolve();
      heard = heard.filter(t => t.count() > 0);
    };
    const log = new FakeModuleLog();
    log.answer("write", line => {
      lines.push(line);
      hear();
    });
    const runner = new ProgramRunner(supervisor.context);
    monitorOf = treeWatch => new ChangeMonitor(runner, AppDatabases.none, new IndexRefresher(runner, supervisor.context), log, (key, sequence) => {
      changes.push({ key, sequence });
      hear();
    }, treeWatch, home, watches, { now: () => now, after: () => () => undefined }, key => stopped.push(key));
    monitor = monitorOf(TreeWatch.None);
    cleanUps.add(() => monitor.disposeAsync());
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const folders = (): RepositoryFolders => new RepositoryFolders(repository.folder, repository.gitFolder, repository.gitFolder);
  const branchesFolder = (): string => path.join(repository.gitFolder, "refs", "heads");
  const isCookie = (name: string): boolean => name.startsWith("noldova-watch-");
  const cookiesAsync = async (): Promise<string[][]> => [(await readdir(repository.gitFolder)).filter(isCookie), (await readdir(branchesFolder())).filter(isCookie)];
  const nextWaitAsync = async (milliseconds: number): Promise<IHeldWait> => {
    const waiting = waits.find(t => t.milliseconds === milliseconds && !t.isTaken && !t.isCleared);
    if (!Object.isUndefined(waiting)) {
      waiting.isTaken = true;
      return waiting;
    }
    const { promise, resolve } = Promise.withResolvers<IHeldWait>();
    asked.push({ milliseconds, resolve });
    return await promise;
  };
  const fireNextAsync = async (milliseconds: number): Promise<void> => {
    (await nextWaitAsync(milliseconds)).fire();
  };
  const touchingAsync = async <T>(work: Promise<T>): Promise<T> => {
    const settled = work.then(() => null, () => null);
    for (;;) {
      await new Promise<void>(resolve => timers.setImmediate(resolve));
      const waiting = waits.find(t => t.milliseconds === TOUCH && !t.isTaken && !t.isCleared);
      if (!Object.isUndefined(waiting)) {
        waiting.isTaken = true;
        waiting.fire();
        continue;
      }
      const { promise, resolve } = Promise.withResolvers<IHeldWait>();
      const listener = { milliseconds: TOUCH, resolve };
      asked.push(listener);
      const touch = await Promise.race([settled, promise]);
      asked = asked.filter(t => t !== listener);
      if (Object.isNull(touch))
        return await work;
      touch.fire();
    }
  };
  const startedAsync = (key: string = KEY): Promise<WatchStart> => touchingAsync(monitor.startedAsync(key));
  const untilAsync = async (count: () => number): Promise<void> => {
    if (count() <= 0)
      return;
    const { promise, resolve } = Promise.withResolvers<void>();
    heard.push({ count, resolve });
    await promise;
  };
  const untilChangesAsync = (count: number): Promise<void> => untilAsync(() => count - changes.length);
  const untilLinesAsync = (count: number): Promise<void> => untilAsync(() => count - lines.length);
  const watchersOf = (from: number): FSWatcher[] => vi.mocked(watch).mock.results.slice(from).map(t => {
    assert.ok(t.type === "return");
    return t.value;
  });
  const seenAsync = (watcher: FSWatcher, matches: (name: string) => boolean): Promise<void> => new Promise(resolve => {
    const listener = (_event: string, file: unknown): void => {
      if (!Object.isString(file) || !matches(file))
        return;
      watcher.off("change", listener);
      resolve();
    };
    watcher.on("change", listener);
  });

  test("announces a commit that it sees through HEAD, the index and the branch", async () => {
    monitor.watch(KEY, repository.folder, folders());
    await startedAsync();
    monitor.setVisible(KEY, true);
    await fireNextAsync(DEBOUNCE);
    await untilChangesAsync(1);
    await repository.writeAsync("a.txt", "changed\n");
    await repository.runGitAsync(["commit", "--quiet", "-am", "Changed"]);

    await fireNextAsync(DEBOUNCE);
    await untilChangesAsync(2);

    assert.deepEqual(changes, [{ key: KEY, sequence: 1 }, { key: KEY, sequence: 2 }]);
  });

  test("watches a repository that keeps its refs in a reftable through its table list, hearing its branch move, with its cookie in the git folder only", async context => {
    context.skip(!(await repository.hasGitAsync(new GitVersion(2, 45))), "git keeps refs in a reftable from 2.45; an older git can't make or read one.");
    await FileEventsFixture.requireTimelyAsync(path.join(repository.root, "file-events"));
    const top = path.join(repository.root, "reftable");
    await repository.runGitAsync(["init", "--quiet", "--ref-format=reftable", top]);
    await repository.runGitAsync(["-C", top, "commit", "--quiet", "--allow-empty", "-m", "First"]);
    const gitFolder = path.join(top, ".git");
    monitor.watch(KEY, top, new RepositoryFolders(top, gitFolder, gitFolder), true);
    const started = await startedAsync();
    monitor.setVisible(KEY, true);
    await fireNextAsync(DEBOUNCE);
    await untilChangesAsync(1);

    const tree = (await repository.runGitAsync(["-C", top, "rev-parse", "HEAD^{tree}"])).trim();
    const next = (await repository.runGitAsync(["-C", top, "commit-tree", tree, "-p", "HEAD", "-m", "Second"])).trim();
    await repository.runGitAsync(["-C", top, "update-ref", "HEAD", next]);
    await fireNextAsync(DEBOUNCE);
    await untilChangesAsync(2);

    assert.deepEqual([started, changes, lines], [WatchStart.Seen, [{ key: KEY, sequence: 1 }, { key: KEY, sequence: 2 }], []]);
    assert.deepEqual([(await readdir(gitFolder)).filter(isCookie), (await readdir(path.join(gitFolder, "reftable"))).filter(isCookie)], [[], []]);
  });

  test("refuses a watch once disposed, watching no folder, so a watch asked before the part deactivated can't outlive it", async () => {
    const earlier = vi.mocked(watch).mock.results.length;
    await monitor.disposeAsync();

    monitor.watch(KEY, repository.folder, folders());
    monitor.setVisible(KEY, true);

    assert.deepEqual([await monitor.startedAsync(KEY), vi.mocked(watch).mock.results.length - earlier, waits.length], [WatchStart.Stopped, 0, 0]);
  });

  test("refreshes for packed-refs, but not for a lock file among the branches or another file in the git folder", async () => {
    await FileEventsFixture.requireTimelyAsync(path.join(repository.root, "file-events"));
    const earlier = vi.mocked(watch).mock.results.length;
    monitor.watch(KEY, repository.folder, folders());
    const [own, branches, packed] = watchersOf(earlier);
    assert.ok(!Object.isUndefined(own) && !Object.isUndefined(branches) && !Object.isUndefined(packed));
    assert.equal(await startedAsync(), WatchStart.Seen);
    monitor.setVisible(KEY, true);
    await fireNextAsync(DEBOUNCE);
    await untilChangesAsync(1);
    const lock = seenAsync(branches, t => t === "feature.lock");
    await writeFile(path.join(repository.gitFolder, "refs", "heads", "feature.lock"), "lock\n");
    await lock;
    const other = Promise.all([seenAsync(own, t => t === "description"), seenAsync(packed, t => t === "description")]);
    await writeFile(path.join(repository.gitFolder, "description"), "other\n");
    await other;
    const before = waits.filter(t => t.milliseconds === DEBOUNCE).length;

    await repository.writeAsync("a.txt", "changed\n");
    await writeFile(path.join(repository.gitFolder, "packed-refs"), "# pack-refs with: peeled fully-peeled sorted\n");
    await fireNextAsync(DEBOUNCE);
    await untilChangesAsync(2);

    assert.deepEqual([before, changes], [1, [{ key: KEY, sequence: 1 }, { key: KEY, sequence: 2 }]]);
  });

  test("makes the ignore check forget the worktree's answers when its index changes, but not for another file in the git folder", async () => {
    const forgotten = vi.spyOn(IgnoredPaths.prototype, "forgetIndex");
    const earlier = vi.mocked(watch).mock.results.length;
    monitor.watch(KEY, repository.folder, folders());
    const [own] = watchersOf(earlier);
    assert.ok(!Object.isUndefined(own));
    await startedAsync();
    const other = seenAsync(own, t => t === "description");
    await writeFile(path.join(repository.gitFolder, "description"), "other\n");
    await other;
    const before = forgotten.mock.calls.length;

    const index = seenAsync(own, t => t === "index");
    await repository.writeAsync("a.txt", "changed\n");
    await repository.runGitAsync(["add", "a.txt"]);
    await index;

    assert.deepEqual([before, forgotten.mock.calls.at(-1)], [0, [repository.folder]]);
  });

  test("refreshes when the file system names no file for a change", async () => {
    const earlier = vi.mocked(watch).mock.results.length;
    monitor.watch(KEY, repository.folder, folders());
    const [own] = watchersOf(earlier);
    assert.ok(!Object.isUndefined(own));
    await startedAsync();
    monitor.setVisible(KEY, true);
    await fireNextAsync(DEBOUNCE);
    await untilChangesAsync(1);

    await repository.writeAsync("a.txt", "changed\n");
    own.emit("change", "rename", null);
    await fireNextAsync(DEBOUNCE);
    await untilChangesAsync(2);

    assert.deepEqual(changes, [{ key: KEY, sequence: 1 }, { key: KEY, sequence: 2 }]);
  });

  test("announces the module's own write at once without reading the status, and holds back the refreshes its changes start while it runs", async () => {
    monitor.watch(KEY, repository.folder, folders());
    await startedAsync();
    const reads = (): number => supervisor.requests.filter(t => t.arguments.includes("status")).length;
    const earlier = waits.length;

    monitor.notifyWriting(KEY);
    monitor.setVisible(KEY, true);
    await repository.runGitAsync(["commit", "--quiet", "--allow-empty", "-m", "Written"]);
    const during = [changes.length, reads(), waits.slice(earlier).map(t => t.milliseconds)];
    monitor.notifyWritten(KEY);

    assert.deepEqual([during, changes, reads()], [[0, 0, [POLL]], [{ key: KEY, sequence: 1 }], 0]);
  });

  test("skips a refresh a write began during its wait, drops a status read a write began during, and ignores writes to a key it doesn't watch", async () => {
    monitor.watch(KEY, repository.folder, folders());
    await startedAsync();
    monitor.notifyWriting(OTHER);
    monitor.notifyWritten(OTHER);
    const original = StatusReader.prototype.checkAsync;
    const reads = vi.spyOn(StatusReader.prototype, "checkAsync");
    monitor.setVisible(KEY, true);
    const held = await nextWaitAsync(DEBOUNCE);
    monitor.notifyWriting(KEY);
    held.fire();
    await new Promise<void>(resolve => setImmediate(resolve));
    const skipped = reads.mock.calls.length;
    monitor.notifyWritten(KEY);
    const hooked = Promise.withResolvers<void>();
    reads.mockImplementation(async function (this: StatusReader, ...values: Parameters<StatusReader["checkAsync"]>) {
      monitor.notifyWriting(KEY);
      try {
        return await original.apply(this, values);
      } finally {
        hooked.resolve();
      }
    });
    monitor.setVisible(KEY, false);
    monitor.setVisible(KEY, true);
    await fireNextAsync(DEBOUNCE);
    await hooked.promise;
    await monitor.disposeAsync();

    assert.deepEqual([monitor.generationOf(OTHER), skipped, reads.mock.calls.length > 0, changes], [0, 0, true, [{ key: KEY, sequence: 1 }]]);
  });

  test("stays quiet when a refresh after a write finds the status a read took once the write ended, but not one a read took while it ran", async () => {
    monitor.watch(KEY, repository.folder, folders());
    await startedAsync();
    const statuses = new StatusReader(new ProgramRunner(supervisor.context), AppDatabases.none);
    const spanning = monitor.generationOf(KEY);
    monitor.notifyWriting(KEY);
    await repository.runGitAsync(["commit", "--quiet", "--allow-empty", "-m", "Written"]);
    monitor.notifyWritten(KEY);
    monitor.observe(KEY, spanning, (await statuses.readAsync(folders())).fingerprint);
    monitor.setVisible(KEY, true);
    await fireNextAsync(DEBOUNCE);
    await untilChangesAsync(2);

    monitor.notifyWriting(KEY);
    await repository.runGitAsync(["commit", "--quiet", "--allow-empty", "-m", "Written again"]);
    monitor.notifyWritten(KEY);
    monitor.observe(KEY, monitor.generationOf(KEY), (await statuses.readAsync(folders())).fingerprint);
    await fireNextAsync(POLL);
    await fireNextAsync(DEBOUNCE);
    await monitor.disposeAsync();

    assert.deepEqual(changes, [{ key: KEY, sequence: 1 }, { key: KEY, sequence: 2 }, { key: KEY, sequence: 3 }]);
  });

  test("polls while the pane is visible, finding a further edit to a changed file, and stops when it is hidden, once however often", async () => {
    monitor.watch(KEY, repository.folder, folders());
    await startedAsync();
    const earlier = waits.length;
    monitor.setVisible(KEY, true);
    monitor.setVisible(KEY, true);
    await fireNextAsync(DEBOUNCE);
    await untilChangesAsync(1);
    await repository.writeAsync("a.txt", "changed once\n");
    await fireNextAsync(POLL);
    await fireNextAsync(DEBOUNCE);
    await untilChangesAsync(2);
    await repository.writeAsync("a.txt", "changed twice, longer\n");
    await fireNextAsync(POLL);
    await fireNextAsync(DEBOUNCE);
    await untilChangesAsync(3);
    const poll = await nextWaitAsync(POLL);

    monitor.setVisible(KEY, false);
    monitor.setVisible(KEY, false);
    await monitor.disposeAsync();

    assert.deepEqual(changes, [{ key: KEY, sequence: 1 }, { key: KEY, sequence: 2 }, { key: KEY, sequence: 3 }]);
    assert.deepEqual([poll.isCleared, waits.slice(earlier).filter(t => t.milliseconds === POLL).length], [true, 3]);
    const statuses = supervisor.requests.filter(t => t.arguments.includes("status"));
    assert.equal(statuses.length, 3);
    assert.ok(statuses.every(t => t.arguments.includes("--no-optional-locks")));
  });

  describe("checking a slow repository", () => {
    type Check = (this: StatusReader, folders: RepositoryFolders, signal: AbortSignal) => Promise<GitStatus>;
    const originalCheck: Check = StatusReader.prototype.checkAsync;
    const checksOf = (check: Check): (() => number) => {
      const spied = vi.spyOn(StatusReader.prototype, "checkAsync").mockImplementation(check);
      return () => spied.mock.calls.length;
    };
    const debounces = (): number => waits.filter(t => t.milliseconds === DEBOUNCE).length;
    const refreshesOf = (refresh: () => Promise<boolean>): (() => number) => {
      const spied = vi.spyOn(IndexRefresher.prototype, "refreshAsync").mockImplementation(refresh);
      return () => spied.mock.calls.length;
    };

    beforeEach(() => {
      refreshesOf(() => Promise.resolve(false));
    });

    test("pauses three times as long as the last check took, a minute at most, and checks at once when it shows again", async () => {
      pauses = new Set([30_000, 60_000]);
      let took = 10_000;
      const checks = checksOf(async function (this: StatusReader, ...values) {
        const status = await originalCheck.apply(this, values);
        now += took;
        return status;
      });
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(1);

      await repository.writeAsync("a.txt", "changed once\n");
      await fireNextAsync(POLL);
      const pause = await nextWaitAsync(30_000);
      await fireNextAsync(POLL);
      const during = checks();
      took = 40_000;
      pause.fire();
      await untilChangesAsync(2);
      await repository.writeAsync("a.txt", "changed twice, longer\n");
      await fireNextAsync(POLL);
      const longest = await nextWaitAsync(60_000);
      monitor.setVisible(KEY, false);
      monitor.setVisible(KEY, true);
      await untilChangesAsync(3);

      assert.deepEqual([during, checks(), debounces(), longest.isCleared], [1, 3, 1, true]);
    });

    test("starts no check while hidden for a change in the git folder, and one when it shows again", async () => {
      const checks = checksOf(originalCheck);
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(1);
      monitor.setVisible(KEY, false);
      const noticed = monitor.markOf(KEY).noticed;
      const earlier = debounces();

      await repository.runGitAsync(["commit", "--quiet", "--allow-empty", "-m", "Hidden"]);
      await vi.waitFor(() => assert.notEqual(monitor.markOf(KEY).noticed, noticed), 10_000);
      const hidden = [debounces() - earlier, checks()];
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(2);

      assert.deepEqual([hidden, checks()], [[0, 1], 2]);
    });

    test.each<[string, () => void]>([
      ["is hidden", () => monitor.setVisible(KEY, false)],
      ["took too long to read", () => monitor.noteTimedOut(KEY)]
    ])("runs no check for a pause that ends once the worktree %s", async (_, end) => {
      const checks = checksOf(originalCheck);
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      monitor.setVisible(KEY, true);
      const pause = await nextWaitAsync(DEBOUNCE);
      end();
      pause.fire();
      // Everything the pause's end starts has started by then.
      await new Promise<void>(resolve => {
        setImmediate(resolve);
      });

      assert.equal(checks(), 0);
    });

    test("tells nothing after a check that finds what the last one found", async () => {
      const checks = checksOf(originalCheck);
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(1);

      await fireNextAsync(POLL);
      await fireNextAsync(DEBOUNCE);
      await vi.waitFor(() => assert.equal(checks(), 2), 10_000);
      await fireNextAsync(POLL);
      // The next check's wait starts only once the one before has ended.
      await nextWaitAsync(DEBOUNCE);

      assert.deepEqual([checks(), changes.length], [2, 1]);
    });

    test("stops checking once git takes too long, saying so once, until a read ends in time, the module writes or it shows again", async () => {
      let isSlow = true;
      const checks = checksOf(async function (this: StatusReader, ...values) {
        if (isSlow)
          throw new ProgramTimedOutException("git", 30_000);
        return await originalCheck.apply(this, values);
      });
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      await untilLinesAsync(1);
      monitor.noteTimedOut(KEY);
      monitor.noteTimedOut(OTHER);
      await fireNextAsync(POLL);
      await fireNextAsync(POLL);
      const whileStopped = [debounces(), checks(), [...stopped], [...lines]];

      monitor.setVisible(KEY, false);
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      await untilLinesAsync(2);
      isSlow = false;
      const mark = monitor.markOf(KEY);
      now += 1;
      monitor.remember(KEY, mark, await new StatusReader(new ProgramRunner(supervisor.context), AppDatabases.none).readUncountedAsync(folders()));
      now += 1;
      await fireNextAsync(POLL);
      await fireNextAsync(DEBOUNCE);
      await vi.waitFor(() => assert.equal(checks(), 3), 10_000);
      monitor.noteTimedOut(KEY);
      monitor.notifyWriting(KEY);
      monitor.notifyWritten(KEY);
      await fireNextAsync(POLL);
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(3);

      const line = `Stopped checking the worktree at ${repository.folder} for changes, as git took too long to read its status.`;
      assert.deepEqual([whileStopped, checks(), stopped, lines], [[1, 1, [KEY], [line]], 4, [KEY, KEY, KEY], [line, line, line]]);
    });

    test("checks again after a check gave way to a person's read, by that read when nothing changed since it began", async () => {
      const checks = checksOf(async () => {
        throw new RunYieldedException();
      });
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      const again = await nextWaitAsync(DEBOUNCE);
      now += 1;
      const mark = monitor.markOf(KEY);
      const read = await new StatusReader(new ProgramRunner(supervisor.context), AppDatabases.none).readUncountedAsync(folders());
      monitor.remember(KEY, mark, read);
      again.fire();
      await untilChangesAsync(1);

      assert.deepEqual([checks(), monitor.recentOf(KEY) === read, lines], [1, true, []]);
    });

    const settleAsync = (): Promise<void> => new Promise<void>(resolve => {
      setImmediate(resolve);
    });
    const readUncountedAsync = (): Promise<GitStatus> => new StatusReader(new ProgramRunner(supervisor.context), AppDatabases.none).readUncountedAsync(folders());
    const showAsync = async (): Promise<void> => {
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
    };

    test.each<[string, boolean]>([["ends in time", false], ["takes too long", true]])("starts no check while the read it gave way to runs, nor after one that %s", async (_, isLate) => {
      const checks = checksOf(async () => {
        throw new RunYieldedException();
      });
      await showAsync();
      const again = await nextWaitAsync(DEBOUNCE);
      const status = await readUncountedAsync();
      now += 1;
      const held = Promise.withResolvers<void>();
      const reading = monitor.readAsync(KEY, async () => {
        const mark = monitor.markOf(KEY);
        await held.promise;
        if (isLate)
          monitor.noteTimedOut(KEY);
        else
          monitor.remember(KEY, mark, status);
      });
      again.fire();
      await settleAsync();
      const during = checks();
      held.resolve();
      await reading;
      await settleAsync();

      assert.deepEqual([during, checks(), changes.length, stopped], [1, 1, isLate ? 0 : 1, isLate ? [KEY] : []]);
    });

    test.each([
      ["ends before the check's own pause", false],
      ["goes on past the check's own pause", true]
    ])("answers a check by the slow read it gave way to, though the poll came round meanwhile, and rests after it, when the read %s", async (_, isPastPause) => {
      pauses = new Set([59_999]);
      let isYielding = true;
      const checks = checksOf(async function (this: StatusReader, ...values) {
        if (isYielding)
          throw new RunYieldedException();
        return await originalCheck.apply(this, values);
      });
      await showAsync();
      const again = await nextWaitAsync(DEBOUNCE);
      isYielding = false;
      const status = await readUncountedAsync();
      now += 1;
      const held = Promise.withResolvers<void>();
      const reading = monitor.readAsync(KEY, async () => {
        const mark = monitor.markOf(KEY);
        await held.promise;
        monitor.remember(KEY, mark, status);
      });
      if (isPastPause)
        again.fire();
      for (let i = 0; i < 3; i++) {
        now += 5_000;
        await fireNextAsync(POLL);
      }
      now += 5_000;
      held.resolve();
      await reading;
      if (!isPastPause) {
        await fireNextAsync(POLL);
        again.fire();
      }
      await untilChangesAsync(1);
      const answered = checks();
      now += 1;
      await fireNextAsync(POLL);
      const pause = await nextWaitAsync(59_999);
      const resting = checks();
      pause.fire();
      await vi.waitFor(() => assert.equal(checks(), 2), 10_000);

      assert.deepEqual([answered, resting, changes.length], [1, 1, 1]);
    });

    test("rests after a view's slow read before the check of a change that came while it ran", async () => {
      pauses = new Set([60_000]);
      const checks = checksOf(originalCheck);
      await showAsync();
      await untilChangesAsync(1);
      const status = await readUncountedAsync();
      const held = Promise.withResolvers<void>();
      const reading = monitor.readAsync(KEY, async () => {
        const mark = monitor.markOf(KEY);
        await held.promise;
        monitor.remember(KEY, mark, status);
      });
      await repository.runGitAsync(["commit", "--quiet", "--allow-empty", "-m", "Meanwhile"]);
      await fireNextAsync(DEBOUNCE);
      await settleAsync();
      now += 20_000;
      held.resolve();
      await reading;
      const pause = await nextWaitAsync(60_000);
      const resting = checks();
      pause.fire();
      await untilChangesAsync(2);

      assert.deepEqual([resting, checks()], [1, 2]);
    });

    test.each([
      ["the check of a change that came while it ran", true, false],
      ["the check of a change that came right after it", false, true],
      ["the next poll's check, when nothing changed", false, false]
    ])("rests after a view's slow read, though the check that gives way to it ends later, before %s", async (_, isChangedMeanwhile, isChangedAfter) => {
      pauses = new Set([59_999, 60_000]);
      const yielded = Promise.withResolvers<void>();
      cleanUps.add(() => yielded.resolve());
      let isFirst = true;
      const checks = checksOf(async function (this: StatusReader, ...values) {
        if (!isFirst)
          return await originalCheck.apply(this, values);
        isFirst = false;
        await yielded.promise;
        throw new RunYieldedException();
      });
      const changeAsync = async (): Promise<void> => {
        const { noticed } = monitor.markOf(KEY);
        await repository.runGitAsync(["commit", "--quiet", "--allow-empty", "-m", "Meanwhile"]);
        await vi.waitFor(() => assert.notEqual(monitor.markOf(KEY).noticed, noticed), 10_000);
      };
      const status = await readUncountedAsync();
      await showAsync();
      await vi.waitFor(() => assert.equal(checks(), 1), 10_000);
      now += 1;
      await monitor.readAsync(KEY, async () => {
        const mark = monitor.markOf(KEY);
        if (isChangedMeanwhile)
          await changeAsync();
        now += 20_000;
        monitor.remember(KEY, mark, status);
      });
      yielded.resolve();
      if (!isChangedMeanwhile) {
        const answering = await nextWaitAsync(DEBOUNCE);
        if (isChangedAfter)
          await changeAsync();
        answering.fire();
      }
      const isChanged = isChangedMeanwhile || isChangedAfter;
      if (!isChanged) {
        await untilChangesAsync(1);
        now += 1;
        await fireNextAsync(POLL);
      }
      const pause = await nextWaitAsync(isChanged ? 60_000 : 59_999);
      const resting = checks();
      pause.fire();
      await vi.waitFor(() => assert.equal(checks(), 2), 10_000);
      await untilChangesAsync(1);

      assert.deepEqual([resting, changes.length], [1, 1]);
    });

    test("answers the reads that follow a write for a second by the first of them, in a worktree whose files aren't watched, until the next write", async () => {
      await showAsync();
      await untilChangesAsync(1);
      const answers: boolean[] = [];
      const status = await readUncountedAsync();
      const writeAndRead = (): void => {
        monitor.notifyWriting(KEY);
        monitor.notifyWritten(KEY);
        answers.push(Object.isNull(monitor.recentOf(KEY)));
        monitor.remember(KEY, monitor.markOf(KEY), status);
        answers.push(monitor.recentOf(KEY) === status);
      };

      writeAndRead();
      writeAndRead();
      now += Resources.statusReuseMilliseconds + 1;
      answers.push(Object.isNull(monitor.recentOf(KEY)));
      monitor.remember(KEY, monitor.markOf(KEY), status);
      answers.push(Object.isNull(monitor.recentOf(KEY)));

      assert.deepEqual(answers, [true, true, true, true, true, true]);
    });

    test("ends with its worktrees without waiting for a read that still runs, of a watched worktree or another", async () => {
      const checks = checksOf(originalCheck);
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      monitor.setVisible(KEY, true);
      const pause = await nextWaitAsync(DEBOUNCE);
      const held = Promise.withResolvers<string>();
      const readings = [KEY, OTHER].map(t => monitor.readAsync(t, () => held.promise));
      pause.fire();
      await settleAsync();
      await monitor.disposeAsync();
      held.resolve("read");

      assert.deepEqual([await Promise.all(readings), checks()], [["read", "read"], 0]);
    });

    test.each([
      ["after", true],
      ["before", false]
    ])("ends a check once its worktree is hidden, logging nothing, and starts one without a pause when it shows again %s that check ended", async (_, hasEnded) => {
      const signals: AbortSignal[] = [];
      const checks = checksOf(async function (this: StatusReader, at, signal) {
        signals.push(signal);
        if (signals.length > 1)
          return await originalCheck.call(this, at, signal);
        return await new Promise<GitStatus>((_, reject) => {
          signal.addEventListener("abort", () => {
            now += 40_000;
            reject(new Error("The check ended."));
          });
        });
      });
      await showAsync();
      await vi.waitFor(() => assert.equal(checks(), 1), 10_000);
      monitor.setVisible(KEY, false);
      if (hasEnded)
        await settleAsync();
      const hidden = [signals[0]?.aborted, checks(), changes.length];
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(1);

      assert.deepEqual([hidden, checks(), signals[1]?.aborted, lines], [[true, 1, 0], 2, false, []]);
    });

    test.each<[string, () => Promise<void>]>([
      ["a read", async () => {
        const mark = monitor.markOf(KEY);
        monitor.remember(KEY, mark, await readUncountedAsync());
      }],
      ["a check", async () => {
        now += 1;
        monitor.setVisible(KEY, false);
        monitor.setVisible(KEY, true);
        await fireNextAsync(DEBOUNCE);
      }]
    ])("tells once that %s ended in time after git took too long, though it found what was shown before, with the status it found", async (_, recoverAsync) => {
      await showAsync();
      await untilChangesAsync(1);
      now += 2_000;
      monitor.noteTimedOut(KEY);
      const old = monitor.recentOf(KEY);
      await recoverAsync();
      await untilChangesAsync(2);
      const found = monitor.recentOf(KEY);
      monitor.remember(KEY, monitor.markOf(KEY), await readUncountedAsync());

      assert.deepEqual([old, found instanceof GitStatus, changes.length], [null, true, 2]);
    });

    test("tells a write after git took too long once, not again for the read that write starts", async () => {
      await showAsync();
      await untilChangesAsync(1);
      monitor.noteTimedOut(KEY);
      const before = monitor.markOf(KEY);
      const during = await readUncountedAsync();
      monitor.notifyWriting(KEY);
      monitor.remember(KEY, before, during);
      const writing = changes.length;
      monitor.notifyWritten(KEY);
      monitor.remember(KEY, before, during);
      monitor.remember(KEY, monitor.markOf(KEY), await readUncountedAsync());

      assert.deepEqual([writing, changes.length], [1, 2]);
    });

    test("answers the read of a shown status's line counts with that status, in a worktree whose files aren't watched, for as long as reading it took", async () => {
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      monitor.notifyWriting(KEY);
      monitor.notifyWritten(KEY);
      const unread = monitor.shownOf(KEY);
      const status = await readUncountedAsync();
      const mark = monitor.markOf(KEY);
      now += 20_000;
      monitor.remember(KEY, mark, status);
      const other = monitor.recentOf(KEY);
      now += 20_000;
      const later = monitor.recentOf(KEY);
      const kept = monitor.shownOf(KEY);
      now += 1;
      const old = monitor.shownOf(KEY);
      now -= 20_001;
      monitor.notifyWriting(KEY);
      const writing = monitor.shownOf(KEY);
      monitor.notifyWritten(KEY);

      assert.deepEqual([unread, other === status, later, kept === status, old, writing, monitor.shownOf(KEY), monitor.shownOf(OTHER)], [null, true, null, true, null, null, null, null]);
    });

    test("answers the read of a shown status's line counts with that status for a second once the watch noticed a change", async () => {
      await showAsync();
      await untilChangesAsync(1);
      now += 2_000;
      const mark = monitor.markOf(KEY);
      const status = await readUncountedAsync();
      now += 20_000;
      monitor.remember(KEY, mark, status);
      await repository.runGitAsync(["commit", "--quiet", "--allow-empty", "-m", "Meanwhile"]);
      await vi.waitFor(() => assert.notEqual(monitor.markOf(KEY).noticed, mark.noticed), 10_000);
      now += 1_000;
      const lasting = monitor.shownOf(KEY);
      now += 1;

      assert.deepEqual([lasting === status, monitor.shownOf(KEY)], [true, null]);
    });

    test("answers the read of a shown status's line counts with the one a changed event was sent for, not with an earlier read's", async () => {
      await showAsync();
      await untilChangesAsync(1);
      const status = await readUncountedAsync();
      monitor.remember(KEY, monitor.markOf(KEY), status);
      await repository.writeAsync("a.txt", "changed\n");
      now += 1;
      await fireNextAsync(POLL);
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(2);

      const shown = monitor.shownOf(KEY);

      assert.deepEqual([shown === monitor.recentOf(KEY), shown?.entries.map(t => t.path)], [true, ["a.txt"]]);
    });

    test("answers the reads a changed event starts with the status it was sent for, for a second and until a write", async () => {
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      const unread = monitor.recentOf(KEY);
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(1);

      const told = monitor.recentOf(KEY);
      now += 1_000;
      const lasting = monitor.recentOf(KEY);
      now += 1;
      const old = monitor.recentOf(KEY);
      now -= 1;
      monitor.notifyWriting(KEY);
      const writing = monitor.recentOf(KEY);
      monitor.notifyWritten(KEY);

      assert.ok(told instanceof GitStatus);
      assert.deepEqual([unread, lasting === told, old, writing, monitor.recentOf(KEY), monitor.recentOf(OTHER)], [null, true, null, null, null, null]);
    });

    // Waits until the check that runs has ended, with what follows it: a poll's check waits for that, and then for the pause.
    const pausedAsync = async (pause: number): Promise<IHeldWait> => {
      await fireNextAsync(POLL);
      return await nextWaitAsync(pause);
    };
    const slowChecks = (took: () => number): (() => number) => checksOf(async function (this: StatusReader, ...values) {
      const status = await originalCheck.apply(this, values);
      now += took();
      return status;
    });

    test("has git refresh a copy of the index after a check of a second or more, and once for each index", async () => {
      let took = 999;
      const checks = slowChecks(() => took);
      const refreshes = refreshesOf(() => Promise.resolve(false));
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      pauses = new Set([2_997, 3_000]);
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      const quick = await pausedAsync(2_997);
      const counts = [refreshes()];
      took = 1_000;
      quick.fire();
      const slow = await pausedAsync(3_000);
      counts.push(refreshes());
      slow.fire();
      const again = await pausedAsync(3_000);
      counts.push(refreshes());
      await repository.writeAsync("b.txt", "b\n");
      await repository.runGitAsync(["add", "b.txt"]);
      again.fire();
      await pausedAsync(3_000);
      counts.push(refreshes());

      assert.deepEqual([counts, checks()], [[0, 1, 1, 2], 4]);
    });

    test("tries again for the same index after the refresh gave way to a read, but not after it failed, which it logs", async () => {
      slowChecks(() => 1_000);
      const answers: readonly Error[] = [new RunYieldedException(), new Error("no room")];
      let asked = 0;
      const refreshes = refreshesOf(() => Promise.reject(answers[asked++] ?? new Error("asked once too often")));
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      pauses = new Set([3_000]);
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      (await pausedAsync(3_000)).fire();
      (await pausedAsync(3_000)).fire();
      await pausedAsync(3_000);

      assert.deepEqual([refreshes(), lines], [2, [`Couldn't refresh a copy of the index of the worktree at ${repository.folder}, so its status stays slow: Error: no room`]]);
    });

    test("has git refresh the same index again once a status takes over twice as long as the first after the refresh", async () => {
      const times = [5_000, 1_500, 3_000, 3_001, 1_200, 1_200];
      let at = 0;
      slowChecks(() => times[at++] ?? 0);
      const refreshes = refreshesOf(() => Promise.resolve(true));
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      pauses = new Set(times.map(t => 3 * t));
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      const counts: number[] = [];
      for (const took of times) {
        const pause = await pausedAsync(3 * took);
        counts.push(refreshes());
        pause.fire();
      }

      assert.deepEqual(counts, [1, 1, 1, 2, 2, 2]);
    });

    test.each<[string, () => Promise<boolean>, number]>([
      ["failed", () => Promise.reject(new Error("no room")), 1],
      ["was refused", () => Promise.resolve(false), 0]
    ])("tries a refresh that %s no second time while statuses stay as slow, also after a quick one", async (_, refresh, logged) => {
      const times = [500, 5_000, 5_000, 5_000];
      let at = 0;
      slowChecks(() => times[at++] ?? 0);
      const refreshes = refreshesOf(refresh);
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      pauses = new Set(times.map(t => 3 * t));
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      const counts: number[] = [];
      for (const took of times) {
        const pause = await pausedAsync(3 * took);
        counts.push(refreshes());
        pause.fire();
      }

      assert.deepEqual([counts, lines.length], [[0, 1, 1, 1], logged]);
    });

    test.each<[string, boolean]>([
      ["a check", false],
      ["a view's read", true]
    ])("has git refresh the same index again when %s took too long after a quick status, but not when the first one after a refresh did", async (_, isView) => {
      let isStopping = true;
      const checks = checksOf(async function (this: StatusReader, ...values) {
        if (isStopping) {
          now += 30_000;
          throw new ProgramTimedOutException("git", 30_000);
        }
        const status = await originalCheck.apply(this, values);
        now += 100;
        return status;
      });
      const refreshes = refreshesOf(() => Promise.resolve(true));
      const stopAsync = async (): Promise<void> => {
        if (isView)
          await monitor.readAsync(KEY, () => Promise.resolve(monitor.noteTimedOut(KEY)));
        else {
          monitor.setVisible(KEY, false);
          monitor.setVisible(KEY, true);
          await fireNextAsync(DEBOUNCE);
        }
      };
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      await vi.waitFor(() => assert.equal(refreshes(), 1), 10_000);
      isStopping = false;
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(1);
      isStopping = true;
      await stopAsync();
      await vi.waitFor(() => assert.equal(refreshes(), 2), 10_000);
      const marks = vi.spyOn(IndexCopies, "markAsync");
      await fireNextAsync(DEBOUNCE);
      await vi.waitFor(() => assert.equal(stopped.length, 3), 10_000);
      // The stop looks at the index once, and decides on it at once.
      await vi.waitFor(() => assert.equal(marks.mock.settledResults.filter(t => t.type === "fulfilled").length, 1), 10_000);
      await settleAsync();
      const next = waits.filter(t => t.milliseconds === DEBOUNCE && !t.isTaken && !t.isCleared).length;

      assert.deepEqual([refreshes(), stopped.length, checks(), next], [2, 3, isView ? 3 : 4, 0]);
    });

    test("has git refresh no index after a check that failed, however long it took, before a refresh and after one", async () => {
      const ends = [false, true, false, false];
      let at = 0;
      checksOf(async function (this: StatusReader, ...values) {
        now += 5_000;
        if (ends[at++] !== true)
          throw new Error("no status");
        return await originalCheck.apply(this, values);
      });
      const refreshes = refreshesOf(() => Promise.resolve(true));
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      pauses = new Set([15_000]);
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      const counts: number[] = [];
      for (const _ of ends) {
        const pause = await pausedAsync(15_000);
        counts.push(refreshes());
        pause.fire();
      }

      assert.deepEqual(counts, [0, 1, 1, 1]);
    });

    test("tries again for an index that changed while git refreshed a copy of it", async () => {
      slowChecks(() => 1_000);
      const refreshes = refreshesOf(async () => {
        if (refreshes() === 1) {
          await repository.writeAsync("b.txt", "b\n");
          await repository.runGitAsync(["add", "b.txt"]);
        }
        return false;
      });
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      pauses = new Set([3_000]);
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      const counts: number[] = [];
      for (let i = 0; i < 3; i++) {
        const pause = await pausedAsync(3_000);
        counts.push(refreshes());
        pause.fire();
      }

      assert.deepEqual(counts, [1, 2, 2]);
    });

    test("has git refresh the index after a view's slow read that answers the check, with no check of its own", async () => {
      const checks = checksOf(originalCheck);
      const refreshes = refreshesOf(() => Promise.resolve(false));
      await showAsync();
      await untilChangesAsync(1);
      const status = await readUncountedAsync();
      now += 1;
      for (const took of [999, 1_000, 1_000]) {
        await monitor.readAsync(KEY, () => {
          const mark = monitor.markOf(KEY);
          now += took;
          monitor.remember(KEY, mark, status);
          return Promise.resolve();
        });
        if (took === 1_000) {
          await fireNextAsync(DEBOUNCE);
          await vi.waitFor(() => assert.equal(refreshes(), 1), 10_000);
          await settleAsync();
        }
      }

      assert.deepEqual([checks(), refreshes()], [1, 1]);
    });

    test("has git refresh the index once a view's read took too long, again after a minute when a read came first, and checks once more after it", async () => {
      const checks = checksOf(() => Promise.reject(new ProgramTimedOutException("git", 30_000)));
      const answers = [new RunYieldedException(), new RunYieldedException(), true];
      let asked = 0;
      const refreshes = refreshesOf(() => {
        const answer = answers[asked++] ?? false;
        return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
      });
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      pauses = new Set([60_000]);
      const held = Promise.withResolvers<void>();
      cleanUps.add(() => held.resolve());
      const reading = monitor.readAsync(KEY, async () => {
        await held.promise;
        monitor.noteTimedOut(KEY);
      });
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      held.resolve();
      await reading;
      const counts: number[] = [];
      for (let i = 0; i < 2; i++) {
        const pause = await nextWaitAsync(60_000);
        counts.push(refreshes());
        pause.fire();
      }
      await vi.waitFor(() => assert.equal(refreshes(), 3), 10_000);
      const before = checks();
      await fireNextAsync(DEBOUNCE);
      await vi.waitFor(() => assert.equal(stopped.length, 2), 10_000);
      await monitor.disposeAsync();

      assert.deepEqual([counts, before, checks(), refreshes(), stopped], [[1, 2], 0, 1, 3, [KEY, KEY]]);
    });

    test.each<[string, () => void]>([
      ["is hidden", () => monitor.setVisible(KEY, false)],
      ["shows again", () => {
        monitor.setVisible(KEY, false);
        monitor.setVisible(KEY, true);
      }],
      ["is no longer watched", () => monitor.unwatch(KEY)]
    ])("waits no longer to refresh the index of a stopped worktree that %s", async (_, end) => {
      checksOf(originalCheck);
      const refreshes = refreshesOf(() => Promise.reject(new RunYieldedException()));
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      pauses = new Set([60_000]);
      monitor.setVisible(KEY, true);
      monitor.noteTimedOut(KEY);
      const pause = await nextWaitAsync(60_000);
      end();
      await settleAsync();

      assert.deepEqual([pause.isCleared, refreshes(), waits.filter(t => t.milliseconds === 60_000).length], [true, 1, 1]);
    });

    test("leaves the index alone once the worktree is hidden, or while the module writes", async () => {
      const refreshes = refreshesOf(() => Promise.resolve(false));
      const during = [(): void => monitor.setVisible(KEY, false), (): void => monitor.notifyWriting(KEY)];
      const ended = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
      let count = 0;
      checksOf(async function (this: StatusReader, ...values) {
        const status = await originalCheck.apply(this, values);
        now += 1_000;
        during[count]?.();
        ended[count++]?.resolve();
        return status;
      });
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      for (const { promise } of ended) {
        monitor.setVisible(KEY, true);
        await fireNextAsync(DEBOUNCE);
        await promise;
        await new Promise<void>(resolve => timers.setImmediate(resolve));
      }
      await monitor.disposeAsync();

      assert.equal(refreshes(), 0);
    });

    test("reads the status of a worktree whose check was stopped from a refreshed copy, leaving its index as it was, and drops the copy with the watch", async () => {
      vi.mocked(IndexRefresher.prototype.refreshAsync).mockRestore();
      let isStopping = true;
      checksOf(async function (this: StatusReader, ...values) {
        if (!isStopping)
          return await originalCheck.apply(this, values);
        isStopping = false;
        now += 30_000;
        throw new ProgramTimedOutException("git", 30_000);
      });
      await utimes(path.join(repository.folder, "a.txt"), 1_000_000_000, 1_000_000_000);
      const index = await readFile(path.join(repository.gitFolder, "index"));
      const copies = path.join(await supervisor.context.getWorkFolderAsync(), "index-copies");
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(1);
      const kept = (await readdir(copies)).length;
      await monitor.disposeAsync();

      assert.deepEqual([stopped, kept, await readdir(copies)], [[KEY], 1, []]);
      assert.deepEqual(await readFile(path.join(repository.gitFolder, "index")), index);
    });
  });

  test("forgets an unwatched worktree and ends its waits", async () => {
    monitor.watch(KEY, repository.folder, folders());
    await startedAsync();
    const earlier = waits.length;
    monitor.setVisible(KEY, true);
    const debounce = await nextWaitAsync(DEBOUNCE);
    const poll = await nextWaitAsync(POLL);

    monitor.unwatch(KEY);
    monitor.notifyWritten(KEY);
    monitor.setVisible(KEY, false);
    await monitor.disposeAsync();

    assert.deepEqual([changes, debounce.isCleared, poll.isCleared, waits.length, supervisor.requests.length], [[], true, true, earlier + 2, 0]);
  });

  test("announces a refresh that finds the repository moved on from the first read after a write, though a later read found it there", async () => {
    monitor.watch(KEY, repository.folder, folders());
    await startedAsync();
    const statuses = new StatusReader(new ProgramRunner(supervisor.context), AppDatabases.none);
    monitor.setVisible(KEY, true);
    await fireNextAsync(DEBOUNCE);
    await untilChangesAsync(1);

    monitor.notifyWriting(KEY);
    monitor.notifyWritten(KEY);
    const generation = monitor.generationOf(KEY);
    monitor.observe(KEY, generation, "read while the checkout settled");
    monitor.observe(KEY, generation, (await statuses.readAsync(folders())).fingerprint);
    await fireNextAsync(POLL);
    await fireNextAsync(DEBOUNCE);
    await untilChangesAsync(3);

    assert.deepEqual(changes, [{ key: KEY, sequence: 1 }, { key: KEY, sequence: 2 }, { key: KEY, sequence: 3 }]);
  });

  test("waits on disposal for a refresh that ends after its worktree is unwatched, neither announcing nor logging it", async () => {
    monitor.watch(KEY, repository.folder, folders());
    await startedAsync();
    monitor.setVisible(KEY, true);
    const started = supervisor.waitForStartAsync();
    await fireNextAsync(DEBOUNCE);
    await started;

    monitor.unwatch(KEY);
    await monitor.disposeAsync();

    assert.deepEqual([changes, lines, supervisor.events.map(t => t.split(" ")[0])], [[], [], ["start", "exit"]]);
  });

  test("drops a refresh that a write starts or ends during, leaving the write's own announcement", async () => {
    monitor.watch(KEY, repository.folder, folders());
    await startedAsync();
    monitor.setVisible(KEY, true);
    const started = supervisor.waitForStartAsync();
    await fireNextAsync(DEBOUNCE);
    await started;
    monitor.notifyWriting(KEY);
    monitor.notifyWritten(KEY);

    await monitor.disposeAsync();

    assert.deepEqual(changes, [{ key: KEY, sequence: 1 }]);
  });

  test("logs a watcher's error with its folder, never the key, and closes it", async () => {
    const earlier = vi.mocked(watch).mock.results.length;
    monitor.watch(KEY, repository.folder, folders());
    await startedAsync();
    const [watcher] = watchersOf(earlier);
    assert.ok(!Object.isUndefined(watcher));
    const close = vi.spyOn(watcher, "close");

    watcher.emit("error", new Error("The folder went away."));

    assert.deepEqual(lines, [`Couldn't watch ${repository.gitFolder}, so the module checks the worktree for changes every few seconds instead: Error: The folder went away.`]);
    assert.equal(close.mock.calls.length, 1);
    assert.equal(waits.filter(t => t.milliseconds === POLL && !t.isCleared).length, 1);
    close.mockRestore();
    watcher.close();
  });

  test("logs a folder it can't watch and a status it can't read, and keeps going", async () => {
    const missing = path.join(repository.root, "missing");
    monitor.watch(KEY, missing, new RepositoryFolders(missing, missing, missing));

    monitor.setVisible(KEY, true);
    await fireNextAsync(DEBOUNCE);
    await untilLinesAsync(4);
    monitor.setVisible(KEY, false);

    assert.deepEqual(changes, []);
    assert.equal(lines.filter(t => t.startsWith(`Couldn't watch ${missing}`)).length, 3);
    assert.equal(lines.filter(t => t.startsWith(`Couldn't refresh the status of the worktree at ${missing}: `)).length, 1);
    assert.equal(lines.some(t => t.includes("QA-KEY")), false);
    assert.equal(waits.filter(t => t.milliseconds === POLL && !t.isCleared).length, 1);
    assert.equal(await startedAsync(), WatchStart.Backstop);
  });

  test("starts once it hears its cookie in the git folder and among the branches, leaving neither, so a commit right after the start is heard", async () => {
    await FileEventsFixture.requireTimelyAsync(path.join(repository.root, "file-events"));
    const earlier = vi.mocked(watch).mock.results.length;
    monitor.watch(KEY, repository.folder, folders());
    const [own, branches] = watchersOf(earlier);
    assert.ok(!Object.isUndefined(own) && !Object.isUndefined(branches));
    const heard: string[] = [];
    void seenAsync(own, isCookie).then(() => heard.push("git folder"));
    void seenAsync(branches, isCookie).then(() => heard.push("branches"));

    const start = await startedAsync();
    const left = await cookiesAsync();
    monitor.setVisible(KEY, true);
    await fireNextAsync(DEBOUNCE);
    await untilChangesAsync(1);
    await repository.writeAsync("a.txt", "changed right after the start");
    await repository.runGitAsync(["commit", "--quiet", "-am", "Changed"]);
    await fireNextAsync(DEBOUNCE);
    await untilChangesAsync(2);

    assert.deepEqual([start, heard.sort(), left, changes, lines], [WatchStart.Seen, ["branches", "git folder"], [[], []], [{ key: KEY, sequence: 1 }, { key: KEY, sequence: 2 }], []]);
  });

  test("counts a watch whose cookie it never hears as started at the poll's first tick and logs the folder, leaving the live cookie out of git's status and another watch's cleanup", async () => {
    await FileEventsFixture.requireTimelyAsync(path.join(repository.root, "file-events"));
    const earlier = vi.mocked(watch).mock.results.length;
    monitor.watch(KEY, repository.folder, folders());
    const [own, branches] = watchersOf(earlier);
    assert.ok(!Object.isUndefined(own) && !Object.isUndefined(branches));
    own.removeAllListeners("change");
    await touchingAsync(seenAsync(branches, isCookie));
    const live = await cookiesAsync();
    const status = await new StatusReader(new ProgramRunner(supervisor.context), AppDatabases.none).readAsync(folders());
    monitor.watch(OTHER, repository.folder, folders());
    const other = await startedAsync(OTHER);
    const kept = await cookiesAsync();

    await fireNextAsync(POLL);
    const start = await startedAsync();

    assert.deepEqual([live.map(t => t.length), status.entries.some(t => t.path.includes("noldova-watch")), other, kept, start], [[1, 1], false, WatchStart.Seen, live, WatchStart.Backstop]);
    assert.deepEqual([lines, await cookiesAsync()], [[`Didn't hear the watch of ${repository.gitFolder} start within a few seconds, so the module counts it as started and checks the worktree every few seconds while it is shown.`], [[], []]]);
  });

  test("hears a cookie whose first event the file system lost, or that was written before the watch ran, as on macOS, by writing the cookie again", async () => {
    await FileEventsFixture.requireTimelyAsync(path.join(repository.root, "file-events"));
    const { watch: realWatch } = await vi.importActual<typeof import("node:fs")>("node:fs");
    const earlier = vi.mocked(watch).mock.calls.length;
    const writes = vi.mocked(writeFile).mock.calls.length;
    const cookieWrites = (): number => vi.mocked(writeFile).mock.calls.slice(writes)
      .filter(([file]) => Object.isString(file) && file.startsWith(path.join(repository.gitFolder, "noldova-watch-"))).length;
    let lost = 0;
    vi.mocked(watch).mockImplementationOnce((folder: PathLike, _options: unknown, listener?: WatchListener<string>) =>
      realWatch(folder, { persistent: false }, (event, name) => {
        if (!Object.isNull(name) && isCookie(name) && (lost === 0 || cookieWrites() < 2)) {
          lost++;
          return;
        }
        listener?.(event, name);
      }));
    monitor.watch(KEY, repository.folder, folders());
    assert.deepEqual(vi.mocked(watch).mock.calls[earlier]?.slice(0, 2), [repository.gitFolder, { persistent: false }]);

    const starting = monitor.startedAsync(KEY);
    await fireNextAsync(TOUCH);
    const start = await touchingAsync(starting);

    assert.deepEqual([start, lines, await cookiesAsync()], [WatchStart.Seen, [], [[], []]]);
    assert.ok(lost >= 1 && cookieWrites() >= 2, `${String(lost)} lost cookie events and ${String(cookieWrites())} cookie writes`);
  });

  test("keeps writing a cookie it can't write again until the poll's first tick, and fails on any other error writing it", async () => {
    const touched: unknown[] = [];
    const watchUnheardAsync = async (): Promise<IHeldWait> => {
      const earlier = vi.mocked(watch).mock.results.length;
      const writes = vi.mocked(writeFile).mock.calls.length;
      monitor.watch(KEY, repository.folder, folders());
      const [own, branches] = watchersOf(earlier);
      assert.ok(!Object.isUndefined(own) && !Object.isUndefined(branches));
      own.removeAllListeners("change");
      const touch = await nextWaitAsync(TOUCH);
      const branchCookie = vi.mocked(writeFile).mock.calls.slice(writes).map(([file]) => String(file)).find(t => path.dirname(t) === branchesFolder());
      assert.ok(!Object.isUndefined(branchCookie));
      branches.emit("change", "rename", path.basename(branchCookie));
      return touch;
    };
    const failTouchAsync = async (touch: IHeldWait, error: Error): Promise<void> => {
      const { promise, resolve } = Promise.withResolvers<void>();
      vi.mocked(writeFile).mockImplementationOnce(async file => {
        touched.push(file);
        resolve();
        throw error;
      });
      touch.fire();
      await touchingAsync(promise);
    };
    await failTouchAsync(await watchUnheardAsync(), Object.assign(new Error("denied"), { code: "EACCES" }));
    await fireNextAsync(POLL);
    const denied = await startedAsync();
    const deniedLines = [...lines];
    const broken = Object.assign(new Error("broken"), { code: "EIO" });
    await failTouchAsync(await watchUnheardAsync(), broken);

    await assert.rejects(touchingAsync(monitor.startedAsync(KEY)), broken);
    assert.deepEqual(touched.map(t => path.dirname(String(t))), [repository.gitFolder, repository.gitFolder]);
    assert.deepEqual([denied, deniedLines, await cookiesAsync()],
      [WatchStart.Backstop, [`Didn't hear the watch of ${repository.gitFolder} start within a few seconds, so the module counts it as started and checks the worktree every few seconds while it is shown.`], [[], []]]);
  });

  test("counts a watch whose cookie it can't write as started at the poll's first tick and logs the folder, skips a folder it can't list, and fails on any other error", async () => {
    await FileEventsFixture.requireTimelyAsync(path.join(repository.root, "file-events"));
    const earlier = vi.mocked(watch).mock.results.length;
    vi.mocked(writeFile).mockRejectedValueOnce(Object.assign(new Error("denied"), { code: "EACCES" }));
    monitor.watch(KEY, repository.folder, folders());
    const [, branches] = watchersOf(earlier);
    assert.ok(!Object.isUndefined(branches));
    await touchingAsync(seenAsync(branches, isCookie));
    await fireNextAsync(POLL);
    const denied = await startedAsync();
    const left = await cookiesAsync();
    await writeFile(path.join(repository.gitFolder, "noldova-watch-x"), "");
    vi.mocked(readdir).mockRejectedValueOnce(Object.assign(new Error("gone"), { code: "ENOENT" }));
    monitor.watch(KEY, repository.folder, folders());
    const unlisted = await startedAsync();
    const unlistedLeft = await cookiesAsync();
    const broken = Object.assign(new Error("broken"), { code: "EIO" });
    vi.mocked(writeFile).mockRejectedValueOnce(broken);
    monitor.watch(KEY, repository.folder, folders());
    const unwritten = touchingAsync(monitor.startedAsync(KEY));
    await assert.rejects(unwritten, broken);
    vi.mocked(readdir).mockRejectedValueOnce(broken);
    monitor.watch(KEY, repository.folder, folders());

    await assert.rejects(touchingAsync(monitor.startedAsync(KEY)), broken);
    assert.deepEqual([denied, left, unlisted, unlistedLeft, await cookiesAsync()], [WatchStart.Backstop, [[], []], WatchStart.Seen, [["noldova-watch-x"], []], [[], []]]);
    assert.deepEqual(lines, [`Couldn't write the file that confirms the watch of ${repository.gitFolder} has started, so the module counts it as started within a few seconds: Error: denied`]);
  });

  test("removes only the cookies an earlier run left behind before it starts", async () => {
    await FileEventsFixture.requireTimelyAsync(path.join(repository.root, "file-events"));
    await writeFile(path.join(repository.gitFolder, "noldova-watch-x"), "");
    await writeFile(path.join(branchesFolder(), "noldova-watch-y.lock"), "");
    await writeFile(path.join(repository.gitFolder, "noldova-watch-q.lock"), "");
    await writeFile(path.join(repository.gitFolder, "noldova-watched"), "");
    await repository.runGitAsync(["branch", "noldova-watch-z"]);

    monitor.watch(KEY, repository.folder, folders());
    const start = await startedAsync();

    const named = async (folder: string): Promise<string[]> => (await readdir(folder)).filter(t => t.startsWith("noldova-watch")).sort();
    assert.deepEqual([start, await named(repository.gitFolder), await named(branchesFolder())], [WatchStart.Seen, ["noldova-watch-q.lock", "noldova-watched"], ["noldova-watch-z"]]);
  });

  test("counts a watch stopped before it starts as stopped, leaving no cookie, and knows no start for a worktree it doesn't watch", async () => {
    monitor.watch(KEY, repository.folder, folders());
    const start = monitor.startedAsync(KEY);

    monitor.unwatch(KEY);

    assert.deepEqual([await start, await monitor.startedAsync(KEY), lines, await cookiesAsync()], [WatchStart.Stopped, WatchStart.Stopped, [], [[], []]]);
  });

  describe("watching the worktree's files", () => {
    const QUIET = 300;
    const LONGEST = 2_000;
    interface ICheck { readonly names: readonly string[]; readonly isShown: boolean }
    interface IChecks { readonly untilAsync: (matches: (check: ICheck) => boolean) => Promise<ICheck> }

    const checksOf = (refusing: (names: readonly string[]) => boolean = () => false): IChecks => {
      const seen: ICheck[] = [];
      let listeners: (() => boolean)[] = [];
      const original = IgnoredPaths.prototype.hasShownAsync;
      vi.spyOn(IgnoredPaths.prototype, "hasShownAsync").mockImplementation(async function (this: IgnoredPaths, top: string, names: readonly string[], signal?: AbortSignal) {
        if (refusing(names))
          throw new Error("check refused");
        const isShown = await original.call(this, top, names, signal);
        seen.push({ names, isShown });
        listeners = listeners.filter(t => !t());
        return isShown;
      });
      return {
        untilAsync: matches => new Promise(resolve => {
          const look = (): boolean => {
            const found = seen.find(matches);
            if (!Object.isUndefined(found))
              resolve(found);
            return !Object.isUndefined(found);
          };
          if (!look())
            listeners.push(look);
        })
      };
    };
    const names = (check: ICheck, file: string): boolean => check.names.some(t => t.replaceAll("\\", "/") === file);
    const quietWaits = (): number => vi.mocked(timers.setTimeout).mock.calls.filter(t => t[1] === QUIET).length;
    const treeOf = (folder: string): FSWatcher | undefined => {
      const index = vi.mocked(watch).mock.calls.findLastIndex(t => {
        const options: unknown = t[1];
        return t[0] === folder && Object.isObject(options) && "recursive" in options && options.recursive === true;
      });
      const result = vi.mocked(watch).mock.results[index];
      return result?.type === "return" ? result.value : undefined;
    };

    beforeEach(async () => {
      await monitor.disposeAsync();
      monitor = monitorOf(TreeWatch.Whole);
      await repository.writeAsync(".gitignore", "bin/\n");
      await mkdir(path.join(repository.folder, "bin"));
    });

    test("refreshes a shown worktree for a file git shows but not one it ignores, and checks it anyway only every minute rather than every few seconds", async () => {
      const checks = checksOf();
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      const started = waits.length;
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(1);

      await repository.writeAsync("bin/out.dll", "built\n");
      const built = await checks.untilAsync(t => names(t, "bin/out.dll"));
      const debounces = waits.filter(t => t.milliseconds === DEBOUNCE).length;
      await repository.writeAsync("a.txt", "changed\n");
      const edited = await checks.untilAsync(t => names(t, "a.txt"));
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(2);

      assert.deepEqual([built.isShown, debounces, edited.isShown, changes], [false, 1, true, [{ key: KEY, sequence: 1 }, { key: KEY, sequence: 2 }]]);
      assert.deepEqual([waits.slice(started).filter(t => t.milliseconds === POLL).length, vi.mocked(timers.setTimeout).mock.calls.some(t => t[1] === 60_000), lines], [0, true, []]);
    });

    test("refreshes a shown worktree when it can't tell what git ignores, logging the folder", async () => {
      checksOf(t => t.some(u => u.endsWith("a.txt")));
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(1);

      await repository.writeAsync("a.txt", "changed\n");
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(2);

      assert.ok(lines.includes(`Couldn't tell which changed files git ignores in ${repository.folder}, so the module reads its status anyway: Error: check refused`));
      assert.equal(lines.some(t => t.includes("QA-KEY")), false);
    });

    test("logs nothing for a check that fails once its worktree is unwatched", async () => {
      const { promise: refused, resolve } = Promise.withResolvers<void>();
      checksOf(names => {
        if (!names.some(t => t.endsWith("a.txt")))
          return false;
        monitor.unwatch(KEY);
        resolve();
        return true;
      });
      const asked = vi.mocked(IgnoredPaths.prototype.hasShownAsync);
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(1);

      await repository.writeAsync("a.txt", "changed\n");
      await refused;
      await Promise.allSettled(asked.mock.results.map(t => t.value));
      await monitor.disposeAsync();

      assert.deepEqual([lines, changes.length], [[], 1]);
    });

    test("leaves a hidden worktree's file changes to the read that showing it starts, and drops waiting changes when it is unwatched", async () => {
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      const tree = treeOf(repository.folder);
      assert.ok(!Object.isUndefined(tree));
      const quiet = quietWaits();

      const seen = seenAsync(tree, t => t.endsWith("a.txt"));
      await repository.writeAsync("a.txt", "changed while hidden\n");
      await seen;
      const hidden = quietWaits() - quiet;
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(1);
      const shown = seenAsync(tree, t => t.endsWith("a.txt"));
      await repository.writeAsync("a.txt", "changed while shown\n");
      await shown;
      const waiting = quietWaits() - quiet;
      const longest = vi.mocked(timers.setTimeout).mock.results.filter((_, i) => vi.mocked(timers.setTimeout).mock.calls[i]?.[1] === LONGEST).at(-1)?.value;
      monitor.unwatch(KEY);

      assert.deepEqual([hidden, waiting > 0, !Object.isUndefined(longest) && vi.mocked(timers.clearTimeout).mock.calls.some(t => t[0] === longest), changes],
        [0, true, true, [{ key: KEY, sequence: 1 }]]);
    });

    test("doesn't watch the files of the home folder or a folder holding it, logging it, and checks it every few seconds while it shows", async () => {
      await monitor.disposeAsync();
      home = new HomeFolder(path.join(repository.folder, "me"), new Set());
      monitor = monitorOf(TreeWatch.Whole);
      const plain = monitorOf(TreeWatch.None);
      plain.watch(OTHER, repository.folder, folders());
      await plain.disposeAsync();
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      const poll = await nextWaitAsync(POLL);

      assert.deepEqual([treeOf(repository.folder), poll.milliseconds, lines], [undefined, POLL, [
        `${repository.folder} is the home folder or holds it, so the module doesn't watch its files and checks the worktree for changes every few seconds instead.`
      ]]);
    });

    test("neither watches nor polls a home worktree whose system guards the home's folders, reading it only when the person acts", async () => {
      await monitor.disposeAsync();
      home = new HomeFolder(repository.folder, new Set(["Desktop"]));
      monitor = monitorOf(TreeWatch.Whole);
      const { watch: realWatch } = await vi.importActual<typeof import("node:fs")>("node:fs");
      vi.mocked(watch).mockImplementation((folder: PathLike, _options: unknown, listener?: WatchListener<string>) => {
        if (folder === repository.gitFolder)
          throw new Error("No watch of the git folder.");
        return realWatch(folder, { persistent: false }, listener);
      });
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      monitor.setVisible(KEY, true);
      await new Promise(resolve => setImmediate(resolve));
      await writeFile(path.join(repository.gitFolder, "refs", "heads", "other"), `${"0".repeat(40)}\n`);
      await new Promise(resolve => setTimeout(resolve, 500));
      const background = waits.filter(t => (t.milliseconds === POLL || t.milliseconds === DEBOUNCE) && !t.isCleared).length;
      monitor.notifyWriting(KEY);
      monitor.notifyWritten(KEY);

      assert.deepEqual([treeOf(repository.folder), background, changes, lines], [undefined, 0, [{ key: KEY, sequence: 1 }], [
        Resources.formatWatchFailed(repository.gitFolder, String(new Error("No watch of the git folder."))),
        Resources.formatWatchFailed(repository.gitFolder, String(new Error("No watch of the git folder."))),
        `${repository.folder} is the home folder or holds it, and git would read its protected folders, so the module neither watches its files ` +
          "nor checks them in the background; it reads the worktree again when you act in it."
      ]]);
    });

    test("checks a shown worktree every few seconds when its files can't be watched, or once their watch fails, logging the folder", async () => {
      const { watch: realWatch } = await vi.importActual<typeof import("node:fs")>("node:fs");
      vi.mocked(watch).mockImplementation((folder: PathLike, options: unknown, listener?: WatchListener<string>) => {
        const recursive = Object.isObject(options) && "recursive" in options && options.recursive === true;
        if (recursive && folder === path.join(repository.root, "unwatchable"))
          throw new Error("No watch of the whole tree.");
        return realWatch(folder, { persistent: false, recursive }, listener);
      });
      const unwatchable = path.join(repository.root, "unwatchable");
      await repository.runGitAsync(["init", "--quiet", unwatchable]);
      monitor.watch(OTHER, unwatchable, new RepositoryFolders(unwatchable, path.join(unwatchable, ".git"), path.join(unwatchable, ".git")));
      await startedAsync(OTHER);
      monitor.setVisible(OTHER, true);
      await fireNextAsync(DEBOUNCE);
      const unwatched = await nextWaitAsync(POLL);
      monitor.setVisible(OTHER, false);

      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      const tree = treeOf(repository.folder);
      assert.ok(!Object.isUndefined(tree));
      tree.emit("error", new Error("The tree went away."));
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      const failed = await nextWaitAsync(POLL);

      assert.deepEqual([unwatched.milliseconds, failed.milliseconds], [POLL, POLL]);
      assert.deepEqual(lines, [
        `Couldn't watch ${unwatchable}, so the module checks the worktree for changes every few seconds instead: Error: No watch of the whole tree.`,
        `Couldn't watch ${repository.folder}, so the module checks the worktree for changes every few seconds instead: Error: The tree went away.`
      ]);
    });
  });

  describe("watching each folder of the worktree", () => {
    const watcherOf = (folder: string): FSWatcher => {
      const index = vi.mocked(watch).mock.calls.findLastIndex(t => t[0] === folder);
      const result = vi.mocked(watch).mock.results[index];
      assert.ok(result?.type === "return");
      return result.value;
    };

    beforeEach(async () => {
      await monitor.disposeAsync();
      monitor = monitorOf(TreeWatch.Folders);
      await mkdir(path.join(repository.folder, "src"));
    });

    test("watches each folder of a worktree only while it shows, refreshing for a file in one", async () => {
      const starts = vi.spyOn(FolderTreeWatch.prototype, "startAsync");
      const closes = vi.spyOn(FolderTreeWatch.prototype, "close");
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      const whileHidden = starts.mock.calls.length;
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(1);
      await starts.mock.results[0]?.value;

      await repository.writeAsync("src/a.txt", "changed\n");
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(2);
      watcherOf(path.join(repository.folder, "src")).emit("change", "change", null);
      const unnamed = await nextWaitAsync(DEBOUNCE);
      monitor.setVisible(KEY, false);
      const closedOnHide = closes.mock.calls.length;
      monitor.setVisible(KEY, true);
      monitor.unwatch(KEY);

      assert.deepEqual([whileHidden, starts.mock.calls.length, closedOnHide, closes.mock.calls.length, changes.length, unnamed.milliseconds], [0, 2, 1, 2, 2, DEBOUNCE]);
    });

    test("watches a folder git ignored once a file added there changes the index, so an edit of that file refreshes the worktree at once", async () => {
      await repository.writeAsync(".gitignore", "bin/\n");
      await mkdir(path.join(repository.folder, "bin"));
      await repository.writeAsync("bin/keep.dll", "kept\n");
      const starts = vi.spyOn(FolderTreeWatch.prototype, "startAsync");
      const bin = path.join(repository.folder, "bin");
      const isBinWatched = (): boolean => vi.mocked(watch).mock.calls.some(t => t[0] === bin);
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(1);
      await starts.mock.results[0]?.value;
      const before = isBinWatched();

      await repository.runGitAsync(["add", "--force", "bin/keep.dll"]);
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(2);
      while (!isBinWatched())
        await new Promise<void>(resolve => setImmediate(resolve));
      await repository.writeAsync("bin/keep.dll", "edited\n");
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(3);

      assert.deepEqual([before, changes.length, lines], [false, 3, []]);
    });

    test("logs a folder whose watch is refused with EPERM, as while it is being removed, and keeps watching the rest of the worktree", async () => {
      const { watch: realWatch } = await vi.importActual<typeof import("node:fs")>("node:fs");
      const src = path.join(repository.folder, "src");
      vi.mocked(watch).mockImplementation((folder: PathLike, _options: unknown, listener?: WatchListener<string>) => {
        if (folder === src)
          throw Object.assign(new Error("EPERM"), { code: "EPERM" });
        return realWatch(folder, { persistent: false }, listener);
      });
      const starts = vi.spyOn(FolderTreeWatch.prototype, "startAsync");
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(1);
      await starts.mock.results[0]?.value;
      await repository.writeAsync("a.txt", "changed\n");
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(2);

      assert.deepEqual(lines, [`Couldn't watch ${src}; it may be being removed or not readable, so its changes are picked up by the slower check until it can be watched.`]);
    });

    test("doesn't watch the folders of the home folder or a folder holding it, logging it, and checks it every few seconds while it shows", async () => {
      await monitor.disposeAsync();
      home = new HomeFolder(repository.folder, new Set());
      monitor = monitorOf(TreeWatch.Folders);
      const starts = vi.spyOn(FolderTreeWatch.prototype, "startAsync");
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      const poll = await nextWaitAsync(POLL);

      assert.deepEqual([starts.mock.calls.length, poll.milliseconds, lines], [0, POLL, [
        `${repository.folder} is the home folder or holds it, so the module doesn't watch its files and checks the worktree for changes every few seconds instead.`
      ]]);
    });

    test("checks a shown worktree every few seconds when it has more folders than the module watches or a folder's watch fails, logging why", async () => {
      const starts = vi.spyOn(FolderTreeWatch.prototype, "startAsync");
      const limit = Resources.treeFoldersLimit;
      Object.defineProperty(Resources, "treeFoldersLimit", { value: 1, configurable: true, writable: true });
      cleanUps.add(() => {
        Object.defineProperty(Resources, "treeFoldersLimit", { value: limit, configurable: true, writable: true });
      });
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      monitor.setVisible(KEY, true);
      await untilLinesAsync(1);
      Object.defineProperty(Resources, "treeFoldersLimit", { value: limit, configurable: true, writable: true });
      monitor.setVisible(KEY, false);
      monitor.setVisible(KEY, true);
      await starts.mock.results[1]?.value;
      watcherOf(path.join(repository.folder, "src")).emit("error", new Error("The folder failed."));
      await untilLinesAsync(2);
      monitor.setVisible(KEY, false);
      monitor.setVisible(KEY, true);
      monitor.setVisible(KEY, false);
      await starts.mock.results[2]?.value.catch(() => undefined);

      assert.deepEqual(lines, [
        `Couldn't watch ${repository.folder}, so the module checks the worktree for changes every few seconds instead: RangeError: ${repository.folder} has more than 1 folders git doesn't ignore, more than the module watches one at a time`,
        `Couldn't watch ${repository.folder}, so the module checks the worktree for changes every few seconds instead: Error: The folder failed.`
      ]);
    });
  });

  describe("vouching for a status", () => {
    const sleepAsync = (milliseconds: number): Promise<void> => new Promise(resolve => {
      timers.setTimeout(resolve, milliseconds);
    });
    const boundedAsync = async (isDone: () => boolean, missing: string): Promise<void> => {
      for (let tries = 0; !isDone(); tries++) {
        assert.ok(tries < 250, missing);
        await sleepAsync(20);
      }
    };
    const quietAsync = async (): Promise<void> => {
      for (let noticed = -1, rounds = 0; noticed !== monitor.markOf(KEY).noticed; rounds++) {
        assert.ok(rounds < 10, "The watch kept noticing changes for 10 s.");
        noticed = monitor.markOf(KEY).noticed;
        await sleepAsync(1_000);
      }
    };
    const shownAsync = async (treeWatch: TreeWatch = TreeWatch.Whole, worktree: string = repository.folder,
      at: RepositoryFolders = folders()): Promise<FSWatcher> => {
      monitor = monitorOf(treeWatch);
      cleanUps.add(() => monitor.disposeAsync());
      const from = vi.mocked(watch).mock.results.length;
      monitor.watch(KEY, worktree, at);
      await startedAsync();
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(1);
      await quietAsync();
      // Linux's recursive watch watches each folder through the same function, so the tree's watcher is the one asked to recurse.
      const watchers = watchersOf(from);
      const recursive = vi.mocked(watch).mock.calls.slice(from)
        .findIndex(([, options]) => Object.isObject(options) && "recursive" in options && options.recursive === true);
      const tree = recursive >= 0 ? watchers[recursive] : watchers.at(-1);
      assert.ok(!Object.isUndefined(tree));
      return tree;
    };
    const readAsync = (): Promise<GitStatus> => new StatusReader(new ProgramRunner(supervisor.context), AppDatabases.none).readUncountedAsync(folders());
    // Keeps a read that took longer than the event delivery wait, as a large repository's does, unless one is given that began at another mark.
    const rememberAsync = async (status?: GitStatus, took: number = Resources.eventDeliveryMilliseconds + 1): Promise<GitStatus> => {
      const mark = monitor.markOf(KEY);
      const read = status ?? await readAsync();
      now += took;
      monitor.remember(KEY, mark, read);
      return read;
    };
    // The pause the monitor makes after such a read.
    const READ_PAUSE = (Resources.eventDeliveryMilliseconds + 1) * Resources.changePauseFactor;
    const noticedAsync = (from: number): Promise<void> => boundedAsync(() => monitor.markOf(KEY).noticed !== from, "The watch noticed no change.");
    // Keeps the file each vouch writes at the click from the disk, so its event never comes unless a test sends it, and holds the wait for
    // it; answers their names.
    const withheldCookies = async (): Promise<string[]> => {
      const { writeFile: write } = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
      const names: string[] = [];
      holdsDelivery = true;
      vi.mocked(writeFile).mockImplementation(async (file, ...rest) => {
        if (Object.isString(file) && path.dirname(file) === repository.gitFolder && path.basename(file).startsWith(Resources.watchCookiePrefix)) {
          names.push(path.basename(file));
          return;
        }
        await write(file, ...rest);
      });
      return names;
    };

    test("vouches for a slow read while nothing moved until it is 5 s old, only for its own fingerprint, never for a quick read", async () => {
      await shownAsync();
      const status = await rememberAsync();
      const answers: (GitStatus | null)[] = [await monitor.vouchAsync(KEY, status.fingerprint), await monitor.vouchAsync(KEY, "another"),
        await monitor.vouchAsync(OTHER, status.fingerprint)];
      now += Resources.vouchAgeMilliseconds;
      answers.push(await monitor.vouchAsync(KEY, status.fingerprint));
      now += 1;
      answers.push(await monitor.vouchAsync(KEY, status.fingerprint));
      const quick = await rememberAsync(undefined, Resources.eventDeliveryMilliseconds);
      answers.push(await monitor.vouchAsync(KEY, quick.fingerprint));

      assert.deepEqual(answers.map(t => t === status || t === quick), [true, false, false, true, false, false]);
    });

    test("waits ten times as long as the last check took between the checks of a watched worktree nothing changes in, a minute at least", async () => {
      pauses = new Set([60_000, 75_000, 250_000]);
      const original = StatusReader.prototype.checkAsync;
      vi.spyOn(StatusReader.prototype, "checkAsync").mockImplementation(async function (this: StatusReader, ...values: Parameters<StatusReader["checkAsync"]>) {
        const status = await original.apply(this, values);
        now += 25_000;
        return status;
      });
      await shownAsync();

      (await nextWaitAsync(60_000)).fire();
      const next = await nextWaitAsync(250_000);

      assert.equal(next.isCleared, false);
    });

    test("answers a read with one that took long for as long as it took, until the watch notices a change", async () => {
      await shownAsync();
      now += 60_000;
      const status = await rememberAsync(undefined, 20_000);
      now += 20_000;
      const kept = monitor.recentOf(KEY);
      now += 1;
      const old = monitor.recentOf(KEY);
      now -= 1;
      const { noticed } = monitor.markOf(KEY);
      await repository.writeAsync("a.txt", "changed\n");
      await noticedAsync(noticed);

      assert.deepEqual([kept === status, old, monitor.recentOf(KEY)], [true, null, null]);
    });

    test("answers a read with the status a slow check told for a second only, once the watch noticed a change since", async () => {
      const original = StatusReader.prototype.checkAsync;
      vi.spyOn(StatusReader.prototype, "checkAsync").mockImplementation(async function (this: StatusReader, ...values: Parameters<StatusReader["checkAsync"]>) {
        const status = await original.apply(this, values);
        now += 20_000;
        return status;
      });
      await shownAsync();
      now += 1_000;
      const { noticed } = monitor.markOf(KEY);
      await repository.writeAsync("a.txt", "changed\n");
      await noticedAsync(noticed);
      const lasting = monitor.recentOf(KEY);
      now += 1;

      assert.deepEqual([lasting instanceof GitStatus, monitor.recentOf(KEY)], [true, null]);
    });

    test("checks a worktree whose whole tree is still watched each minute after it was hidden, and one whose watch failed every few seconds", async () => {
      pauses = new Set([60_000]);
      const tree = await shownAsync();
      const showAgain = (): number[] => {
        const from = waits.length;
        monitor.setVisible(KEY, false);
        monitor.setVisible(KEY, true);
        return waits.slice(from).map(t => t.milliseconds).filter(t => t !== DEBOUNCE);
      };
      const watched = showAgain();
      tree.emit("error", new Error("The watch failed."));

      assert.deepEqual([watched, showAgain()], [[60_000], [POLL]]);
    });

    test("hears a commit, vouches for a status and stops at a change on macOS without one of Node's watches", async context => {
      context.skip(process.platform !== "darwin", "Noldova Desktop's own folder watch is for macOS.");
      // Reads what is still to be read, such as after a watch that started late, so what comes next is heard and not found.
      const settledAsync = async (): Promise<void> => {
        await quietAsync();
        for (const waiting of waits.filter(t => t.milliseconds === DEBOUNCE && !t.isTaken && !t.isCleared)) {
          waiting.isTaken = true;
          waiting.fire();
        }
        await quietAsync();
      };
      const earlier = vi.mocked(watch).mock.calls.length;
      watches = new MacFolderWatches();
      monitor = monitorOf(TreeWatch.Whole);
      cleanUps.add(() => monitor.disposeAsync());
      monitor.watch(KEY, repository.folder, folders());
      const start = await startedAsync();
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(1);
      await settledAsync();
      const before = [changes.length, waits.filter(t => t.milliseconds === DEBOUNCE && !t.isTaken && !t.isCleared).length];

      await repository.writeAsync("a.txt", "changed\n");
      await repository.runGitAsync(["commit", "--quiet", "-am", "Changed"]);
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(2);
      await settledAsync();
      const status = await rememberAsync();
      const vouched = await monitor.vouchAsync(KEY, status.fingerprint);
      const noticed = monitor.markOf(KEY).noticed;
      await repository.writeAsync("a.txt", "changed again\n");
      await noticedAsync(noticed);

      assert.deepEqual([start, before, vouched === status, await monitor.vouchAsync(KEY, status.fingerprint)], [WatchStart.Seen, [1, 0], true, null]);
      assert.deepEqual([vi.mocked(watch).mock.calls.length - earlier, lines], [0, []]);
    });

    test("vouches for nothing when the write is cancelled while it waits at the click, and for the status while its signal stays unaborted", async () => {
      await shownAsync();
      const status = await rememberAsync();
      const kept = new AbortController();
      const vouched = await monitor.vouchAsync(KEY, status.fingerprint, kept.signal);
      await withheldCookies();
      const cancelled = new AbortController();
      const vouching = monitor.vouchAsync(KEY, status.fingerprint, cancelled.signal);
      await nextWaitAsync(DELIVERY);
      cancelled.abort();

      assert.deepEqual([vouched === status, await vouching], [true, null]);
    });

    test("vouches for nothing when a change's event comes before that of the file it writes at the click, though the read had long settled", async () => {
      const tree = await shownAsync();
      const status = await rememberAsync();
      now += 2_000;
      const names = await withheldCookies();

      const vouching = monitor.vouchAsync(KEY, status.fingerprint);
      await nextWaitAsync(DELIVERY);
      tree.emit("change", "change", "a.txt");
      tree.emit("change", "rename", path.join(".git", names[0] ?? ""));

      assert.deepEqual([names.length, await vouching], [1, null]);
    });

    test("vouches only once the event of the file it writes at the click comes back, and for nothing when it doesn't come in time", async () => {
      const tree = await shownAsync();
      const status = await rememberAsync();
      const names = await withheldCookies();

      const confirmed = monitor.vouchAsync(KEY, status.fingerprint);
      await nextWaitAsync(DELIVERY);
      tree.emit("change", "rename", path.join(".git", names[0] ?? ""));
      const vouched = await confirmed;
      const unconfirmed = monitor.vouchAsync(KEY, status.fingerprint);
      (await nextWaitAsync(DELIVERY)).fire();

      assert.deepEqual([names.length, vouched === status, await unconfirmed], [2, true, null]);
    });

    test("vouches past an event of the git folder's own entry, as Windows gives for a file written in it, but not past a file's in it", async () => {
      const tree = await shownAsync();
      const status = await rememberAsync();
      tree.emit("change", "change", ".git");
      const vouched = await monitor.vouchAsync(KEY, status.fingerprint);
      tree.emit("change", "change", path.join(".git", "config"));

      assert.deepEqual([vouched === status, await monitor.vouchAsync(KEY, status.fingerprint)], [true, null]);
    });

    test("vouches for nothing after a change to a worktree file named as the module's own files in the git folder are", async () => {
      const tree = await shownAsync();
      const status = await rememberAsync();
      const before = monitor.markOf(KEY).noticed;
      tree.emit("change", "change", path.join("src", `${Resources.watchCookiePrefix}notes.txt`));

      assert.deepEqual([monitor.markOf(KEY).noticed - before, await monitor.vouchAsync(KEY, status.fingerprint)], [1, null]);
    });

    test("vouches for nothing in a linked worktree, whose git folder lies outside the watched tree", async () => {
      const linked = path.join(repository.root, "linked");
      await repository.runGitAsync(["worktree", "add", "-q", linked]);
      await shownAsync(TreeWatch.Whole, linked, new RepositoryFolders(linked, path.join(repository.gitFolder, "worktrees", "linked"), repository.gitFolder));
      const status = await rememberAsync();

      assert.equal(await monitor.vouchAsync(KEY, status.fingerprint), null);
    });

    test("vouches for nothing when it can't write its file in the git folder at the click, and fails on any other error writing it", async () => {
      await shownAsync();
      const status = await rememberAsync();
      vi.mocked(writeFile).mockRejectedValueOnce(Object.assign(new Error("denied"), { code: "EACCES" }));
      const denied = await monitor.vouchAsync(KEY, status.fingerprint);
      const broken = new Error("The disk broke.");
      vi.mocked(writeFile).mockRejectedValueOnce(broken);

      await assert.rejects(monitor.vouchAsync(KEY, status.fingerprint), (error: unknown) => error === broken);
      assert.equal(denied, null);
    });

    test("vouches for nothing once the watch notices a change in the worktree, though a refresh is yet to read it", async () => {
      await shownAsync();
      const status = await rememberAsync();
      const vouched = await monitor.vouchAsync(KEY, status.fingerprint);
      const noticed = monitor.markOf(KEY).noticed;

      await repository.writeAsync("a.txt", "changed after the read\n");
      await noticedAsync(noticed);

      assert.deepEqual([vouched === status, await monitor.vouchAsync(KEY, status.fingerprint)], [true, null]);
    });

    test("keeps no status a read took while the watch noticed a change, nor one taken while a write ran", async () => {
      await shownAsync();
      const mark = monitor.markOf(KEY);
      await repository.writeAsync("a.txt", "changed during the read\n");
      await noticedAsync(mark.noticed);
      await quietAsync();
      const during = await readAsync();
      now += Resources.eventDeliveryMilliseconds + 1;
      monitor.remember(KEY, mark, during);
      monitor.notifyWriting(KEY);
      const writing = await rememberAsync(during);
      monitor.notifyWritten(KEY);

      assert.deepEqual([await monitor.vouchAsync(KEY, during.fingerprint), await monitor.vouchAsync(KEY, writing.fingerprint)], [null, null]);
    });

    test("keeps no status a read began before its folder's watch was replaced", async () => {
      await shownAsync();
      const mark = monitor.markOf(KEY);
      const before = await readAsync();
      monitor.unwatch(KEY);
      monitor.watch(KEY, repository.folder, folders());
      await startedAsync();
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      await quietAsync();
      now += Resources.eventDeliveryMilliseconds + 1;

      monitor.remember(KEY, mark, before);

      assert.notEqual(await monitor.vouchAsync(KEY, before.fingerprint), before);
    });

    test("vouches for nothing after a write, after a change event without a file name, or while the folder is hidden", async () => {
      pauses = new Set([READ_PAUSE]);
      const tree = await shownAsync();
      const status = await rememberAsync();
      const answers: (GitStatus | null)[] = [await monitor.vouchAsync(KEY, status.fingerprint)];
      monitor.notifyWriting(KEY);
      monitor.notifyWritten(KEY);
      answers.push(await monitor.vouchAsync(KEY, status.fingerprint));
      await rememberAsync(status);
      answers.push(await monitor.vouchAsync(KEY, status.fingerprint));
      tree.emit("change", "rename", null);
      answers.push(await monitor.vouchAsync(KEY, status.fingerprint));
      await fireNextAsync(READ_PAUSE);
      await quietAsync();
      await rememberAsync(status);
      answers.push(await monitor.vouchAsync(KEY, status.fingerprint));
      monitor.setVisible(KEY, false);
      answers.push(await monitor.vouchAsync(KEY, status.fingerprint));

      assert.deepEqual(answers.map(t => t === status), [true, false, true, false, true, false]);
    });

    test("vouches for nothing while an ignore check or a refresh it started is still running", async () => {
      pauses = new Set([READ_PAUSE]);
      const tree = await shownAsync();
      const checks = Promise.withResolvers<boolean>();
      cleanUps.add(() => checks.resolve(false));
      const checking = vi.spyOn(IgnoredPaths.prototype, "hasShownAsync").mockReturnValueOnce(checks.promise);
      tree.emit("change", "change", "a.txt");
      await boundedAsync(() => checking.mock.calls.length > 0, "The watch started no ignore check.");
      const status = await rememberAsync();
      const whileChecking = await monitor.vouchAsync(KEY, status.fingerprint);
      checks.resolve(false);
      await sleepAsync(0);
      const checked = await monitor.vouchAsync(KEY, status.fingerprint);
      const refreshes = Promise.withResolvers<void>();
      cleanUps.add(() => refreshes.resolve());
      const original = StatusReader.prototype.checkAsync;
      const reading = vi.spyOn(StatusReader.prototype, "checkAsync").mockImplementationOnce(async function (this: StatusReader, ...values) {
        await refreshes.promise;
        return await original.apply(this, values);
      });
      tree.emit("change", "rename", null);
      await fireNextAsync(READ_PAUSE);
      await boundedAsync(() => reading.mock.calls.length > 0, "The refresh read no status.");
      const again = await rememberAsync();
      const whileRefreshing = await monitor.vouchAsync(KEY, again.fingerprint);
      refreshes.resolve();

      assert.deepEqual([whileChecking, checked === status, whileRefreshing], [null, true, null]);
    });

    test("vouches for nothing in a repository with submodules, even clean ones the status doesn't list", async () => {
      await writeFile(path.join(repository.folder, ".gitmodules"), "[submodule \"lib\"]\n\tpath = lib\n\turl = ../lib\n");
      await shownAsync();
      const status = await rememberAsync();

      assert.equal(await monitor.vouchAsync(KEY, status.fingerprint), null);
    });

    test("vouches for nothing when a status entry is a submodule, though the repository has no .gitmodules", async () => {
      await shownAsync();
      const read = await readAsync();
      const library = new StatusEntry("library", undefined, null, undefined, FileState.Unmodified, FileState.Modified, null,
        new SubmoduleStatus(true, false, false), null, null);
      const withSubmodule = new GitStatus(read.branch, read.head, read.upstream, [...read.entries, library], false, read.fingerprint, null, read.remote,
        read.uncheckedLfsFiles, read.fetchedAt, read.more);
      await rememberAsync(read);
      const without = await monitor.vouchAsync(KEY, read.fingerprint);
      await rememberAsync(withSubmodule);

      assert.deepEqual([without === read, await monitor.vouchAsync(KEY, read.fingerprint)], [true, null]);
    });

    test("vouches for nothing with a clean gitlink in the index, an embedded repository though the repository has no .gitmodules", async () => {
      const head = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();
      await repository.runGitAsync(["update-index", "--add", "--cacheinfo", `160000,${head},vendor`]);
      await repository.runGitAsync(["commit", "-q", "-m", "Record an embedded repository"]);
      await mkdir(path.join(repository.folder, "vendor"));
      await shownAsync();
      const status = await rememberAsync();

      assert.deepEqual([status.entries.some(t => t.path === "vendor"), await monitor.vouchAsync(KEY, status.fingerprint)], [false, null]);
    });

    test("vouches for nothing when it can't tell whether .gitmodules is there, nor when it can't list the index", async () => {
      await shownAsync();
      const status = await rememberAsync();
      const exists = FilePresence.existsAsync.bind(FilePresence);
      const checking = vi.spyOn(FilePresence, "existsAsync").mockImplementation(async (file, mode) => path.basename(file) === Resources.submodulesFile
        ? await Promise.reject(Object.assign(new Error("Access is denied."), { code: "EACCES" }))
        : await exists(file, mode));
      const denied = await monitor.vouchAsync(KEY, status.fingerprint);
      checking.mockRestore();
      vi.spyOn(IndexGitlinks.prototype, "hasAsync").mockRejectedValueOnce(new Error("The index couldn't be listed."));
      const unlisted = await monitor.vouchAsync(KEY, status.fingerprint);

      assert.deepEqual([denied, unlisted, await monitor.vouchAsync(KEY, status.fingerprint) === status], [null, null, true]);
    });

    test("vouches for nothing once a watcher fails, nor where the tree isn't watched whole", async () => {
      const tree = await shownAsync();
      const status = await rememberAsync();
      const before = await monitor.vouchAsync(KEY, status.fingerprint);
      tree.emit("error", new Error("The watch was lost."));
      const lost = await monitor.vouchAsync(KEY, status.fingerprint);
      await monitor.disposeAsync();
      await shownAsync(TreeWatch.Folders);
      const folderWise = await rememberAsync();

      assert.deepEqual([before === status, lost, await monitor.vouchAsync(KEY, folderWise.fingerprint)], [true, null, null]);
    });

    test("vouches for no status with an operation in progress or cut short", async () => {
      await shownAsync();
      const read = await readAsync();
      const merge = new GitOperation(OperationKind.Merge, null, null);
      const merging = new GitStatus(read.branch, read.head, read.upstream, read.entries, false, read.fingerprint, merge, read.remote, read.uncheckedLfsFiles,
        read.fetchedAt, read.more);
      const cut = new GitStatus(read.branch, read.head, read.upstream, read.entries, true, read.fingerprint, null, read.remote, read.uncheckedLfsFiles,
        read.fetchedAt, read.more);
      await rememberAsync(merging);
      const whileMerging = await monitor.vouchAsync(KEY, read.fingerprint);
      await rememberAsync(cut);

      assert.deepEqual([whileMerging, await monitor.vouchAsync(KEY, read.fingerprint)], [null, null]);
    });
  });

  describe("watches that the system starts on its own time", () => {
    test("counts the tree as watched only once its watch runs, and reads once then for what changed before it ran", async () => {
      const late = new LateFolderWatches();
      watches = late;
      monitor = monitorOf(TreeWatch.Whole);
      cleanUps.add(() => monitor.disposeAsync());
      monitor.watch(KEY, repository.folder, folders());
      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(1);
      const polls = (): number => waits.filter(t => t.milliseconds === POLL && !t.isCleared).length;
      const before = [polls(), monitor.markOf(KEY).noticed];
      await repository.writeAsync("a.txt", "changed before the watch ran\n");

      late.last(repository.folder).onStarted();
      const noticed = monitor.markOf(KEY).noticed;
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(2);

      assert.deepEqual([before, noticed, changes.length], [[2, 0], 1, 2]);
    });

    test("reads once for the watches of the git folder that start late together, and again for one that starts after that read", async () => {
      const late = new LateFolderWatches();
      watches = late;
      monitor = monitorOf(TreeWatch.None);
      cleanUps.add(() => monitor.disposeAsync());
      monitor.watch(KEY, repository.folder, folders());
      const [own, branches, packed] = late.listeners;
      assert.ok(!Object.isUndefined(own) && !Object.isUndefined(branches) && !Object.isUndefined(packed));
      const debounces = (): number => waits.filter(t => t.milliseconds === DEBOUNCE).length;

      monitor.setVisible(KEY, true);
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(1);
      await repository.writeAsync("a.txt", "changed\n");
      branches.onStarted();
      packed.onStarted();
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(2);
      const together = debounces();
      await repository.runGitAsync(["commit", "--quiet", "--allow-empty", "-m", "Before the watch ran"]);
      own.onStarted();
      await fireNextAsync(DEBOUNCE);
      await untilChangesAsync(3);

      assert.deepEqual([together, debounces(), monitor.markOf(KEY).noticed, changes.length], [2, 3, 3, 3]);
    });

    test("asks git again what it ignores after an event without a name, in the git folder and in the tree", async () => {
      const late = new LateFolderWatches();
      watches = late;
      monitor = monitorOf(TreeWatch.Whole);
      cleanUps.add(() => monitor.disposeAsync());
      await repository.writeAsync(".gitignore", "bin/\n");
      await mkdir(path.join(repository.folder, "bin"));
      await repository.writeAsync("bin/x.js", "x\n");
      monitor.watch(KEY, repository.folder, folders());
      monitor.setVisible(KEY, true);
      const checking = vi.spyOn(IgnoredPaths.prototype, "hasShownAsync");
      const isShownAsync = async (): Promise<unknown> => {
        const checks = checking.mock.results.length;
        late.last(repository.folder).onChanged(path.join("bin", "x.js"));
        await vi.waitUntil(() => checking.mock.results.length > checks, { timeout: DELIVERY_MARGIN });
        return await checking.mock.results[checks]?.value;
      };

      const shown = [await isShownAsync()];
      for (const folder of [repository.folder, repository.gitFolder]) {
        await repository.writeAsync(".gitignore", "");
        shown.push(await isShownAsync());
        late.last(folder).onChanged(null);
        shown.push(await isShownAsync());
        await repository.writeAsync(".gitignore", "bin/\n");
        late.last(folder).onChanged(null);
        shown.push(await isShownAsync());
      }

      assert.deepEqual(shown, [false, false, true, false, false, true, false]);
    });

    test("says that a watch never started, closes it and checks the worktree every few seconds instead", async () => {
      const late = new LateFolderWatches();
      watches = late;
      monitor = monitorOf(TreeWatch.Whole);
      cleanUps.add(() => monitor.disposeAsync());
      monitor.watch(KEY, repository.folder, folders());

      late.last(repository.folder).onFailed("refused");
      late.last(repository.gitFolder).onFailed("refused");

      assert.deepEqual([lines, late.closed], [[
        `Couldn't watch ${repository.folder}, so the module checks the worktree for changes every few seconds instead: refused`,
        `Couldn't watch ${repository.gitFolder}, so the module checks the worktree for changes every few seconds instead: refused`
      ], [repository.folder, repository.gitFolder]]);
    });

    test("closes every watch of a worktree that is no longer watched, and nothing more once disposed", async () => {
      const late = new LateFolderWatches();
      watches = late;
      monitor = monitorOf(TreeWatch.Whole);
      monitor.watch(KEY, repository.folder, folders());

      monitor.unwatch(KEY);
      const closed = late.closed.length;
      await monitor.disposeAsync();

      assert.deepEqual([closed, late.closed.length, late.listeners.length], [4, 4, 4]);
    });
  });
});
