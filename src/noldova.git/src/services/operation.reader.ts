/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { GitOperation, OperationKind } from "@noldova/git.protocol";

import { Resources } from "../resources.ts";
import { FilePresence } from "./file-presence.ts";

export class OperationReader {
  public static async readAsync(gitFolder: string): Promise<GitOperation | null> {
    for (const folder of Resources.rebaseFolders) {
      const headName = await OperationReader.readLineAsync(path.join(gitFolder, folder, Resources.headNameFile));
      if (Object.isNull(headName))
        continue;
      const editStop = await OperationReader.isEditStopAsync(gitFolder, folder);
      return new GitOperation(OperationKind.Rebase, OperationReader.branchOf(headName), null, undefined, editStop);
    }
    for (const head of Resources.operationHeads) {
      const from = await OperationReader.readLineAsync(path.join(gitFolder, head.file));
      if (!Object.isNull(from))
        return new GitOperation(head.kind, from, await OperationReader.readLineAsync(path.join(gitFolder, Resources.mergeMessageFile)));
    }
    return null;
  }

  private static async isEditStopAsync(gitFolder: string, folder: string): Promise<boolean> {
    const done = await OperationReader.readLinesAsync(path.join(gitFolder, folder, Resources.doneFile));
    const step = done.filter(t => t.length > 0).at(-1)?.split(Resources.wordSeparator)[0] ?? "";
    if (!Resources.editCommands.includes(step))
      return false;
    const amend = await OperationReader.readLineAsync(path.join(gitFolder, folder, Resources.amendFile));
    return !Object.isNull(amend) && amend === await OperationReader.readLineAsync(path.join(gitFolder, Resources.headFile));
  }

  private static async readLinesAsync(file: string): Promise<string[]> {
    try {
      return (await readFile(file, Resources.utf8Encoding)).split(Resources.linePattern).map(t => t.trim());
    } catch (error) {
      if (FilePresence.isGone(error))
        return [];
      throw error;
    }
  }

  public static async readLineAsync(file: string): Promise<string | null> {
    const [line = ""] = await OperationReader.readLinesAsync(file);
    return line.length === 0 ? null : line;
  }

  private static branchOf(headName: string): string | null {
    if (!headName.startsWith(Resources.branchRefsPrefix))
      return null;
    const branch = headName.slice(Resources.branchRefsPrefix.length);
    return branch.length === 0 ? null : branch;
  }
}
