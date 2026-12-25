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
import { GitDiffPages } from "./git-diff-pages.ts";
import { GitFolder } from "./git-folder.ts";

export class GitDiffDocuments {
  public static open(context: IWindowPartContext, target: GitDiffTarget): void {
    const instance: string = target.toInstance();
    const expected: boolean = Object.isNull(context.documentGroupOf(Resources.diffDocumentName, instance)());
    if (expected)
      GitFolder.expectDocument();
    GitDiffPages.leaveFor(instance);
    try {
      context.openDocument(Resources.diffDocumentName, instance, target.title, { preview: true });
    } catch (error) {
      if (expected)
        GitFolder.expectNoDocument();
      throw error;
    }
  }
}
