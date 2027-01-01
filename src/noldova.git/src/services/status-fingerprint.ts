/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { createHash } from "node:crypto";
import path from "node:path";

import type { GitRemote } from "@noldova/git.protocol";

import type { ParsedStatus } from "../models/parsed-status.ts";
import { Resources } from "../resources.ts";
import { StatusMarks } from "./status-marks.ts";

export class StatusFingerprint {
  public static async readAsync(gitFolder: string, output: Buffer, status: ParsedStatus, marks: StatusMarks, submoduleHeads: Buffer): Promise<string> {
    const hash = createHash(Resources.digestAlgorithm).update(output).update(String(status.truncated)).update(submoduleHeads);
    hash.update(await StatusMarks.ofAsync(Buffer.from(path.join(gitFolder, Resources.indexFile))));
    for (const mark of marks.values)
      hash.update(mark);

    return hash.digest(Resources.hexEncoding);
  }

  // A write is based on the files as they were shown, in the repository and with the fetch address they were shown with.
  public static of(files: string, repository: string, remote: GitRemote | null): string {
    return createHash(Resources.digestAlgorithm).update(JSON.stringify([files, repository, remote?.location ?? null])).digest(Resources.hexEncoding);
  }
}
