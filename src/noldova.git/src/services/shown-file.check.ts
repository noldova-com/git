/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { GitShownFile, GitStatus } from "@noldova/git.protocol";

import { FileChangedException } from "../exceptions/file-changed.exception.ts";
import { FileText } from "../models/file-text.ts";
import type { RepositoryFolders } from "../models/repository-folders.ts";
import { StatusPaths } from "../models/status-paths.ts";
import { Resources } from "../resources.ts";
import type { FileTextsReader } from "./file-texts.reader.ts";

// Lets a whole-file stage or unstage go on only while the file is the one its diff showed; a file shown as binary only has to be binary still.
export class ShownFileCheck {
  private readonly texts: FileTextsReader;
  private readonly path: string;
  private readonly staged: boolean;
  private readonly shown: GitShownFile;

  public constructor(texts: FileTextsReader, path: string, staged: boolean, shown: GitShownFile) {
    this.texts = texts;
    this.path = path;
    this.staged = staged;
    this.shown = shown;
  }

  public async requireAsync(folders: RepositoryFolders, status: GitStatus, signal?: AbortSignal): Promise<void> {
    const now = await this.texts.readAsync(folders, this.path, this.staged, signal, this.staged ? StatusPaths.originalOf(status, this.path) : null);
    // Both texts come without the file's byte order mark, so one that still starts with that character has it as a part of its text.
    const isShown = Object.isNull(this.shown.text) ? now.binary : !now.binary && FileText.withLineFeeds(now.modified) === FileText.withLineFeeds(this.shown.text);
    if (!isShown || (this.staged ? now.stagedMissing : now.missing) !== this.shown.missing)
      throw new FileChangedException(Resources.shownFileChanged);
  }
}
