/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { DefaultTheme } from "@noldova/ui.components.angular";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import { expect } from "vitest";

// Holds the icons a component draws itself to the shared components' color and size.
export class KitIcon {
  // A size no component would have by chance, so a fixed one can't pass.
  private static readonly SIZE: string = "23px";

  // The neutral icons each selector finds have the kit's color in both modes, and its size. The appearance is reset at the end.
  // The pointer goes off the page first: an earlier test's can rest where the icon is now, and an icon in a button under it takes the text's color.
  public static async expectNeutralAsync(root: ParentNode, ...selectors: readonly string[]): Promise<void> {
    (await AppearanceFixture.parkPointerAsync()).remove();
    const icons: readonly Element[] = KitIcon.find(root, selectors);
    try {
      for (const mode of AppearanceFixture.modes) {
        AppearanceFixture.apply(DefaultTheme.theme, mode);
        const color: string = AppearanceFixture.readColor(DefaultTheme.theme, mode, "icon-color");
        expect(icons.map(KitIcon.colorOf)).toEqual(icons.map(() => color));
      }
    }
    finally {
      AppearanceFixture.reset();
    }
    KitIcon.expectSize(root, ...selectors);
  }

  // The icons each selector finds, those whose color has a meaning too, follow the kit's icon size.
  public static expectSize(root: ParentNode, ...selectors: readonly string[]): void {
    const icons: readonly Element[] = KitIcon.find(root, selectors);
    const style: CSSStyleDeclaration = document.documentElement.style;
    const before: string = style.getPropertyValue("--nol-icon");
    style.setProperty("--nol-icon", KitIcon.SIZE);
    try {
      expect(icons.map(t => getComputedStyle(t).width)).toEqual(icons.map(() => KitIcon.SIZE));
      expect(icons.filter(KitIcon.isGlyph).map(t => getComputedStyle(t).fontSize)).toEqual(icons.filter(KitIcon.isGlyph).map(() => KitIcon.SIZE));
    }
    finally {
      style.setProperty("--nol-icon", before);
    }
  }

  private static find(root: ParentNode, selectors: readonly string[]): readonly Element[] {
    return selectors.flatMap(t => {
      const found: readonly Element[] = [...root.querySelectorAll(t)];
      expect(found.length, t).toBeGreaterThan(0);
      return found;
    });
  }

  private static isGlyph(icon: Element): boolean {
    return getComputedStyle(icon).fontFamily.includes("Material Symbols");
  }

  // A drawing takes the color as its fill, and a mask as its background.
  private static colorOf(icon: Element): string {
    const style: CSSStyleDeclaration = getComputedStyle(icon);
    return icon instanceof SVGElement ? style.fill : style.maskImage === "none" ? style.color : style.backgroundColor;
  }
}
