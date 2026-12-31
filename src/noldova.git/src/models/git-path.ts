/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { TextDecoder } from "node:util";

import "@noldova/context.core";
import type { GitPathsParams } from "@noldova/git.protocol";

import { Resources } from "../resources.ts";

export class GitPath {
  private static readonly STRICT: TextDecoder = new TextDecoder(Resources.utf8Label, { fatal: true, ignoreBOM: true });
  private static readonly LENIENT: TextDecoder = new TextDecoder(Resources.utf8Label, { ignoreBOM: true });

  public readonly text: string;
  public readonly bytes: string | undefined;

  public constructor(text: string, bytes: string | undefined) {
    this.text = text;
    this.bytes = bytes;
  }

  // The path's bytes, one character each, which tells every two paths apart and keeps the separators.
  public get raw(): string {
    return GitPath.toBytes(this.text, this.bytes).toString(Resources.latin1Encoding);
  }

  // The files a call names: by their exact bytes when it has them, or else by text, as a person or an agent writes them.
  public static namedBy(params: GitPathsParams): readonly (string | GitPath)[] {
    const bytes = params.pathBytes;

    return Object.isNull(bytes) ? params.paths : params.paths.map((path, index) => new GitPath(path, bytes[index] === "" ? undefined : bytes[index]));
  }

  // Tells every two paths apart, also ones whose texts are the same because their bytes aren't UTF-8; no path holds a NUL.
  public static keyOf(text: string, bytes: string | undefined): string {
    return Object.isUndefined(bytes) ? text : `${Resources.nulCharacter}${bytes}`;
  }

  public static toBytes(text: string, bytes: string | undefined): Buffer {
    return Object.isUndefined(bytes) ? Buffer.from(text) : Buffer.from(bytes, Resources.base64Encoding);
  }

  // The paths as git reads them from its input. Git lists a repository inside this one with a separator at its end, and takes it without.
  public static toInput(paths: readonly GitPath[]): Buffer {
    return Buffer.from(paths.map(t => `${t.raw.replace(Resources.trailingSeparatorPattern, "")}${Resources.nulCharacter}`).join(""), Resources.latin1Encoding);
  }

  public static fromBytes(path: Uint8Array): GitPath {
    try {
      return new GitPath(GitPath.STRICT.decode(path), undefined);
    } catch (error) {
      if (!(error instanceof TypeError))
        throw error;
      return new GitPath(GitPath.LENIENT.decode(path), Buffer.from(path).toString(Resources.base64Encoding));
    }
  }
}
