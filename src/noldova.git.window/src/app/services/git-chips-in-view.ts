/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

export class GitChipsInView {
  private static readonly SELECTOR: string = "a[nol-link-reference-chip]";
  private static readonly ADDRESS: string = "href";

  public static readAsync(): Promise<readonly string[]> {
    const chips: readonly Element[] = [...document.querySelectorAll(GitChipsInView.SELECTOR)];
    if (chips.length === 0)
      return Promise.resolve([]);
    return new Promise(resolve => {
      const observer: IntersectionObserver = new IntersectionObserver(entries => {
        observer.disconnect();
        const addresses: readonly (string | null)[] = entries.filter(t => t.isIntersecting).map(t => t.target.getAttribute(GitChipsInView.ADDRESS));
        resolve([...new Set(addresses.filter(t => !Object.isNull(t)))]);
      });
      for (const chip of chips)
        observer.observe(chip);
    });
  }
}
