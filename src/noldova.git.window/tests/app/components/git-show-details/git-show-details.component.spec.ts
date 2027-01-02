/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type ComponentFixture, TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { afterEach, describe, expect, it } from "vitest";

import { GitShowDetailsComponent } from "../../../../src/app/components/git-show-details/git-show-details.component.ts";
import type { GitCommandAsk } from "../../../../src/app/models/git-command-ask.ts";
import { GitCommandLogs } from "../../../../src/app/services/git-command-logs.ts";
import { GitShownFailure } from "../../../../src/app/services/git-shown-failure.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";

describe("GitShowDetailsComponent", () => {
  const renderAsync = async (context: FakeWindowPartContext, failure: GitShownFailure): Promise<HTMLElement> => {
    GitFixtures.setUp(context);
    const fixture: ComponentFixture<GitShowDetailsComponent> = TestBed.createComponent(GitShowDetailsComponent);
    fixture.componentRef.setInput("failure", failure);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    return fixture.nativeElement;
  };

  afterEach(() => {
    const ask: GitCommandAsk | null = GitCommandLogs.ask();
    if (!Object.isNull(ask))
      GitCommandLogs.take(ask);
  });

  it("opens the command log at the failed command", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const element: HTMLElement = await renderAsync(context, new GitShownFailure("The commit failed.", "/work/site", "c1"));
    const button: HTMLButtonElement | null = element.querySelector("button");
    button?.click();

    expect([button?.textContent?.trim(), button?.type]).toEqual(["Show details", "button"]);
    expect(context.callsOf("openView")).toEqual([["git.commands", "/work/site", "Command log: site"]]);
    expect(GitCommandLogs.ask()?.toJson()).toEqual({ folder: "/work/site", commandId: "c1" });
  });

  it.each([[new GitShownFailure("Git can't run.")], [new GitShownFailure("Git can't run.", "/work/site")]])("takes no room for a failure with nothing more to show", async failure => {
    const element: HTMLElement = await renderAsync(new FakeWindowPartContext(), failure);

    expect([element.querySelector("button"), getComputedStyle(element).display]).toEqual([null, "none"]);
  });
});
