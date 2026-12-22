/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { HostReference } from "../../src/api/index.ts";

export class SampleReferences {
  public static of(count: number): HostReference[] {
    return Array.from({ length: count }, (_t, i) => new HostReference("git-github", "octocat", "hello-world", i + 1));
  }
}
