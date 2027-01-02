/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { createHash } from "node:crypto";
import path from "node:path";

import "@noldova/context.core";
import type { GitRemote, StatusEntry } from "@noldova/git.protocol";

import type { IListedFiles } from "../interfaces/i-listed-files.ts";
import type { ParsedStatus } from "../models/parsed-status.ts";
import { StatusPaths } from "../models/status-paths.ts";
import { Resources } from "../resources.ts";
import { KeptFiles } from "./kept-files.ts";
import { StatusMarks } from "./status-marks.ts";

// The fingerprint of a status: four hashes in one text that only this class takes apart. The first moves with everything the status was read from, the second with the
// repository, the branch, its commit and the operation in progress, the third with what is staged, and the fourth with which files are listed and their states, for a write other files don't matter to.
export class StatusFingerprint {
  public static async readAsync(gitFolder: string, output: Buffer, status: ParsedStatus, marks: StatusMarks, submoduleHeads: Buffer): Promise<string> {
    const hash = createHash(Resources.digestAlgorithm).update(output).update(String(status.truncated)).update(submoduleHeads);
    hash.update(await StatusMarks.ofAsync(Buffer.from(path.join(gitFolder, Resources.indexFile))));
    for (const mark of marks.values)
      hash.update(mark);

    return hash.digest(Resources.hexEncoding);
  }

  // A write on the whole status is based on the files as they were shown, in the repository, with the fetch address and the upstream's commit they were shown with, and at the same step of
  // the same operation, or of none.
  public static of(files: string, repository: string, remote: GitRemote | null, upstreamId: string | null, operation: string, status: ParsedStatus,
    entries: readonly StatusEntry[]): string {
    const whole = StatusFingerprint.hashOf([files, repository, remote?.location ?? null, upstreamId, operation]);
    // A list that was cut doesn't name every file, so it is taken for the same only when all of it is.
    const [staged, listed] = status.truncated ? [whole, whole] : [
      new KeptFiles(status.staged).keep().hash,
      new KeptFiles(StatusPaths.statesIn(entries), entries).keep().hash
    ];
    return [whole, StatusFingerprint.hashOf([repository, status.branch, status.head, operation]), staged, listed].join(Resources.fingerprintSeparator);
  }

  // Whether the repository, the branch, its commit and the operation in progress are the same in both, and what is staged for the paths, or everything that is for null.
  public static isStillStaged(shown: string, now: string, paths: readonly string[] | null): boolean {
    const [[, shownBase, shownStaged = ""], [, base, staged = ""]] = [shown.split(Resources.fingerprintSeparator), now.split(Resources.fingerprintSeparator)];
    if (Object.isUndefined(shownBase) || shownBase !== base)
      return false;
    if (shownStaged === staged)
      return true;
    const [before, after] = [KeptFiles.find(shownStaged), KeptFiles.find(staged)];
    return !Object.isNull(paths) && !Object.isNull(before) && !Object.isNull(after) && before.isSameFor(paths, after);
  }

  // The files the status listed, or null when its list was cut or they are forgotten.
  public static listedIn(shown: string): IListedFiles | null {
    const [, , , listed = ""] = shown.split(Resources.fingerprintSeparator);
    const files = KeptFiles.find(listed);
    return Object.isNull(files) ? null : { entries: files.entries, truncated: false };
  }

  private static hashOf(values: readonly (string | null)[]): string {
    return createHash(Resources.digestAlgorithm).update(JSON.stringify(values)).digest(Resources.hexEncoding);
  }
}
