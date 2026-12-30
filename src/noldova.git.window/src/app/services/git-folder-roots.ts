/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { computed, signal, type Signal, untracked, type WritableSignal } from "@angular/core";
import "@noldova/context.core";
import type { IWindowPartContext } from "@noldova/desktop.window";
import { type GitRepositoryScan, ScanEnd } from "@noldova/git.protocol";

import type { IGitFolderProvider } from "../interfaces/i-git-folder-provider.ts";
import { Resources } from "../../resources.ts";
import { GitFolderKeys } from "./git-folder-keys.ts";
import { GitRuntimeClient } from "./git-runtime-client.ts";

export class GitFolderRoots implements IGitFolderProvider {
  public readonly context: IWindowPartContext;
  public readonly repositories: Signal<readonly string[]>;
  public readonly folder: Signal<string | null>;

  private readonly roots: Signal<readonly string[]>;
  private readonly chosen: WritableSignal<string | null>;
  private readonly client: GitRuntimeClient;
  private readonly found: Map<string, readonly string[]> = new Map();
  private readonly waiting: string[] = [];
  private readonly scanning: Set<string> = new Set();
  private readonly answered: WritableSignal<number> = signal(0);
  // Whether there are roots and every one of them was looked through.
  public readonly isListed: Signal<boolean>;
  private readonly settled: Signal<boolean>;
  private wanted: ReadonlySet<string> = new Set();
  private isStopped: boolean = false;

  public constructor(context: IWindowPartContext, roots: Signal<readonly string[]>, chosen: WritableSignal<string | null>) {
    this.context = context;
    this.roots = roots;
    this.chosen = chosen;
    this.client = new GitRuntimeClient(context);
    this.repositories = computed(() => {
      this.answered();
      const shown: readonly string[] = this.roots();
      untracked(() => this.follow(shown));
      return [...new Set(shown.flatMap(t => this.found.get(t) ?? []))];
    });
    this.settled = computed(() => {
      this.answered();
      return this.roots().every(t => this.found.has(t));
    });
    this.isListed = computed(() => this.hasRoots() && this.settled());
    this.folder = computed(() => this.folderOf(this.repositories(), this.chosen()));
  }

  public hasRoots(): boolean {
    return this.roots().length > 0;
  }

  public isLooking(): boolean {
    return !this.settled();
  }

  // While no repository shows yet, whether the root that is waited for is that repository itself, so what the roots will give is already certain.
  public willGive(repository: string): boolean {
    const next: string | undefined = this.pending()[0];
    return !Object.isUndefined(next) && GitFolderKeys.exact.isSame(next, repository) && !this.awaits(this.chosen());
  }

  private pending(): readonly string[] {
    this.answered();
    return this.roots().filter(t => !this.found.has(t));
  }

  // Whether a root still to be looked through may list the repository: one of the two is in the other.
  private awaits(repository: string | null): boolean {
    if (Object.isNull(repository))
      return false;
    const key: string = GitFolderKeys.ofWindow.keyOf(repository);
    return this.pending().map(t => GitFolderKeys.ofWindow.keyOf(t)).some(t => t.startsWith(`${key}${Resources.slash}`) || key.startsWith(`${t}${Resources.slash}`));
  }

  public choose(folder: string): void {
    if (this.repositories().includes(folder))
      this.chosen.set(folder);
  }

  public stop(): void {
    this.isStopped = true;
    this.waiting.length = 0;
    this.found.clear();
    this.answered.update(t => t + 1);
  }

  private folderOf(repositories: readonly string[], chosen: string | null): string | null {
    if (!Object.isNull(chosen) && (repositories.includes(chosen) || this.pending().some(t => GitFolderKeys.exact.isSame(t, chosen))))
      return chosen;
    // Another repository isn't shown meanwhile, so what the person does never goes to one that isn't theirs once every root is looked through.
    if (this.awaits(chosen))
      return null;
    for (const root of this.roots()) {
      const found: readonly string[] | undefined = this.found.get(root);
      if (Object.isUndefined(found))
        return null;
      const first: string | undefined = found[0];
      if (!Object.isUndefined(first))
        return first;
    }
    return this.roots()[0] ?? null;
  }

  private follow(roots: readonly string[]): void {
    if (this.isStopped)
      return;
    this.wanted = new Set(roots);
    for (const root of [...this.found.keys()].filter(t => !this.wanted.has(t)))
      this.found.delete(root);
    for (const root of this.wanted) {
      if (!this.found.has(root) && !this.scanning.has(root) && !this.waiting.includes(root))
        this.waiting.push(root);
    }
    while (this.scanning.size < Resources.rootScansAtOnce && this.waiting.length > 0)
      void this.scanNextAsync();
  }

  private async scanNextAsync(): Promise<void> {
    for (let root: string | undefined = this.waiting.shift(); !Object.isUndefined(root); root = this.waiting.shift()) {
      if (!this.wanted.has(root))
        continue;
      this.scanning.add(root);
      const found: readonly string[] = await this.scanAsync(root);
      this.scanning.delete(root);
      if (this.isStopped)
        return;
      if (this.wanted.has(root)) {
        this.found.set(root, found);
        this.answered.update(t => t + 1);
      }
    }
  }

  private async scanAsync(root: string): Promise<readonly string[]> {
    let scan: GitRepositoryScan;
    try {
      scan = await this.client.scanRepositoriesAsync(root);
    }
    catch (error) {
      if (!this.isStopped)
        this.context.log(Resources.formatRootScanFailed(root, GitRuntimeClient.failureOf(error)?.message ?? String(error)));
      return [];
    }
    return scan.end === ScanEnd.Repository ? [scan.repositories[0] ?? root] : scan.repositories;
  }
}
