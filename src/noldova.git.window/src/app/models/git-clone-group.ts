/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { HostRepository } from "@noldova/git.hosting.protocol";

export class GitCloneGroup {
  public readonly owner: string;
  public readonly id: string;
  public readonly rows: readonly HostRepository[];
  public readonly first: number;

  public constructor(owner: string, id: string, rows: readonly HostRepository[], first: number) {
    this.owner = owner;
    this.id = id;
    this.rows = rows;
    this.first = first;
  }

  public nameOf(repository: HostRepository): string {
    const prefix: string = `${this.owner}/`;
    return repository.name.startsWith(prefix) ? repository.name.slice(prefix.length) : repository.name;
  }
}
