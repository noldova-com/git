/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { TestFilesMissingException } from "../exceptions/test-files-missing.exception.ts";
import { TestFilesRepeatedException } from "../exceptions/test-files-repeated.exception.ts";
import { Resources } from "../resources.ts";
import { TestFiles } from "./test-files.ts";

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
    return await TestFiles.readAsync(root, Resources.rootTestPatterns);
  }

  private static checkNoneMissing(expected: readonly string[], ran: ReadonlySet<string>): void {
    const missing: readonly string[] = expected.filter(t => !ran.has(t));
    if (missing.length > 0)
      throw new TestFilesMissingException(missing.toSorted());
  }
}
