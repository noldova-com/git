/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { HostRepositoryList } from "@noldova/git.hosting.protocol";

export class GitCloneSearch {
  public readonly key: string;
  public readonly text: string;
  public readonly answer: HostRepositoryList | string | null;

  public constructor(key: string, text: string, answer: HostRepositoryList | string | null) {
    this.key = key;
    this.text = text;
    this.answer = answer;
  }
}
