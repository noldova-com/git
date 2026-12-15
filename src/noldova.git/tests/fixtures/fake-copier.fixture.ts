/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { chmod, copyFile, mkdir, stat } from "node:fs/promises";
import path from "node:path";

import type { IRuntimePartContext } from "@noldova/desktop.runtime";

import { FileCopier } from "../../src/services/file-copier.ts";

// Copies with Node on every system, so a test reaches the same steps on each, and lets a test act once the copy is made.
export class FakeCopier extends FileCopier {
  private readonly isCopying: boolean;
  private readonly copiedAsync: () => Promise<void>;

  // Whether the folders it makes are private.
  public isPrivate: boolean = true;

  public constructor(context: Pick<IRuntimePartContext, "startProcessAsync">, isCopying: boolean, copiedAsync: () => Promise<void> = () => Promise.resolve()) {
    super(context, process.platform);
    this.isCopying = isCopying;
    this.copiedAsync = copiedAsync;
  }

  public override async makePrivateFolderAsync(folder: string): Promise<boolean> {
    await mkdir(folder);
    return this.isPrivate;
  }

  public override async copyAsync(file: string, copy: string): Promise<boolean> {
    if (this.isCopying) {
      await mkdir(path.dirname(copy));
      await copyFile(file, copy);
      await chmod(copy, (await stat(file)).mode);
    }
    await this.copiedAsync();
    return this.isCopying;
  }
}
