/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { JsonReader } from "@noldova/context.json";

export class RepositoryAnswer {
  public readonly repository: JsonReader;
  // GitHub answers what it could read beside its errors, and leaves the rest empty; a server isn't asked for all that github.com is.
  public readonly isWhole: boolean;

  public constructor(repository: JsonReader, isWhole: boolean) {
    this.repository = repository;
    this.isWhole = isWhole;
  }
}
