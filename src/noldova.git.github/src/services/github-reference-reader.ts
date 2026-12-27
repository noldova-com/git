/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { IGitHubReferences } from "@noldova/git.github.protocol";
import { type HostItem, HostReference } from "@noldova/git.hosting.protocol";

import { Resources } from "../resources.ts";

interface IReferenceReads {
  readReferenceAsync(reference: HostReference, signal: AbortSignal): Promise<HostItem | null>;
}

export class GitHubReferenceReader implements IGitHubReferences {
  private readonly reads: IReferenceReads;

  public constructor(reads: IReferenceReads) {
    this.reads = reads;
  }

  public async readAsync(host: string, path: string, number: number, signal: AbortSignal): Promise<HostItem | null> {
    signal.throwIfAborted();
    const [owner, repository]: readonly string[] = Resources.repositoryPathPattern.test(path) ? path.split(Resources.repositoryPathSeparator) : [];
    return Object.isUndefined(owner) || Object.isUndefined(repository) ? null
      : await this.reads.readReferenceAsync(new HostReference(host, owner, repository, number), signal);
  }
}
