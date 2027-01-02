/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { DialogRef } from "@angular/cdk/dialog";
import { ApplicationRef } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import { GitPushDestination, GitRemote, RemoteTransport, StatusUpstream } from "@noldova/git.protocol";
import { DialogService } from "@noldova/ui.components.angular";
import { afterEach, describe, expect, it } from "vitest";

import { GitBulkPushDialogComponent } from "../../../../src/app/components/git-bulk-push-dialog/git-bulk-push-dialog.component.ts";
import { GitBulkTarget } from "../../../../src/app/models/git-bulk-target.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";

const github: GitRemote = new GitRemote("origin", "github.com", "example-owner/ui", RemoteTransport.Https);
const targetOf = (name: string, upstream: string | null, places: readonly string[] | null): GitBulkTarget =>
  new GitBulkTarget(`/work/${name}`, name, GitFixtures.status([], Object.isNull(upstream) ? null : new StatusUpstream(upstream, 1, 0, false), { remote: github }),
    Object.isNull(places) ? null : new GitPushDestination("to", undefined, places));
const opened: DialogRef<unknown, GitBulkPushDialogComponent>[] = [];

class Dialog {
  public readonly answers: boolean[] = [];
  private readonly host: HTMLElement;

  public constructor(branch: string, targets: readonly GitBulkTarget[]) {
    const dialog = TestBed.inject(DialogService).open(GitBulkPushDialogComponent, ".cancel");
    opened.push(dialog);
    dialog.componentRef?.setInput("branch", branch);
    dialog.componentRef?.setInput("targets", targets);
    dialog.componentInstance?.answered.subscribe(t => this.answers.push(t));
    const host: unknown = dialog.componentRef?.location.nativeElement;
    if (!(host instanceof HTMLElement))
      throw new Error("The dialog didn't open.");
    this.host = host;
    TestBed.inject(ApplicationRef).tick();
  }

  public texts(selector: string): readonly string[] {
    return [...this.host.querySelectorAll(selector)].map(t => (t.textContent ?? "").trim());
  }

  public click(selector: string): void {
    const button = this.host.querySelector(selector);
    if (!(button instanceof HTMLButtonElement))
      throw new Error(`The dialog has no ${selector}.`);
    button.click();
  }
}

describe("GitBulkPushDialogComponent", () => {
  afterEach(() => {
    for (const dialog of opened.splice(0))
      dialog.close();
  });

  it("titles the push for the branch and lists each repository's push with every address it goes to, not the one it fetches from", () => {
    const dialog: Dialog = new Dialog("feature/kit", [targetOf("ui", "origin/feature/kit", ["github.com/example-owner/fork"]),
      targetOf("notes", "origin/feature/kit", ["nas:2222/notes", ""]), targetOf("local", "origin/feature/kit", [])]);

    expect([dialog.texts(".nol-dialog-title"), dialog.texts("li"), dialog.texts("button[nolDialogAction]")]).toEqual([["Push feature/kit?"],
      ["ui: feature/kit to origin/feature/kit on github.com/example-owner/fork",
        "notes: feature/kit to origin/feature/kit on nas:2222/notes and an address without a host name", "local: feature/kit to origin/feature/kit"],
      ["Cancel", "Push"]]);
    expect(dialog.texts(".text")[0]).toMatch(/^Each push sends the branch to its upstream/u);
  });

  it("says a repository whose branch has no upstream is skipped", () => {
    const dialog: Dialog = new Dialog("draft", [targetOf("git", null, null)]);

    expect(dialog.texts("li")).toEqual(["git: skipped, since draft has no upstream on its remote"]);
  });

  it("says a repository whose push address couldn't be read is skipped", () => {
    const dialog: Dialog = new Dialog("main", [targetOf("git", "origin/main", null)]);

    expect(dialog.texts("li")).toEqual(["git: skipped, since the address it pushes to couldn't be read"]);
  });

  it("answers true for Push and false for Cancel", () => {
    const dialog: Dialog = new Dialog("main", [targetOf("ui", "origin/main", [])]);

    dialog.click(".push");
    dialog.click(".cancel");

    expect(dialog.answers).toEqual([true, false]);
  });
});
