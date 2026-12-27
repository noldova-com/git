/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { CodeEditorClasses } from "@noldova/code.editor.angular";

import { Resources } from "../../resources.ts";

// A still copy of a diff and of the bar above it.
export class GitDiffPicture {
  private readonly element: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly offsets: readonly ScrollToOptions[];
  private readonly endsAt: number = performance.now() + Resources.diffPictureMilliseconds;

  private constructor(element: HTMLElement, bar: HTMLElement, offsets: readonly ScrollToOptions[]) {
    this.element = element;
    this.bar = bar;
    this.offsets = offsets;
  }

  public get isOver(): boolean {
    return performance.now() >= this.endsAt;
  }

  public static of(editor: HTMLElement, bar: HTMLElement): GitDiffPicture {
    const element: HTMLElement = GitDiffPicture.copyOf(editor);
    element.prepend(...GitDiffPicture.stylesOf(editor));

    return new GitDiffPicture(element, GitDiffPicture.copyOf(bar), GitDiffPicture.scrollersOf(editor).map(t => ({ top: t.scrollTop, left: t.scrollLeft })));
  }

  // Whether each pane has lines in view, seen or still hidden until they are colored.
  public static hasLines(editor: HTMLElement): boolean {
    return GitDiffPicture.panesShow(editor, false);
  }

  public static isDrawn(editor: HTMLElement): boolean {
    return GitDiffPicture.panesShow(editor, true);
  }

  public renewed(): GitDiffPicture {
    return new GitDiffPicture(this.element, this.bar, this.offsets);
  }

  public showIn(host: HTMLElement, barHost: HTMLElement): void {
    host.replaceChildren(this.element);
    barHost.replaceChildren(this.bar);
    GitDiffPicture.scrollersOf(this.element).forEach((t, i) => t.scrollTo(this.offsets[i]));
  }

  public remove(): void {
    this.element.remove();
    this.bar.remove();
  }

  private static copyOf(shown: HTMLElement): HTMLElement {
    const copy: HTMLElement = shown.ownerDocument.createElement("div");
    for (const attribute of shown.attributes)
      copy.setAttribute(attribute.name, attribute.value);
    copy.append(...[...shown.childNodes].map(t => t.cloneNode(true)));

    return copy;
  }

  private static panesShow(editor: HTMLElement, opacityProperty: boolean): boolean {
    const scrollers: readonly Element[] = GitDiffPicture.scrollersOf(editor);

    return scrollers.length > 0
      && scrollers.every(t => [...t.querySelectorAll(`.${CodeEditorClasses.line}`)].some(u => u.checkVisibility({ opacityProperty })));
  }

  private static stylesOf(editor: HTMLElement): readonly Node[] {
    const styles: readonly HTMLStyleElement[] = [...editor.ownerDocument.head.querySelectorAll("style")];

    return styles.filter(t => {
      const component: string | undefined = Resources.componentStylePattern.exec(t.textContent)?.[1];
      const selector: string = `[_nghost-${component}]`;
      return editor.matches(selector) || !Object.isNull(editor.querySelector(selector));
    }).map(t => t.cloneNode(true));
  }

  private static scrollersOf(element: HTMLElement): readonly Element[] {
    return [...element.querySelectorAll(`.${CodeEditorClasses.scroller}`)];
  }
}
