/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { JsonReader } from "@noldova/context.json";

import { Resources } from "../resources.ts";

export class RepositoryAnswer {
  public readonly data: JsonReader;
  public readonly repository: JsonReader;
  // GitHub answers what it could read beside its errors, and leaves the rest empty; a server isn't asked for all that github.com is.
  public readonly isWhole: boolean;

  public constructor(data: JsonReader, isWhole: boolean) {
    this.data = data;
    this.repository = data.readObject(Resources.graphRepositoryField);
    this.isWhole = isWhole;
  }
}
