/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import path from "node:path";

import { describe, expect, it } from "vitest";

import { IconLookReader } from "../services/icon-look-reader.ts";

describe("IconLookReader", () => {
  const root: string = path.resolve(import.meta.dirname, "../..");
  const icon: string = '<div class="notice"><span class="material-symbols-rounded mark">{{ resources.icon }}</span></div>';

  // An icon belongs here only when its color or size says something of its own, such as a state, or belongs to a larger drawing.
  const kept: readonly string[] = [
    // A check's state, whose neutral color is the muted one.
    "azure-devops-host-row .check-icon (checkIconOf(check)): color var(--nol-text-muted)",
    // An arrow in a labelled button follows its words.
    "azure-devops-pull-request (resources.moreVotesIcon): color of the text around it",
    // A state beside the title, in the title's size.
    "azure-devops-pull-request .state-icon (resources.pullRequestStateIcons[pullRequest.item.state]): font-size var(--nol-text-title)",
    // The marks on a reviewer's avatar and in a group's are part of its drawing.
    "azure-devops-pull-request-detail (icon): color var(--nol-button-text)",
    "azure-devops-pull-request-detail (icon): font-size 0.625rem",
    "azure-devops-pull-request-detail (resources.groupIcon): color of the text around it",
    "azure-devops-pull-request-detail (resources.groupIcon): font-size 0.875rem",
    // Whether a host has a feature.
    "git-accounts (has(provided, feature) ? resources.featureYesIcon : resources.featureNoIcon): color of the text around it",
    // How a command ended, and what a rebase's check found, have their color from the class of the state.
    "git-command-log .exit-icon (iconOf(command)): color of the text around it",
    "git-rebase .check-icon (check.icon): color of the text around it",
    "git-rebase .check-icon (item.check.icon): color of the text around it",
    // The states of checks and runs, whose neutral color is the muted one.
    "github-host-row .check-icon (checkIconOf(check)): color var(--nol-text-muted)",
    "github-run .failed.mark.ok (resources.checkIcons[detail.run.state]): color var(--nol-text-muted)",
    "github-run .failed.mark.ok (resources.checkIcons[each.state]): color var(--nol-text-muted)",
    "github-run .failed.mark.ok (resources.checkIcons[job.state]): color var(--nol-text-muted)",
    "github-run .failed.mark.ok (resources.checkIcons[step.state]): color var(--nol-text-muted)",
    // An arrow in a labelled button follows its words.
    "github-run-actions .more (resources.expandedIcon): color of the text around it"
  ];

  it("finds no icon that takes another color or size than the shared components', but the ones kept on purpose", async () => {
    expect(await IconLookReader.findAsync(root)).toEqual(kept);
  });

  it.each([
    ["", ["part .mark (resources.icon): color of the text around it"]],
    [".notice { color: var(--nol-text-muted); }", ["part .mark (resources.icon): color of the text around it"]],
    [".mark { color: var(--nol-icon-color); font-size: 1rem; }", ["part .mark (resources.icon): font-size 1rem"]],
    [".mark { color: var(--nol-icon-color); } .notice > .mark { color: var(--nol-text); }", ["part .mark (resources.icon): color var(--nol-text)"]],
    [".notice { & .mark { width: 0.875rem; color: var(--nol-icon-color); } }", ["part .mark (resources.icon): width 0.875rem"]],
    [".mark { color: var(--nol-icon-color); font-size: var(--nol-icon); } .mark:hover { color: var(--nol-text); }", []],
    [":host :is(.other, .notice) .mark { color: var(--nol-warning); } .other .mark { color: var(--nol-text); }", []],
    [":host > * { width: 10rem; } .notice > * { color: var(--nol-icon-color); }", []],
    [".mark { color: currentcolor; fill: var(--nol-icon-color); }", ["part .mark (resources.icon): color of the text around it"]],
    [".mark { background-color: var(--nol-icon-color); }", ["part .mark (resources.icon): color of the text around it"]],
    [".mark { color: var(--nol-icon-color); @media (forced-colors: active) { color: CanvasText; } }", []]
  ])("reads the look that a style gives an icon: %s", (css, found) => {
    expect(IconLookReader.find("part", icon, css)).toEqual(found);
  });

  it.each([
    [".failed { color: var(--nol-error); }", ["part .failed.mark (icon): color of the text around it"]],
    [".mark { color: var(--nol-icon-color); } .failed { color: var(--nol-error); }", []],
    [".mark { color: var(--nol-icon-color); } .failed { color: var(--nol-text); }", ["part .failed.mark (icon): color var(--nol-text)"]],
    [".late .mark { color: var(--nol-icon-color); }", ["part .failed.mark (icon): color of the text around it"]]
  ])("reads an icon's look with and without the classes that come and go: %s", (css, found) => {
    expect(IconLookReader.find("part", '<p [class.late]="isLate"><span class="ms mark" [class.failed]="hasFailed">{{ icon }}</span></p>', css)).toEqual(found);
  });

  it.each([
    [".octicon { fill: var(--nol-icon-color); }", []],
    [".octicon { color: var(--nol-icon-color); fill: currentcolor; }", []],
    [".octicon { fill: currentcolor; }", ["part .octicon (drawing): color of the text around it"]],
    [".octicon { color: var(--nol-icon-color); }", ["part .octicon (drawing): color of a drawing without a fill"]],
    [".octicon { fill: var(--nol-text); }", ["part .octicon (drawing): color var(--nol-text)"]]
  ])("reads a drawing's color from its fill: %s", (css, found) => {
    expect(IconLookReader.find("part", '<svg class="octicon"><path /></svg>', css)).toEqual(found);
  });

  it("leaves out a button's own icon, and an icon whose color the template binds", () => {
    expect(IconLookReader.find("part", '<button><span class="ms" nolButtonIcon>{{ icon }}</span></button>@if (item) {<span class="ms" [style.color]="color">{{ icon }}</span>}', "")).toEqual([]);
  });
});
