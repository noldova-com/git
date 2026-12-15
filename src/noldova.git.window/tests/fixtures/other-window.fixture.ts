/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { MissingPartException } from "./missing-part.exception.ts";

// Another window of the app: a document of its own that shares this one's storage, so the browser tells this one what it changes there.
export class OtherWindow {
  private readonly frame: HTMLIFrameElement = document.createElement("iframe");

  public constructor() {
    document.body.append(this.frame);
  }

  public keep(key: string, value: string): void {
    this.storage().setItem(key, value);
  }

  public clear(): void {
    this.storage().clear();
  }

  public close(): void {
    this.frame.remove();
  }

  private storage(): Storage {
    const own: Window | null = this.frame.contentWindow;
    if (Object.isNull(own))
      throw new MissingPartException("other window");
    return own.localStorage;
  }
}
