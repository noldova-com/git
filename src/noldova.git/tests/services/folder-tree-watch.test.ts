/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { type FSWatcher, type PathLike, type WatchListener, watch } from "node:fs";
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, onTestFailed, test, vi } from "vitest";

import { Resources } from "../../src/resources.ts";
import { FolderTreeWatch } from "../../src/services/folder-tree-watch.ts";
import { IgnoredPaths } from "../../src/services/ignored-paths.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";

vi.mock(import("node:fs"), { spy: true });
vi.mock(import("node:fs/promises"), { spy: true });

interface IAskedFolders {
  readonly folders: string[][];
  readonly answers: Promise<unknown>[];
}


interface IOpened { readonly folder: string; readonly watcher: FSWatcher; isClosed: boolean }

interface IMadeTree {
  readonly repository: RepositoryFixture;
  readonly create: () => FolderTreeWatch;
  readonly tree: FolderTreeWatch;
}

class WatchedTree {
  public readonly cleanUps: CleanUps = new CleanUps();
  public readonly names: (string | null)[] = [];
  public readonly failures: unknown[] = [];
  public readonly refusals: string[] = [];
  public readonly opened: IOpened[] = [];
  public refusing: (folder: string) => string | null = () => null;
  public muted = false;
  private readonly template: RepositoryFixture;
  private readonly realWatch: typeof watch;
  private readonly ending: AbortController = new AbortController();
  private readonly waits: string[] = [];
  private listeners: (() => boolean)[] = [];
  private made: IMadeTree | null = null;
  private lastPaths: IgnoredPaths | null = null;
  private ended: string | null = null;

  public constructor(template: RepositoryFixture, realWatch: typeof watch) {
    this.template = template;
    this.realWatch = realWatch;
  }

  public get repository(): RepositoryFixture {
    return this.part().repository;
  }

  public get tree(): FolderTreeWatch {
    return this.part().tree;
  }

  public get create(): () => FolderTreeWatch {
    return this.part().create;
  }

  public get paths(): IgnoredPaths {
    if (Object.isNull(this.lastPaths))
      throw new Error("The test's tree isn't made yet.");
    return this.lastPaths;
  }

  public readonly hear = (): void => {
    this.listeners = this.listeners.filter(t => !t());
  };

  public readonly live = (): string[] => this.opened.filter(t => !t.isClosed).map(t => t.folder).sort();

  public readonly openedOf = (folder: string): IOpened => {
    const found = this.opened.findLast(t => t.folder === folder);
    assert.ok(!Object.isUndefined(found));
    return found;
  };

  public readonly failure = (code: string): Error => Object.assign(new Error(code), { code });

  public readonly mocking = (set: () => void): void => {
    this.ending.signal.throwIfAborted();
    set();
  };

  public readonly failNextStat = (code: string): void => {
    this.mocking(() => vi.mocked(stat).mockRejectedValueOnce(this.failure(code)));
  };

  public readonly failNextRead = (code: string): void => {
    this.mocking(() => vi.mocked(readdir).mockRejectedValueOnce(this.failure(code)));
  };

  public readonly untilAsync = (isDone: () => boolean): Promise<void> => this.waitingAsync(String(isDone), () => new Promise((resolve, reject) => {
    const { signal } = this.ending;
    const look = (): boolean => {
      if (signal.aborted)
        reject(signal.reason);
      else if (isDone())
        resolve();
      return signal.aborted || isDone();
    };
    if (!look())
      this.listeners.push(look);
  }));

  public readonly heardAsync = (file: string): Promise<void> => this.waitingAsync(`hearing ${file}`, async () => {
    const { signal } = this.ending;
    const heard = this.untilAsync(() => this.names.includes(file));
    for (let round = 0; !this.names.includes(file); round++) {
      signal.throwIfAborted();
      await this.repository.writeAsync(file, `ready ${String(round)}\n`);
      await Promise.race([heard, new Promise<void>(resolve => setImmediate(resolve))]);
    }
    await this.checkedAsync();
  });

