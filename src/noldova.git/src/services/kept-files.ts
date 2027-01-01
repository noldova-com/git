/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { createHash } from "node:crypto";

import "@noldova/context.core";

import { Resources } from "../resources.ts";

// Files of one status by their paths' keys, each with a text that tells its version: what was staged, or what was changed in the working folder. A status's fingerprint
// names them by a hash, and the last ones stay known by that hash, for a write that compares or takes only some of them.
export class KeptFiles {
  private static readonly KEPT: Map<string, KeptFiles> = new Map();
  public readonly hash: string;
  private readonly versions: ReadonlyMap<string, string>;

  public constructor(versions: ReadonlyMap<string, string>) {
    this.versions = versions;
    this.hash = createHash(Resources.digestAlgorithm).update(JSON.stringify([...versions])).digest(Resources.hexEncoding);
  }

  // The ones a fingerprint names, or null once they are forgotten.
  public static find(hash: string): KeptFiles | null {
    return KeptFiles.KEPT.get(hash) ?? null;
  }

  // Keeps these as the newest. The oldest go once there are too many, or too many files in them all, though never the newest few, whatever their size.
  public keep(): this {
    KeptFiles.KEPT.delete(this.hash);
    KeptFiles.KEPT.set(this.hash, this);
    let files = 0;
    for (const [index, kept] of [...KeptFiles.KEPT.values()].reverse().entries()) {
      files += kept.versions.size;
      if (index >= Resources.keptFileSets || (index >= Resources.keptFileSetsAlways && files > Resources.keptFilesInAll))
        KeptFiles.KEPT.delete(kept.hash);
    }
    return this;
  }

  public has(path: string): boolean {
    return this.versions.has(path);
  }

  public isVersion(path: string, version: string): boolean {
    return this.versions.get(path) === version;
  }

  public isSameFor(paths: readonly string[], other: KeptFiles): boolean {
    return paths.every(t => this.versions.get(t) === other.versions.get(t));
  }
}
