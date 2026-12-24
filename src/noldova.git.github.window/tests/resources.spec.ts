/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ReferenceKind } from "@noldova/git.hosting.protocol";
import { describe, expect, it } from "vitest";

import { Resources } from "../src/resources.ts";

describe("The GitHub window part's Resources", () => {
  it("names a failed request, an unreadable event and a link that didn't open, with the reason", () => {
    expect([Resources.formatRequestFailed("git-github.readSignIn", "Error: No."), Resources.formatEventUnread("git-github.signInChanged", "Error: No."),
      Resources.formatLinkFailed("https://github.com", "Error: No.")]).toEqual(["The GitHub module's git-github.readSignIn request failed: Error: No.",
      "The GitHub module's git-github.signInChanged event couldn't be read: Error: No.", "The GitHub module couldn't open https://github.com: Error: No."]);
  });

  it("says where to enter the code before it is copied and to paste it once it is", () => {
    expect([Resources.formatHostRowCode("WDJB-MJHT", false), Resources.formatHostRowCode("WDJB-MJHT", true),
      Resources.formatCodeNote("https://github.com/login/device", "WDJB-MJHT", false)]).toEqual(["Enter WDJB-MJHT on GitHub to sign in.",
      "Paste the code WDJB-MJHT on GitHub's page; it's copied.", "Enter this code at github.com/login/device."]);
  });

  it("counts the code's time down in minutes and two-digit seconds", () => {
    expect([Resources.formatWaiting(872), Resources.formatWaiting(9), Resources.formatWaiting(0)]).toEqual(["Waiting for GitHub. The code expires in 14:32.",
      "Waiting for GitHub. The code expires in 0:09.", "Waiting for GitHub. The code expires in 0:00."]);
  });

  it("writes CSS values: a url, a light-dark pair and a fill", () => {
    expect([Resources.formatCssUrl("data:image/svg+xml,a"), Resources.formatLightDark("#8250DF", "#A371F7"), Resources.formatFill("#8250DF", 14)])
      .toEqual(["url(\"data:image/svg+xml,a\")", "light-dark(#8250DF, #A371F7)", "color-mix(in srgb, #8250DF 14%, transparent)"]);
  });

  it("places a run by its repository, branch and short commit, leaving out what the run doesn't name, and a commit by its repository and short hash", () => {
    const commit = "6dcb09b5b57875f334f61aebed695e2e4193db5e";

    expect([Resources.formatGitHubRunLocation("octocat", "hello-world", "main", commit),
      Resources.formatGitHubRunLocation("octocat", "hello-world", null, commit), Resources.formatGitHubRunLocation("octocat", "hello-world", "main", null),
      Resources.formatGitHubCommitLocation("octocat", "hello-world", commit)])
      .toEqual(["octocat/hello-world · main · 6dcb09b", "octocat/hello-world · 6dcb09b", "octocat/hello-world · main", "octocat/hello-world · 6dcb09b"]);
  });

  it("counts a run's failed and passed jobs with thousands grouped, and writes a commit's text reference as its address on the given host", () => {
    expect([Resources.formatFailedJobs(1), Resources.formatPassedJobs(2186),
      Resources.formatGitHubTextCommitAddress("octocat/hello-world@6dcb09b", "github.com"),
      Resources.formatActivityKey(ReferenceKind.Run, "octocat", "hello-world", "30433642")])
      .toEqual(["1 failed", "2,186 passed", "https://github.com/octocat/hello-world/commit/6dcb09b", "octocat/hello-world Run 30433642"]);
  });

  it("says how long ago a run started and who started it, and how long it took or runs", () => {
    const minute: number = 60_000;

    expect([0, minute, 59 * minute, 60 * minute, 47 * 60 * minute, -5].map(t => Resources.formatStarted(t, null)))
      .toEqual(["started just now", "started 1 minute ago", "started 59 minutes ago", "started 1 hour ago", "started 1 day ago", "started just now"]);
    expect([Resources.formatStarted(48 * 60 * minute, "monalisa"), Resources.formatStarted(120 * minute, "monalisa")])
      .toEqual(["started 2 days ago by monalisa", "started 2 hours ago by monalisa"]);
    expect([0, 59_999, minute, 552_000, 3_720_000, -5].map(t => Resources.formatElapsed(t))).toEqual(["0s", "59s", "1m 0s", "9m 12s", "1h 2m", "0s"]);
    expect([Resources.formatRunElapsed(552_000, true), Resources.formatRunElapsed(363_000, false)]).toEqual(["took 9m 12s", "6m 3s so far"]);
  });
});