  public readonly checkedAsync = async (): Promise<void> => {
    const { signal } = this.ending;
    for (let count = -1; count !== vi.mocked(stat).mock.results.length;) {
      signal.throwIfAborted();
      count = vi.mocked(stat).mock.results.length;
      await Promise.allSettled(vi.mocked(stat).mock.results.map(t => t.value));
      await new Promise<void>(resolve => setImmediate(resolve));
    }
  };

  public readonly removedAsync = (folder: string): Promise<void> => this.waitingAsync(`the watches in ${folder} closing once it is removed`, async () => {
    const { signal } = this.ending;
    const isWatched = (): boolean => this.live().some(t => t === folder || t.startsWith(`${folder}/`));
    const isLossy = process.platform === "darwin";
    for (let round = 0; round === 0 || isWatched(); round++) {
      signal.throwIfAborted();
      if (round === 0 || isLossy) {
        if (round > 0)
          await mkdir(path.join(this.repository.folder, folder), { recursive: true });
        await rm(path.join(this.repository.folder, folder), { recursive: true, force: true });
      }
      await new Promise<void>(resolve => setImmediate(resolve));
      await this.checkedAsync();
    }
  });

  public readonly askedOf = (): IAskedFolders => {
    const folders: string[][] = [];
    const answers: Promise<unknown>[] = [];
    const original = IgnoredPaths.prototype.ignoredFoldersAsync;
    const hear = this.hear;
    this.mocking(() => vi.spyOn(IgnoredPaths.prototype, "ignoredFoldersAsync").mockImplementation(function (this: IgnoredPaths, top: string, asked: readonly string[], signal?: AbortSignal) {
      const answer = original.call(this, top, asked, signal);
      // The watch handles the answer itself, so this copy only records the ask: one the watch's close aborts rejects nothing unhandled.
      answers.push(answer.then(() => undefined, () => undefined).then(() => {
        folders.push([...asked]);
        hear();
      }));
      return answer;
    }));
    return { folders, answers };
  };

  public async setUpAsync(): Promise<void> {
    const repository = await RepositoryFixture.createAsync(this.template);
    this.cleanUps.add(() => repository.disposeAsync());
    const supervisor = await DesktopFixture.createAsync(repository.supervisorEnvironment());
    this.cleanUps.add(() => supervisor.disposeAsync());
    this.cleanUps.add(() => {
      vi.restoreAllMocks();
    });
    await repository.writeAsync(".gitignore", "bin/\n");
    await mkdir(path.join(repository.folder, "src", "deep"), { recursive: true });
    await mkdir(path.join(repository.folder, "bin", "obj"), { recursive: true });
    await this.settledAsync(repository);
    vi.mocked(watch).mockImplementation((folder: PathLike, _options: unknown, listener?: WatchListener<string>) => {
      const relative = path.relative(repository.folder, String(folder)).replaceAll("\\", "/");
      const code = this.refusing(relative);
      if (!Object.isNull(code))
        throw this.failure(code);
      const watcher = this.realWatch(folder, { persistent: false }, Object.isUndefined(listener) ? undefined : (event, name) => {
        if (!this.muted)
          listener(event, name);
      });
      const entry: IOpened = { folder: relative, watcher, isClosed: false };
      watcher.on("close", () => {
        entry.isClosed = true;
        this.hear();
      });
      this.opened.push(entry);
      this.hear();
      return watcher;
    });
    const create = (): FolderTreeWatch => {
      const paths = new IgnoredPaths(new ProgramRunner(supervisor.context));
      this.lastPaths = paths;
      const created = new FolderTreeWatch(repository.folder, repository.folder, paths, name => {
        this.names.push(name);
        this.hear();
      }, error => {
        this.failures.push(error);
        this.hear();
      }, folder => {
        this.refusals.push(path.relative(repository.folder, folder).replaceAll("\\", "/"));
        this.hear();
      });
      this.cleanUps.add(() => created.close());
      return created;
    };
    this.made = { repository, create, tree: create() };
  }

