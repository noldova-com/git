/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
// How a command shows that it began an operation: the text git writes then, and the file in the repository's folder that the operation begins with.
export class OperationStart {
  public readonly text: RegExp;
  public readonly file: string;

  public constructor(text: RegExp, file: string) {
    this.text = text;
    this.file = file;
  }
}
