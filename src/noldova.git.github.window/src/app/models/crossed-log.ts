/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class CrossedLog {
  public readonly box: HTMLElement;
  public readonly text: string;

  public constructor(box: HTMLElement, text: string) {
    this.box = box;
    this.text = text;
  }

  public orderTo(other: CrossedLog): number {
    const position: number = this.box.compareDocumentPosition(other.box);
    return (position & Node.DOCUMENT_POSITION_PRECEDING) - (position & Node.DOCUMENT_POSITION_FOLLOWING);
  }
}
