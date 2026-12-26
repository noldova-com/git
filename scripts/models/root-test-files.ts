/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { glob } from "node:fs/promises";

import { TestFilesMissingException } from "../exceptions/test-files-missing.exception.ts";
import { TestFilesRepeatedException } from "../exceptions/test-files-repeated.exception.ts";
import { Resources } from "../resources.ts";

export class RootTestFiles {
  public static async checkRanAsync(root: string, ran: ReadonlyMap<string, number>): Promise<void> {
    RootTestFiles.checkNoneMissing(await RootTestFiles.readAsync(root), new Set(ran.keys()));
  }

  public static async checkOnceAsync(root: string, windowFolders: readonly string[], ran: readonly string[]): Promise<void> {
    const once: ReadonlySet<string> = new Set(ran);
    RootTestFiles.checkNoneMissing([...await RootTestFiles.readAsync(root), ...windowFolders], once);
    const repeated: readonly string[] = [...once].filter(t => ran.indexOf(t) !== ran.lastIndexOf(t));
    if (repeated.length > 0)
      throw new TestFilesRepeatedException(repeated.toSorted());
  }

  private static async readAsync(root: string): Promise<readonly string[]> {
    const files: string[] = [];
    for await (const file of glob([...Resources.rootTestPatterns], { cwd: root }))
      files.push(file.replaceAll(Resources.windowsPathSeparator, Resources.pathSeparator));
    return files;
  }

  private static checkNoneMissing(expected: readonly string[], ran: ReadonlySet<string>): void {
    const missing: readonly string[] = expected.filter(t => !ran.has(t));
    if (missing.length > 0)
      throw new TestFilesMissingException(missing.toSorted());
  }
}
