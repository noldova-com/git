/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { glob } from "node:fs/promises";

import { TestFilesMissingException } from "../exceptions/test-files-missing.exception.ts";
import { Resources } from "../resources.ts";

export class RootTestFiles {
  public static async checkRanAsync(root: string, ran: ReadonlyMap<string, number>): Promise<void> {
    const missing: string[] = [];
    for await (const file of glob([...Resources.rootTestPatterns], { cwd: root })) {
      const name = file.replaceAll(Resources.windowsPathSeparator, Resources.pathSeparator);
      if (!ran.has(name))
        missing.push(name);
    }
    if (missing.length > 0)
      throw new TestFilesMissingException(missing.sort());
  }
}