  public async endAsync(): Promise<void> {
    this.ended = this.report();
    this.ending.abort(new Error("The test ended before this step."));
    this.hear();
    await this.cleanUps.runAsync();
  }

  public failureReport(): string {
    return this.ended ?? this.report();
  }

  private report(): string {
    return [`FolderTreeWatch's test was waiting on: ${this.waits.join(" | ") || "nothing"}`, `live watches: ${this.live().join(", ")}`,
      `names heard: ${this.names.slice(-20).map(String).join(", ")}`, `refused: ${this.refusals.join(", ")}`, `failures: ${this.failures.map(String).join(", ")}`]
      .join("\n  ");
  }

  private part(): IMadeTree {
    if (Object.isNull(this.made))
      throw new Error("The test's tree isn't made yet.");
    return this.made;
  }

  private async waitingAsync(label: string, wait: () => Promise<void>): Promise<void> {
    this.waits.push(label);
    try {
      await wait();
    } finally {
      this.waits.splice(this.waits.indexOf(label), 1);
    }
  }

  private async settledAsync(repository: RepositoryFixture): Promise<void> {
    await this.waitingAsync("the worktree's settled file", async () => {
      const { signal } = this.ending;
      let isHeard = false;
      let heard: () => void = () => undefined;
      const settled = new Promise<void>(resolve => {
        heard = resolve;
      });
      const probe = this.realWatch(repository.folder, { persistent: false }, (_event, name) => {
        if (name === "settled.txt") {
          isHeard = true;
          heard();
        }
      });
      try {
        for (let round = 0; !isHeard; round++) {
          signal.throwIfAborted();
          await repository.writeAsync("settled.txt", `settled ${String(round)}\n`);
          await Promise.race([settled, new Promise<void>(resolve => setImmediate(resolve))]);
        }
      } finally {
        probe.close();
      }
    });
  }
}

