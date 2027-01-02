/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { createEnvironmentInjector, EnvironmentInjector, signal, type WritableSignal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { AzureDevOpsNames } from "@noldova/git.azure-devops.protocol";
import { HostAccount, HostAccountEntry, HostAccountList, HostSignIn } from "@noldova/git.hosting.protocol";
import { describe, expect, it, onTestFinished } from "vitest";

import { AzureDevOpsAccountList } from "../../../src/app/services/azure-devops-account-list.ts";
import { SignedInDetailView } from "../../../src/app/services/signed-in-detail-view.ts";

class Shown {
  public readonly name: string;
  public readonly organization: string;

  public constructor(name: string, organization: string = "fabrikam") {
    this.name = name;
    this.organization = organization;
  }
}

describe("SignedInDetailView", () => {
  const signedIn: HostSignIn = HostSignIn.signedIn(new HostAccount("monalisa@example.com", "Mona Lisa", null, []));

  function viewOf(context: FakeWindowPartContext, chosen: WritableSignal<Shown | null>): SignedInDetailView<Shown> {
    const injector: EnvironmentInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    onTestFinished(() => injector.destroy());
    const view = new SignedInDetailView<Shown>(context, "git-azure-devops.pullRequestDetail", "selected", t => t.name, t => t.organization);
    view.follow(chosen, signal(true), injector);
    return view;
  }

  it("passes the shown choice on, withholds the one shown when the sign-in changes while it listens, and passes on the next one shown", () => {
    const context = new FakeWindowPartContext();
    const first = new Shown("first");
    const chosen: WritableSignal<Shown | null> = signal<Shown | null>(first);
    const view: SignedInDetailView<Shown> = viewOf(context, chosen);
    onTestFinished(view.listen());
    const before: Shown | null = view.choice();

    context.raiseEvent(AzureDevOpsNames.signInChangedEvent, HostSignIn.waitingInBrowser("https://login.microsoftonline.com/example").toJson());
    const waiting: Shown | null = view.choice();
    context.raiseEvent(AzureDevOpsNames.signInChangedEvent, HostSignIn.signedOut().toJson());
    const signedOut: Shown | null = view.choice();
    context.raiseEvent(AzureDevOpsNames.signInChangedEvent, signedIn.toJson());
    const signedInAgain: Shown | null = view.choice();
    const second = new Shown("second");
    chosen.set(second);

    expect([before, waiting, signedOut, signedInAgain, view.shown(), view.choice()]).toEqual([first, first, null, null, second, second]);
  });

  it("hides the choice it kept behind another document once an account of its organization signs out, whatever its pages read or do after", () => {
    const entryOf = (id: number, organization: string): HostAccountEntry =>
      new HostAccountEntry(id, HostSignIn.signedIn(new HostAccount(`account${id}@example.com`, null, null, [])), `dev.azure.com/${organization}`);
    const [lee, kim, mona, sam] = [entryOf(1, "fabrikam"), entryOf(2, "fabrikam"), entryOf(3, "fabrikam"), entryOf(4, "contoso")];
    for (const isFirstInFront of [true, false]) {
      for (const isKnown of [true, false]) {
        const context = new FakeWindowPartContext();
        AzureDevOpsAccountList.show(context, isKnown ? new HostAccountList([lee, kim, mona, sam]) : null);
        const injector: EnvironmentInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
        onTestFinished(() => injector.destroy());
        const view = new SignedInDetailView<Shown>(context, "git-azure-devops.pullRequestDetail", "selected", t => t.name, t => t.organization);
        onTestFinished(view.listen());
        const pages = [isFirstInFront, !isFirstInFront].map((t, i) => ({ choice: signal<Shown | null>(new Shown(`page ${i}`)), active: signal(t) }));
        for (const { choice, active } of pages)
          view.follow(choice, active, injector);
        const front: Shown | null = view.choice();
        for (const { active } of pages)
          active.set(false);
        const kept: Shown | null = view.choice();
        if (isKnown)
          AzureDevOpsAccountList.change(context, new HostAccountList([lee, kim, mona]));
        const afterAnother: Shown | null = view.choice();

        const hidden: (Shown | null)[] = [];
        for (const accounts of [[lee, kim], [lee], [lee, sam]]) {
          AzureDevOpsAccountList.change(context, new HostAccountList(accounts));
          hidden.push(view.choice());
          for (const { choice } of pages)
            choice.set(new Shown("read again"));
          hidden.push(view.choice());
        }
        pages[1]?.active.set(true);

        expect([front?.name, kept, afterAnother]).toEqual([isFirstInFront ? "page 0" : "page 1", front, front]);
        expect([hidden, view.choice()?.name]).toEqual([[null, null, null, null, null, null], "read again"]);
      }
    }
  });

  it("stops following the sign-in and the view's closing once its listening is withdrawn", () => {
    const context = new FakeWindowPartContext();
    const first = new Shown("first");
    const view: SignedInDetailView<Shown> = viewOf(context, signal<Shown | null>(first));
    const withdraw: () => void = view.listen();
    const following: number = context.activeCallsOf("onEvent").length;

    withdraw();
    context.raiseEvent(AzureDevOpsNames.signInChangedEvent, HostSignIn.signedOut().toJson());

    expect([following, context.activeCallsOf("onEvent"), context.activeCallsOf("onViewClosed"), view.choice()]).toEqual([1, [], [], first]);
  });
});
