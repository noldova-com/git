/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { IWindowPartContext } from "@noldova/desktop.window";

import type { GitDiffTarget } from "../models/git-diff-target.ts";
import { Resources } from "../../resources.ts";
import { GitFolder } from "./git-folder.ts";

export class GitDiffDocuments {
  public static open(context: IWindowPartContext, target: GitDiffTarget): void {
    const instance: string = target.toInstance();
    if (Object.isNull(context.documentGroupOf(Resources.diffDocumentName, instance)()))
      GitFolder.expectDocument();
    context.openDocument(Resources.diffDocumentName, instance, target.title, { preview: true });
  }
}
