/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { createHash } from "node:crypto";
import path from "node:path";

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
}
