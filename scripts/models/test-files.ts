/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { glob } from "node:fs/promises";

import { Resources } from "../resources.ts";

export class TestFiles {
  public static async readAsync(root: string, patterns: readonly string[]): Promise<readonly string[]> {
    const files: string[] = [];
    for await (const file of glob([...patterns], { cwd: root }))
      files.push(file.replaceAll(Resources.windowsPathSeparator, Resources.pathSeparator));
    return files;
  }
}