describe("FolderTreeWatch", () => {
  let template: RepositoryFixture;
  let realWatch: typeof watch;
  let state: WatchedTree;

  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
    ({ watch: realWatch } = await vi.importActual<typeof import("node:fs")>("node:fs"));
  });

  afterAll(async () => {
    await template.disposeAsync();
  });

  beforeEach(async () => {
    const own = new WatchedTree(template, realWatch);
    state = own;
    onTestFailed(() => {
      console.log(own.failureReport());
    });
    await own.setUpAsync();
  });

  afterEach(async () => {
    await state.endAsync();
  });

  test("ends a test whose set-up failed partway, removing what it made, and reports it without its tree", async () => {
    const made: RepositoryFixture[] = [];
    const original = RepositoryFixture.createAsync;
    vi.spyOn(RepositoryFixture, "createAsync").mockImplementationOnce(async from => {
      const repository = await original.call(RepositoryFixture, from);
      made.push(repository);
      return repository;
    });
    vi.spyOn(DesktopFixture, "createAsync").mockRejectedValueOnce(new Error("No supervisor."));
    const failed = new WatchedTree(template, realWatch);

    await assert.rejects(failed.setUpAsync(), (error: unknown) => error instanceof Error && error.message === "No supervisor.");
    await failed.endAsync();
    const left = await stat(made[0]?.folder ?? "").then(() => "there", (error: unknown) => (error instanceof Error && "code" in error ? String(error.code) : "unknown"));
    assert.throws(() => failed.tree, (error: unknown) => error instanceof Error && error.message === "The test's tree isn't made yet.");
    assert.deepEqual([made.length, left, failed.failureReport()],
      [1, "ENOENT", "FolderTreeWatch's test was waiting on: nothing\n  live watches: \n  names heard: \n  refused: \n  failures: "]);
  });

  test("lets a body that resumes after its test ended, past a step that isn't a wait, touch only its own tree, failing at its next wait", async () => {
    const late = new WatchedTree(template, realWatch);
    await late.setUpAsync();
    await late.tree.startAsync();
    const next = new WatchedTree(template, realWatch);
    await next.setUpAsync();
    await next.tree.startAsync();
    let resume: () => void = () => undefined;
    const step = new Promise<void>(resolve => {
      resume = resolve;
    });
    const body = (async () => {
      const { tree, paths, repository, untilAsync, live } = late;
      await step;
      paths.forgetIndex(repository.folder);
      tree.recheck();
      await untilAsync(() => live().includes("bin"));
    })();
    await late.endAsync();
    const asked = vi.spyOn(next.paths, "ignoredFoldersAsync");
    resume();

    await assert.rejects(body, (error: unknown) => error instanceof Error && error.message === "The test ended before this step.");
    const watched = next.live();
    await next.endAsync();
    assert.deepEqual([asked.mock.calls.length, watched, next.failures], [0, ["", "src", "src/deep"], []]);
  });

  test("lets a body that resumes after its test ended, past a step that isn't a wait, set no mock the next test would take", async () => {
    const late = new WatchedTree(template, realWatch);
    await late.setUpAsync();
    const next = new WatchedTree(template, realWatch);
    await next.setUpAsync();
    let resume: () => void = () => undefined;
    const step = new Promise<void>(resolve => {
      resume = resolve;
    });
    const { failNextStat, failNextRead, askedOf } = late;
    const body = (async () => {
      await step;
      failNextStat("ENOENT");
    })();
    await late.endAsync();
    resume();
    const ended = (error: unknown): boolean => error instanceof Error && error.message === "The test ended before this step.";

    await assert.rejects(body, ended);
    assert.throws(() => failNextRead("ENOENT"), ended);
    assert.throws(() => askedOf(), ended);
    const looked = (await stat(next.repository.folder)).isDirectory();
    const read = (await readdir(next.repository.folder)).includes("src");
    await next.tree.startAsync();
    const watched = next.live();
    await next.endAsync();
    assert.deepEqual([looked, read, watched, next.failures], [true, true, ["", "src", "src/deep"], []]);
  });

  test("watches the worktree and each folder in it git doesn't ignore, never the git folder or an ignored one, and names a changed file by its path, looking at what a name is only once it is renamed, never for the git folder, and keeping one watch of a folder renamed in place", async () => {
    const { tree, names, failures, live, openedOf, heardAsync, checkedAsync } = state;
    await tree.startAsync();
    const watched = live();
    await heardAsync("src/deep/a.txt");
    const looked = vi.mocked(stat).mock.calls.length;
    openedOf("").watcher.emit("change", "change", null);
    openedOf("").watcher.emit("change", "change", "a.txt");
    openedOf("").watcher.emit("change", "rename", ".git");
    const named = names.slice(-3);
    const unlooked = vi.mocked(stat).mock.calls.length - looked;
    openedOf("").watcher.emit("change", "rename", "src");
    await checkedAsync();

    assert.deepEqual([watched, named, unlooked, vi.mocked(stat).mock.calls.length - looked, live(), failures],
      [["", "src", "src/deep"], [null, "a.txt", ".git"], 0, 1, ["", "src", "src/deep"], []]);
  });

  test("watches a folder made later unless git ignores it, and drops the watches of a folder removed", async () => {
    const { tree, repository, failures, live, heardAsync, removedAsync, untilAsync, askedOf } = state;
    await rm(path.join(repository.folder, "bin"), { recursive: true });
    const asked = askedOf();
    await tree.startAsync();
    await heardAsync("ready.txt");
    await mkdir(path.join(repository.folder, "made", "inner"), { recursive: true });
    await mkdir(path.join(repository.folder, "bin"));
    await untilAsync(() => live().includes("made/inner") && asked.folders.some(t => t.length === 1 && t[0] === "bin"));
    const withIgnored = live();
    await removedAsync("made");

    assert.deepEqual([withIgnored, live(), failures], [["", "made", "made/inner", "src", "src/deep"], ["", "src", "src/deep"], []]);
  });

  test("walks the tree again when an ignore file changes, forgetting what git ignored, so a folder a new rule ignores loses its watch", async () => {
    const { tree, repository, failures, live, heardAsync, untilAsync, askedOf } = state;
    await tree.startAsync();
    await heardAsync("ready.txt");
    const before = live();
    const asked = askedOf();
    await repository.writeAsync(".gitignore", "bin/\nsrc/\n");
    await untilAsync(() => asked.folders.some(t => t.includes("src")));
    for (let count = -1; count !== asked.answers.length;) {
      count = asked.answers.length;
      await Promise.allSettled(asked.answers);
      await new Promise<void>(resolve => setImmediate(resolve));
    }

    assert.deepEqual([before, live(), failures], [["", "src", "src/deep"], [""], []]);
  });

  test("walks the tree once at a time, so a folder heard made while a walk runs keeps one watch", async () => {
    const { tree, failures, opened, live, openedOf, untilAsync, mocking } = state;
    await tree.startAsync();
    const checked = vi.mocked(stat).mock.results.length;
    const answers: Promise<unknown>[] = [];
    const original = IgnoredPaths.prototype.ignoredFoldersAsync;
    let earlier: Promise<unknown> = Promise.resolve();
    mocking(() => vi.spyOn(IgnoredPaths.prototype, "ignoredFoldersAsync").mockImplementation(async function (this: IgnoredPaths, top: string, asked: readonly string[],
      signal?: AbortSignal) {
      const checks = vi.mocked(stat).mock.results.slice(checked).map(t => t.value);
      const answer = original.call(this, top, asked, signal);
      const inOrder = earlier.then(() => answer);
      earlier = inOrder.catch(() => undefined);
      answers.push(answer);
      await Promise.allSettled(checks);
      return inOrder;
    }));
    const top = openedOf("").watcher;
    top.emit("change", "change", ".gitignore");
    top.emit("change", "rename", "src");
    await untilAsync(() => opened.filter(t => t.folder === "src/deep").length >= 2);
    for (let count = -1; count !== answers.length + vi.mocked(stat).mock.results.length;) {
      count = answers.length + vi.mocked(stat).mock.results.length;
      await Promise.allSettled([...answers, ...vi.mocked(stat).mock.results.map(t => t.value)]);
      await new Promise<void>(resolve => setImmediate(resolve));
    }

    assert.deepEqual([live(), failures], [["", "src", "src/deep"], []]);
  });

  test("fails past the folders it watches in one worktree, leaving nothing watched", async () => {
    const { tree, repository, live, untilAsync, cleanUps } = state;
    const limit = Resources.treeFoldersLimit;
    Object.defineProperty(Resources, "treeFoldersLimit", { value: 2, configurable: true, writable: true });
    cleanUps.add(() => {
      Object.defineProperty(Resources, "treeFoldersLimit", { value: limit, configurable: true, writable: true });
    });

    await assert.rejects(tree.startAsync(), (error: unknown) =>
      error instanceof RangeError && error.message === `${repository.folder} has more than 2 folders git doesn't ignore, more than the module watches one at a time`);
    await untilAsync(() => live().length === 0);
  });

  test("ends the whole watch when a folder still there fails, but drops only the watch of a folder gone, and hears nothing once closed", async () => {
    const { tree, names, failures, live, openedOf, heardAsync, untilAsync, failNextStat } = state;
    await tree.startAsync();
    await heardAsync("src/deep/ready.txt");
    const deep = openedOf("src/deep");
    failNextStat("ENOENT");
    deep.watcher.emit("error", new Error("The folder went away."));
    await untilAsync(() => deep.isClosed);
    const afterGone = live();
    const src = openedOf("src");
    src.watcher.emit("error", new Error("The folder failed."));
    await untilAsync(() => failures.length > 0 && live().length === 0);
    src.watcher.emit("change", "rename", "late.txt");
    src.watcher.emit("error", new Error("The folder failed again."));
    await new Promise<void>(resolve => setImmediate(resolve));

    assert.deepEqual([afterGone, failures.map(String), names.includes("src/late.txt")], [["", "src"], ["Error: The folder failed."], false]);
  });

  test("asks git again about the folders it skipped once told the index changed, watching one that holds a tracked file with its own tree, and forgets those in a folder removed", async () => {
    const { tree, repository, failures, paths, live, heardAsync, removedAsync, untilAsync, askedOf } = state;
    const asked = askedOf();
    await tree.startAsync();
    const before = live();
    tree.recheck();
    await repository.writeAsync("bin/keep.dll", "kept\n");
    await repository.runGitAsync(["add", "--force", "bin/keep.dll"]);
    paths.forgetIndex(repository.folder);
    tree.recheck();
    await untilAsync(() => live().includes("bin") && asked.folders.some(t => t.includes("bin/obj")));
    const added = live();
    await heardAsync("bin/keep.dll");
    await removedAsync("bin");
    const removed = asked.folders.length;
    tree.recheck();
    await heardAsync(".gitignore");
    await untilAsync(() => asked.folders.length > removed);
    const afterRemoved = asked.folders[removed];
    tree.close();
    tree.recheck();

    assert.deepEqual([before, added, asked.folders.some(t => t.includes("bin/obj")), afterRemoved, failures],
      [["", "src", "src/deep"], ["", "bin", "src", "src/deep"], true, ["src"], []]);
  });

  test("records an ask git is still answering when the watch closes, leaving no rejection of its own unhandled", async () => {
    const { tree, repository, failures, paths, askedOf } = state;
    const asked = askedOf();
    await tree.startAsync();
    const started = asked.answers.length;
    paths.forgetIndex(repository.folder);
    tree.recheck();
    while (asked.answers.length === started)
      await new Promise<void>(resolve => setImmediate(resolve));
    tree.close();

    const outcomes = await Promise.allSettled(asked.answers);

    assert.deepEqual([outcomes.map(t => t.status).filter(t => t !== "fulfilled"), failures], [[], []]);
  });

  test("forgets a folder it skips, or one Windows refused to watch, once it's gone, though the folder above never says so, as on a Windows Dev Drive", async () => {
    const watched = state;
    const { tree, repository, refusals, failures, live, askedOf, heardAsync, untilAsync } = watched;
    const asked = askedOf();
    await repository.writeAsync(".gitignore", "bin/\nout/\n");
    await mkdir(path.join(repository.folder, "out"));
    watched.refusing = folder => (folder === "src/deep" ? "EPERM" : null);
    await tree.startAsync();
    await heardAsync("ready.txt");
    watched.muted = true;
    const pending = (): unknown[] => [...asked.answers, ...vi.mocked(stat).mock.results.map(t => t.value), ...vi.mocked(readdir).mock.results.map(t => t.value)];
    for (let count = -1; count !== pending().length;) {
      count = pending().length;
      await Promise.allSettled(pending());
      await new Promise<void>(resolve => setImmediate(resolve));
    }
    const started = asked.folders.length;
    await rm(path.join(repository.folder, "bin"), { recursive: true });
    await rm(path.join(repository.folder, "src", "deep"), { recursive: true });
    tree.recheck();
    await untilAsync(() => asked.folders.slice(started).some(folders => folders.includes("out")));
    const rechecked = asked.folders.slice(started).find(folders => folders.includes("out"));

    assert.deepEqual([rechecked, live(), refusals, failures], [["out"], ["", "src"], ["src/deep"], []]);
  });

  test("skips a folder gone before its watch starts, and fails the start on any other error watching one", async () => {
    const watched = state;
    const { tree, create, failures, live, untilAsync } = watched;
    let code = "ENOENT";
    watched.refusing = folder => (folder === "src/deep" ? code : null);
    await tree.startAsync();
    const gone = live();
    tree.close();
    await untilAsync(() => live().length === 0);
    code = "EACCES";

    await assert.rejects(create().startAsync(), (error: unknown) => error instanceof Error && error.message === "EACCES");
    assert.deepEqual([gone, failures], [["", "src"], []]);
  });

  test("waits on a folder Windows refuses to watch while its removal is pending, though stat still finds it, reading nothing in it, and forgets it once the folder above says it went", async () => {
    const watched = state;
    const { tree, repository, failures, refusals, live, openedOf, checkedAsync, untilAsync, askedOf } = watched;
    const asked = askedOf();
    const deep = path.join(repository.folder, "src", "deep");
    watched.refusing = folder => (folder === "src/deep" ? "EPERM" : null);
    await tree.startAsync();
    const pending = [live(), (await stat(deep)).isDirectory(), vi.mocked(readdir).mock.calls.some(t => String(t[0]) === deep)];
    await rm(deep, { recursive: true });
    openedOf("src").watcher.emit("change", "rename", "deep");
    await checkedAsync();
    const removed = asked.folders.length;
    tree.recheck();
    await untilAsync(() => asked.folders.length > removed);

    assert.deepEqual([pending, asked.folders[removed], live(), refusals, failures], [[["", "src"], true, false], ["bin"], ["", "src"], ["src/deep"], []]);
  });

  test("logs a folder whose watch is refused once until it is watched again, watches it once a recheck or the folder above finds it no longer refused, and fails the start when the top folder is refused", async () => {
    const watched = state;
    const { tree, repository, create, failures, refusals, live, openedOf, untilAsync, hear } = watched;
    let code: string | null = "EPERM";
    let attempts = 0;
    watched.refusing = folder => {
      if (folder !== "src/deep" || Object.isNull(code))
        return null;
      attempts++;
      hear();
      return code;
    };
    await tree.startAsync();
    const refused = live();
    tree.recheck();
    await untilAsync(() => attempts === 2);
    const stillRefused = [live(), refusals.length, failures.length];
    code = null;
    tree.recheck();
    await untilAsync(() => live().includes("src/deep"));
    const rechecked = live();
    code = "EPERM";
    openedOf("src/deep").watcher.emit("change", "rename", path.join(repository.folder, "src", "deep"));
    await untilAsync(() => refusals.length === 2);
    tree.close();
    await untilAsync(() => live().length === 0);
    code = "EPERM";
    const recreated = create();
    await recreated.startAsync();
    code = null;
    openedOf("src").watcher.emit("change", "rename", "deep");
    await untilAsync(() => live().includes("src/deep"));
    const settled = live();
    recreated.close();
    await untilAsync(() => live().length === 0);
    watched.refusing = folder => (folder === "" ? "EPERM" : null);

    await assert.rejects(create().startAsync(), (error: unknown) => error instanceof Error && error.message === "EPERM");
    assert.deepEqual([refused, stillRefused, rechecked, settled, refusals.length, failures], [["", "src"], [["", "src"], 1, 0], ["", "src", "src/deep"], ["", "src", "src/deep"], 3, []]);
  });

  test("skips a folder gone before it is read, and fails the start on any other error reading one", async () => {
    const { tree, create, live, untilAsync, failNextRead } = state;
    failNextRead("ENOENT");
    await tree.startAsync();
    const gone = live();
    tree.close();
    await untilAsync(() => live().length === 0);
    failNextRead("EACCES");

    await assert.rejects(create().startAsync(), (error: unknown) => error instanceof Error && error.message === "EACCES");
    assert.deepEqual(gone, [""]);
  });

  test("ends the watch when it can't tell whether a changed name is a folder", async () => {
    const { tree, repository, failures, live, heardAsync, untilAsync, failNextStat } = state;
    await tree.startAsync();
    await heardAsync("src/ready.txt");
    failNextStat("EACCES");
    await repository.writeAsync("src/b.txt", "b\n");
    await untilAsync(() => failures.length > 0 && live().length === 0);

    assert.deepEqual(failures.map(String), ["Error: EACCES"]);
  });

  test("skips a changed folder Windows refuses to look at while its removal is pending, watching it again once a recheck finds it, and ends the watch when the worktree itself is refused", async () => {
    const { tree, repository, failures, live, openedOf, askedOf, checkedAsync, untilAsync, failNextStat } = state;
    const asked = askedOf();
    await tree.startAsync();
    const deep = openedOf("src/deep");
    failNextStat("EPERM");
    openedOf("src").watcher.emit("change", "rename", "deep");
    await untilAsync(() => deep.isClosed);
    await checkedAsync();
    const skipped = [live(), failures.length];
    const before = asked.folders.length;
    tree.recheck();
    await untilAsync(() => live().includes("src/deep"));
    const rechecked = asked.folders[before];
    failNextStat("EPERM");
    openedOf("").watcher.emit("change", "rename", repository.folder);
    await untilAsync(() => failures.length > 0 && live().length === 0);

    assert.deepEqual([skipped, rechecked, failures.map(String)], [[["", "src"], 0], ["bin", "src/deep"], ["Error: EPERM"]]);
  });

  test("forgets at a recheck a changed file Windows refused to look at while its deletion was pending, though the file came back, never watching it as a folder", async () => {
    const { tree, repository, failures, live, openedOf, askedOf, checkedAsync, untilAsync, failNextStat } = state;
    await repository.writeAsync("src/a.ts", "a\n");
    const asked = askedOf();
    await tree.startAsync();
    failNextStat("EPERM");
    openedOf("src").watcher.emit("change", "rename", "a.ts");
    await checkedAsync();
    const before = asked.folders.length;
    tree.recheck();
    await untilAsync(() => asked.folders.length > before);
    await checkedAsync();

    assert.deepEqual([asked.folders[before], live(), failures], [["bin"], ["", "src", "src/deep"], []]);
  });

  test("drops the watches of a folder and those in it once the folder above says it went", async () => {
    const { tree, failures, live, openedOf, checkedAsync, untilAsync, failNextStat } = state;
    await tree.startAsync();
    failNextStat("ENOENT");
    openedOf("").watcher.emit("change", "rename", "src");
    await untilAsync(() => openedOf("src").isClosed && openedOf("src/deep").isClosed);
    await checkedAsync();

    assert.deepEqual([live(), failures], [[""], []]);
  });

  test("drops the watch of a folder removed whose own watch names its full path, as Windows does, hearing no such name", async () => {
    const { tree, repository, names, failures, live, openedOf, checkedAsync, untilAsync } = state;
    await tree.startAsync();
    const deep = openedOf("src/deep");
    const full = path.join(repository.folder, "src", "deep");
    await rm(full, { recursive: true });
    deep.watcher.emit("change", "rename", full);
    deep.watcher.emit("change", "rename", full);
    await untilAsync(() => deep.isClosed);
    await checkedAsync();

    assert.deepEqual([live(), names.filter(t => t?.includes(full)), failures], [["", "src"], [], []]);
  });

  test("watches again a folder removed and made again before it is looked at, whose own watch names its full path", async () => {
    const { tree, repository, failures, live, openedOf, checkedAsync, untilAsync } = state;
    await tree.startAsync();
    const deep = openedOf("src/deep");
    deep.watcher.emit("change", "rename", path.join(repository.folder, "src", "deep"));
    await untilAsync(() => openedOf("src/deep") !== deep && live().includes("src/deep"));
    await checkedAsync();

    assert.deepEqual([deep.isClosed, live(), failures], [true, ["", "src", "src/deep"], []]);
  });

  test("walks the whole tree again when the worktree's own watch names its full path while the worktree is still there", async () => {
    const { tree, repository, names, failures, live, openedOf, checkedAsync, untilAsync } = state;
    await tree.startAsync();
    const top = openedOf("");
    top.watcher.emit("change", "rename", repository.folder);
    await untilAsync(() => openedOf("") !== top && live().length === 3);
    await checkedAsync();

    assert.deepEqual([top.isClosed, live(), names.filter(t => t?.includes(repository.folder)), failures], [true, ["", "src", "src/deep"], [], []]);
  });

  test("forgets every folder it watched once the worktree itself is gone", async () => {
    const { tree, repository, failures, live, openedOf, checkedAsync, untilAsync, failNextStat } = state;
    await tree.startAsync();
    failNextStat("ENOENT");
    openedOf("").watcher.emit("change", "rename", repository.folder);
    await untilAsync(() => live().length === 0);
    await checkedAsync();

    assert.deepEqual([live(), failures], [[], []]);
  });
});
