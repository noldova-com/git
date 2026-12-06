/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { MergeEditorComponent } from "@noldova/code.editor.merge.angular";
import "@noldova/context.core";
import { WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { ConflictKind, FileState, GitConflict, GitMarkerCheck, GitOperation, OperationKind } from "@noldova/git.protocol";
import { onTestFinished } from "vitest";

import { GitConflictDetailComponent } from "../../src/app/components/git-conflict-detail/git-conflict-detail.component.ts";
import { GitConflictsComponent } from "../../src/app/components/git-conflicts/git-conflicts.component.ts";
import { GitResolving } from "../../src/app/services/git-resolving.ts";
import { Geometry } from "./geometry.fixture.ts";
import { GitFixtures } from "./git-fixtures.fixture.ts";
import { Wait } from "./wait.fixture.ts";

export class ConflictScreens {
  public readonly document: HTMLElement;
  public readonly view: HTMLElement;

  public constructor(document: HTMLElement, view: HTMLElement) {
    this.document = document;
    this.view = view;
  }
}

export class ConflictLook {
  private static readonly BASED: string =
    "<<<<<<< main\nours\n||||||| base\nconst base = 0; // a base line long enough to scroll in a narrow view\n=======\ntheirs\n>>>>>>> feature\n";

  public static color(color: string): string {
    const probe: HTMLSpanElement = document.createElement("span");
    probe.style.color = color;
    document.body.append(probe);
    const resolved: string = getComputedStyle(probe).color;
    probe.remove();
    return resolved;
  }

  public static find(root: HTMLElement, selector: string): HTMLElement {
    return root.querySelector<HTMLElement>(selector) ?? root;
  }

  public static iconMarks(button: HTMLElement): readonly (string | number | boolean | null | undefined)[] {
    const icon: Element | null = button.querySelector("[nolButtonIcon]");
    const iconBox: DOMRect = Geometry.box(icon);
    const buttonBox: DOMRect = Geometry.box(button);
    return [icon?.textContent, Geometry.rem(iconBox.width), Math.abs(iconBox.top + iconBox.height / 2 - (buttonBox.top + buttonBox.height / 2)) < 1];
  }

  public static wholeIn(root: HTMLElement, selector: string, banner: DOMRect): readonly boolean[] {
    const button: HTMLElement | null = root.querySelector<HTMLElement>(selector);
    const label: HTMLElement | null = button?.querySelector<HTMLElement>(".nol-button-label") ?? null;
    return [(label?.scrollWidth ?? 1) <= (label?.clientWidth ?? 0), Geometry.box(button).left >= banner.left && Geometry.box(button).right <= banner.right];
  }

  public static commitOf(root: HTMLElement, side: string): readonly unknown[] {
    const head: Element | null = root.querySelector(`.pane-head.${side}`);
    const commit: Element | null = head?.querySelector(".side-commit") ?? null;
    const label: DOMRect = Geometry.box(head?.querySelector(".label") ?? null);
    const commitBox: DOMRect = Geometry.box(commit);
    return [commit?.textContent?.trim() ?? "", commitBox.width > 0 && commitBox.left >= label.left - 0.5 && commitBox.right <= label.right + 0.5];
  }

  public static async renderDetailAsync(viewWidth: string): Promise<ConflictScreens> {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching,
      "git.status": GitFixtures.status([GitFixtures.entry("src/a.ts", FileState.Unmodified, FileState.Unmodified, null, ConflictKind.BothModified)], null,
        { operation: new GitOperation(OperationKind.Merge, "feature", "Merge branch 'feature'"), fingerprint: "f1" }).toJson(),
      "git.conflict": new GitConflict("src/a.ts", ConflictKind.BothModified, OperationKind.Merge, "b\n", "ours\n", "theirs\n", ConflictLook.BASED, "main", "feature", null, null,
        false, false).toJson(),
      "git.markerCheck": new GitMarkerCheck(["src/x.ts", "src/y.ts"]).toJson()
    });
    GitFixtures.setUp(context, [{ provide: WindowPartTokens.activeDocument, useValue: signal(true) }]);
    onTestFinished(() => GitResolving.opened.set(new Map()));
    const fixture: ComponentFixture<GitConflictsComponent> = TestBed.createComponent(GitConflictsComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();
    const view: ComponentFixture<GitConflictDetailComponent> = TestBed.createComponent(GitConflictDetailComponent);
    view.componentRef.setInput("instance", "selected");
    view.autoDetectChanges();
    const documentElement: HTMLElement = fixture.nativeElement;
    document.body.append(documentElement);
    const viewElement: HTMLElement = view.nativeElement;
    documentElement.style.width = "70rem";
    documentElement.style.height = "30rem";
    viewElement.style.width = viewWidth;
    viewElement.style.height = "30rem";
    await Wait.until(() => !Object.isNull(fixture.debugElement.query(By.directive(MergeEditorComponent))));
    fixture.debugElement.query(By.directive(MergeEditorComponent)).injector.get(MergeEditorComponent).nextConflict();
    await Wait.until(() => !Object.isNull(viewElement.querySelector(".base-text .nol-code-editor-line")) && !Object.isNull(viewElement.querySelector(".markers")));
    await fixture.whenStable();
    return new ConflictScreens(documentElement, viewElement);
  }
}
