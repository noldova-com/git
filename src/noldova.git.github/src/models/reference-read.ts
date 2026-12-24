/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { HostItem, HostReference } from "@noldova/git.hosting.protocol";

import type { GitHubRepository } from "./github-repository.ts";

export class ReferenceRead {
  public readonly reference: HostReference;
  public readonly repository: GitHubRepository;
  public item: HostItem | null = null;

  public constructor(reference: HostReference, repository: GitHubRepository) {
    this.reference = reference;
    this.repository = repository;
  }
}
