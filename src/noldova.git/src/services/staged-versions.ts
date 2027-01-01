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

// What a status showed as staged: the version the index held of each file that is staged or in conflict, by its path's key. A status's fingerprint names it by a hash of
// it, and the last ones stay known by that hash, for a write that replaces the staged versions of its own files only.
export class StagedVersions {
  private static readonly KEPT: Map<string, StagedVersions> = new Map();
  public readonly hash: string;
  private readonly versions: ReadonlyMap<string, string>;

  public constructor(versions: ReadonlyMap<string, string>) {
    this.versions = versions;
    this.hash = createHash(Resources.digestAlgorithm).update(JSON.stringify([...versions])).digest(Resources.hexEncoding);
  }

  // The ones a fingerprint names, or null once they are forgotten.
  public static find(hash: string): StagedVersions | null {
    return StagedVersions.KEPT.get(hash) ?? null;
  }

  public keep(): this {
    StagedVersions.KEPT.delete(this.hash);
    StagedVersions.KEPT.set(this.hash, this);
    for (const oldest of [...StagedVersions.KEPT.keys()].slice(0, -Resources.stagedVersionsKept))
      StagedVersions.KEPT.delete(oldest);
    return this;
  }

  public isSameFor(paths: readonly string[], other: StagedVersions): boolean {
    return paths.every(t => this.versions.get(t) === other.versions.get(t));
  }
}
