/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Component } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import type {} from "@vitest/browser-playwright";
import { describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";

import { GitKeyboardRowDirective } from "../../../../src/app/components/git-file-group/git-keyboard-row.directive.ts";
import { GitFileRows } from "../../../fixtures/git-file-rows.fixture.ts";
import { RowFocusStep } from "../../../fixtures/row-focus-step.fixture.ts";

@Component({
  imports: [GitKeyboardRowDirective],
  template: `<button type="button" class="before">Before</button>
    <div class="row" nolGitKeyboardRow>
      <button type="button" class="name">Name</button>
      <span class="actions"><button type="button" class="action">Action</button></span>
    </div>
    <button type="button" class="after">After</button>`
})
class HostComponent {
}

describe("GitKeyboardRowDirective", () => {
  it("marks its row while the keyboard focuses the row's own button, and not for its action, after the row, or for a mouse or script focus", async () => {
    const fixture: ComponentFixture<HostComponent> = TestBed.createComponent(HostComponent);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    document.body.append(element);
    const row: HTMLElement = GitFileRows.partOf(element, ".row");
    const name: HTMLElement = GitFileRows.partOf(element, ".name");
    const marked: RowFocusStep[] = [];

    GitFileRows.partOf(element, ".before").focus();
    await userEvent.keyboard("{Tab}");
    await fixture.whenStable();
    marked.push(new RowFocusStep(document.activeElement === name, row.classList.contains("keyboard-focused")));
    await userEvent.keyboard("{Tab}");
    await fixture.whenStable();
    marked.push(new RowFocusStep(document.activeElement === GitFileRows.partOf(element, ".action"), row.classList.contains("keyboard-focused")));
    await userEvent.keyboard("{Tab}");
    await fixture.whenStable();
    marked.push(new RowFocusStep(document.activeElement === GitFileRows.partOf(element, ".after"), row.classList.contains("keyboard-focused")));
    await page.elementLocator(name).click();
    await fixture.whenStable();
    marked.push(new RowFocusStep(document.activeElement === name, row.classList.contains("keyboard-focused")));
    name.blur();
    await fixture.whenStable();
    name.focus();
    await fixture.whenStable();
    marked.push(new RowFocusStep(document.activeElement === name, row.classList.contains("keyboard-focused")));

    expect(marked).toEqual([new RowFocusStep(true, true), new RowFocusStep(true, false), new RowFocusStep(true, false), new RowFocusStep(true, false), new RowFocusStep(true, false)]);
  });

  it("stops following its row's focus once it's destroyed", async () => {
    const fixture: ComponentFixture<HostComponent> = TestBed.createComponent(HostComponent);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const row: HTMLElement = GitFileRows.partOf(element, ".row");
    const before: HTMLElement = GitFileRows.partOf(element, ".before");

    fixture.destroy();
    document.body.append(before, row);
    try {
      before.focus();
      await userEvent.keyboard("{Tab}");
      const focused: boolean = document.activeElement === GitFileRows.partOf(row, ".name");
      const classes: readonly string[] = [...row.classList];

      expect([focused, classes]).toEqual([true, ["row"]]);
    } finally {
      before.remove();
      row.remove();
    }
  });
});
