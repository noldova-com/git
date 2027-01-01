/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class Resources {
  public static readonly unknownField: string = "none, since the model doesn't define it";
  public static readonly nonBlankTextExpected: string = "a text that isn't blank";
  public static readonly httpsAddressExpected: string = "an https address with no user name or password";
  public static readonly positiveExpected: string = "a whole number above zero";
  public static readonly maximumReferences: number = 500;
  public static readonly referencesExpected: string = "at most 500 references";
  public static readonly itemsExpected: string = "at most 500 items";
  public static readonly followerField: string = "follower";
  public static readonly countExpected: string = "a whole number, zero or more";
  public static readonly namedAccountExpected: string = "false while there is no account";
  public static readonly nameExpected: string = "a name of letters, digits, '.', '_' and '-', other than '.' and '..'";
  public static readonly pathExpected: string = "names of letters, digits, '.', '_', '-' and percent escapes such as '%20' but not of '/' or '\\' joined by '/', none of them '.' or '..', '%2e' counting as a dot";
  public static readonly namePattern: RegExp = /^(?!\.\.?$)[A-Za-z0-9._-]+$/;
  public static readonly pathPattern: RegExp = /^(?!(?:\.|%2[Ee]){1,2}(?:\/|$))(?:[A-Za-z0-9._-]|%(?!2[Ff]|5[Cc])[0-9A-Fa-f]{2})+(?:\/(?!(?:\.|%2[Ee]){1,2}(?:\/|$))(?:[A-Za-z0-9._-]|%(?!2[Ff]|5[Cc])[0-9A-Fa-f]{2})+)*$/;
  public static readonly commitExpected: string = "a full commit hash, 40 or 64 lowercase hexadecimal digits";
  public static readonly pullRequestStateExpected: string = "Open, Draft, Merged or Closed, the states of a pull request";
  public static readonly issueStateExpected: string = "Open, ClosedDone or ClosedNotPlanned, the states of an issue";
  public static readonly changesExpected: string = "changes exactly for a pull request";
  public static readonly pullRequestExpected: string = "a pull request";
  public static readonly checksExpected: string = "no checks, since there is no pull request";
  public static readonly approvalsExpected: string = "no approvals, since there is no pull request";
  public static readonly reviewDecisionExpected: string = "a review decision exactly for a pull request";
  public static readonly mergeStateExpected: string = "no merge state, since there is no pull request";
  public static readonly reviewsAskedExpected: string = "no reviews asked for, since there is no pull request";
  public static readonly otherBranchExpected: string = "a branch other than the head branch";
  public static readonly commitPattern: RegExp = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
  public static readonly itemKindExpected: string = "PullRequest or Issue, the kinds of an item";
  public static readonly activityKindExpected: string = "Run, Commit or Branch, the kinds of a run, commit or branch reference";
  public static readonly runIdExpected: string = "a run id, a whole number above zero of at most 20 digits";
  public static readonly runIdPattern: RegExp = /^[1-9][0-9]{0,19}$/;
  public static readonly commitIdExpected: string = "a commit hash of 7 to 40 lowercase hexadecimal digits";
  public static readonly commitIdPattern: RegExp = /^[0-9a-f]{7,40}$/;
  public static readonly branchIdExpected: string = "a branch's name as Git allows it";
  public static readonly branchIdPattern: RegExp =
    /^(?![-/])(?!@$)(?!.*(?:\.\.|\/\/|@\{))(?!(?:.*\/)?\.)(?!.*\.lock(?:\/|$))[^\p{Cc}\p{Cs} ~^:?*[\\]*[^\p{Cc}\p{Cs} ~^:?*[\\./]$/u;
  public static readonly runReferenceExpected: string = "a reference to a run";
  public static readonly commitReferenceExpected: string = "a reference to a commit";
  public static readonly branchReferenceExpected: string = "a reference to a branch";
  public static readonly shortCommitLength: number = 7;
  public static readonly avatarExpected: string = "a PNG, JPEG, GIF or WebP image of at most 64 KiB as a base64 data address";
  public static readonly avatarPattern: RegExp = /^data:image\/(?:png|jpeg|gif|webp);base64,((?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?)$/;
  public static readonly maximumAvatarLength: number = 87_384;
  public static readonly closedAtExpected: string = "a time exactly when the item is merged or closed";
  public static readonly deviceCodeExpected: string = "either a device code or an address to open in the browser, exactly while the sign-in waits for the person";
  public static readonly accountExpected: string = "an account exactly while signed in";
  public static readonly failureExpected: string = "null, since only a sign-out has a failure";
  public static readonly failureDetailExpected: string = "null, since only a failure has a detail";
  public static readonly eachOnceExpected: string = "each capability at most once";
  public static readonly voteExpected: string = "a number from -1 to 1";
  public static readonly jobField: string = "job";
  public static readonly stepField: string = "step";
  public static readonly outcomeField: string = "outcome";
  public static readonly errorLinesField: string = "errorLines";
  public static readonly logLineSeparator: string = "\n";
  public static readonly actionField: string = "action";
  public static readonly reasonField: string = "reason";
  public static readonly isChangeableField: string = "isChangeable";
  public static readonly actionJobExpected: string = "a job exactly for the action that runs one job again";
  public static readonly checkNameExpected: string = "a name for a check, none for another rule but Other";
  public static readonly rulesExpected: string = "each rule once";
  public static readonly mergeMethodsExpected: string = "ways to merge, each once, exactly when nothing blocks a merge";
  public static readonly unmetRulesExpected: string = "no rules while a merge is blocked";
  public static readonly actionCommentExpected: string = "a comment exactly for the action that requests changes";
  public static readonly actionMergeMethodExpected: string = "a way to merge exactly for the action that merges";
  public static readonly skippedRulesExpected: string = "no rules but for the action that merges";
  public static readonly maximumCommentLength: number = 65_536;
  public static readonly commentLengthExpected: string = "a comment of at most 65536 characters";
  public static readonly refusalReasonExpected: string = "null, since only a refusal has a reason";
  public static readonly logTextExpected: string = "a text exactly for a log that was read";
  public static readonly errorLinesExpected: string = "numbers of the text's lines, each once and in order";
  public static readonly jobIdPattern: RegExp = /^[A-Za-z0-9-]{1,64}$/;
  public static readonly jobIdExpected: string = "a job id, at most 64 letters, digits and '-'";
  public static readonly ranFinishedAtExpected: string = "a finish time only once it has finished, no earlier than its start";
  public static readonly isCancelledExpected: string = "false, since only what ended without a verdict can be cancelled";
  public static readonly finishedAtExpected: string = "a finish time exactly when the build has finished, no earlier than its start";
  public static readonly colorExpected: string = "a color of six hexadecimal digits";
  public static readonly colorPattern: RegExp = /^[0-9A-Fa-f]{6}$/;
  public static readonly imageExpected: string = "an SVG image of at most 65536 characters";
  public static readonly svgPattern: RegExp = /^\s*(?:<\?xml[^>]*\?>\s*)?<svg[\s>]/u;
  public static readonly maximumImageLength: number = 65_536;
  public static readonly parentExpected: string = "a parent other than the work item itself";
  public static readonly idsScopeExpected: string = "work item ids, each once, exactly for the Ids scope";
  public static readonly amountExpected: string = "a number, zero or more";
  public static readonly finiteExpected: string = "a number";
  public static readonly childrenExpected: string = "children, each once and none the work item itself";
  public static readonly changeExpected: string = "a new state, an assignment to the signed-in person, or both";
  public static readonly maximumPullRequestRows: number = 20;
  public static readonly rowsExpected: string = "at most 20 pull requests, and none while signed out";
  public static readonly hasMoreExpected: string = "more only after 20 pull requests";
  public static readonly maximumPullRequestHeads: number = 100;
  public static readonly maximumRepositoryEvents: number = 100;
  public static readonly repositoryEventsExpected: string = "at most 100 events, and none without the place they reach";
  public static readonly untilExpected: string = "a place once the repository was read, and null while signed out or without the repository";
  public static readonly maximumUntilLength: number = 100_000;
  public static readonly untilTextExpected: string = "a text of at most 100,000 characters";
  public static readonly restartedExpected: string = "a new place without events";
  public static readonly isRestartedField: string = "isRestarted";
  public static readonly restartField: string = "restart";
  public static readonly restartExpected: string = "null unless the read started over";
  public static readonly repositoryIdField: string = "repositoryId";
  public static readonly accountIdField: string = "accountId";
  public static readonly repositoryIdExpected: string = "both the repository's and the account's, and null without a place";
  public static readonly actorIdField: string = "actorId";
  public static readonly isFromForkField: string = "isFromFork";
  public static readonly fromForkExpected: string = "false for an issue";
  public static readonly maximumActors: number = 40;
  public static readonly writerIdsField: string = "writerIds";
  public static readonly writerIdsExpected: string = "at most 40 different ids, and none but of a finished check";
  public static readonly untilField: string = "until";
  public static readonly isPullRequestField: string = "isPullRequest";
  public static readonly happenedAtField: string = "happenedAt";
  public static readonly canWriteField: string = "canWrite";
  public static readonly isOwnField: string = "isOwn";
  public static readonly isOnOwnItemField: string = "isOnOwnItem";
  public static readonly pullRequestHeadsExpected: string = "at most 100 pull requests, and none while signed out or without the repository";
  public static readonly visibleWhileSignedOutExpected: string = "true while signed out";
  public static readonly pullRequestHeadsMoreExpected: string = "more only after 100 pull requests";
  public static readonly defaultBranchExpected: string = "a default branch only with pull requests";
  public static readonly maximumPullRequestBatch: number = 50;
  public static readonly pullRequestBatchExpected: string = "at most 50 pull requests and branches together";
  public static readonly batchFailureExpected: string = "a failure exactly without an answer";
  public static readonly rateLimitedUntilExpected: string = "a time exactly for a used-up rate limit";
  public static readonly maximumReviewRequestRows: number = 100;
  public static readonly reviewRequestRowsExpected: string = "at most 100 review requests, and none while signed out";
  public static readonly reviewRequestsMoreExpected: string = "more only while signed in";
  public static readonly maximumRepositoryRows: number = 300;
  public static readonly repositoryRowsExpected: string = "at most 300 repositories, and none while signed out";
  public static readonly repositoriesMoreExpected: string = "more only while signed in";
  public static readonly maximumPullRequestCommits: number = 250;
  public static readonly pullRequestCommitsExpected: string = "at most 250 commits";
  public static readonly pullRequestCommitsMoreExpected: string = "more only after 250 commits";
  public static readonly maximumPullRequestCommitIds: number = 100;
  public static readonly pullRequestCommitIdsExpected: string = "at most 100 commits, and none while they aren't known";
  public static readonly originalPathExpected: string = "none while the repository isn't known";
  public static readonly maximumPullRequestUpdates: number = 100;
  public static readonly pullRequestUpdatesExpected: string = "at most 100 updates";
  public static readonly pullRequestUpdatesMoreExpected: string = "more only after 100 updates";
  public static readonly maximumPullRequestFiles: number = 5000;
  public static readonly pullRequestFilesExpected: string = "at most 5000 files";
  public static readonly pullRequestFilesCommitExpected: string = "a head commit for a common commit, files or more";
  public static readonly previousPathExpected: string = "a previous path for a moved file only";
  public static readonly maximumPullRequestConflicts: number = 100;
  public static readonly pullRequestConflictsExpected: string = "at most 100 conflicts";
  public static readonly pullRequestConflictsMoreExpected: string = "more only after 100 conflicts";
  public static readonly filesField: string = "files";
  public static readonly pathsField: string = "paths";
  public static readonly previousPathField: string = "previousPath";
  public static readonly maximumCommitComments: number = 100;
  public static readonly commitCommentsExpected: string = "at most 100 comments";
  public static readonly commitCommentsCappedExpected: string = "capped only with comments";
  public static readonly commitCommentsUrlExpected: string = "a page exactly when there are comments";
  public static readonly countsExpected: string = "zero counts when the host doesn't count them";
  public static readonly accountIdsExpected: string = "accounts with each id once";
  public static readonly placeExpected: string = "a lowercase host name, with its port or a path if it has one, and no scheme, user name or trailing '/'";
  public static readonly placePattern: RegExp = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*(?::[0-9]+)?(?:\/[a-z0-9._-]+)*$/;
  public static readonly commentParentExpected: string = "a parent other than the comment itself";
  public static readonly lineExpected: string = "a line only on a thread that names a file";
  public static readonly commentsExpected: string = "at least one comment";

  public static readonly stateField: string = "state";
  public static readonly deviceCodeField: string = "deviceCode";
  public static readonly addressField: string = "address";
  public static readonly accountField: string = "account";
  public static readonly isNamedByRemoteField: string = "isNamedByRemote";
  public static readonly folderField: string = "folder";
  public static readonly remoteField: string = "remote";
  public static readonly accountsField: string = "accounts";
  public static readonly signInField: string = "signIn";
  public static readonly placeField: string = "place";
  public static readonly failureField: string = "failure";
  public static readonly failureDetailField: string = "failureDetail";
  public static readonly notKeptField: string = "notKept";
  public static readonly userCodeField: string = "userCode";
  public static readonly verificationUriField: string = "verificationUri";
  public static readonly expiresAtField: string = "expiresAt";
  public static readonly loginField: string = "login";
  public static readonly nameField: string = "name";
  public static readonly avatarField: string = "avatar";
  public static readonly scopesField: string = "scopes";
  public static readonly httpsProtocol: string = "https:";
  public static readonly hostField: string = "host";
  public static readonly ownerField: string = "owner";
  public static readonly repositoryField: string = "repository";
  public static readonly numberField: string = "number";
  public static readonly referenceField: string = "reference";
  public static readonly kindField: string = "kind";
  public static readonly titleField: string = "title";
  public static readonly urlField: string = "url";
  public static readonly authorField: string = "author";
  public static readonly createdAtField: string = "createdAt";
  public static readonly closedAtField: string = "closedAt";
  public static readonly commentsField: string = "comments";
  public static readonly countField: string = "count";
  public static readonly isCappedField: string = "isCapped";
  public static readonly changesField: string = "changes";
  public static readonly additionsField: string = "additions";
  public static readonly deletionsField: string = "deletions";
  public static readonly changedFilesField: string = "changedFiles";
  public static readonly headBranchField: string = "headBranch";
  public static readonly baseBranchField: string = "baseBranch";
  public static readonly headCommitField: string = "headCommit";
  public static readonly isCountedField: string = "isCounted";
  public static readonly pathField: string = "path";
  public static readonly originalPathField: string = "originalPath";
  public static readonly pageField: string = "page";
  public static readonly referencesField: string = "references";
  public static readonly isOpenedField: string = "isOpened";
  public static readonly answerField: string = "answer";
  public static readonly rateLimitedUntilField: string = "rateLimitedUntil";
  public static readonly branchField: string = "branch";
  public static readonly emailField: string = "email";
  public static readonly commitField: string = "commit";
  public static readonly commitIdField: string = "commitId";
  public static readonly reviewBlockField: string = "reviewBlock";
  public static readonly mergeBlockField: string = "mergeBlock";
  public static readonly mergeMethodsField: string = "mergeMethods";
  public static readonly mergeMethodField: string = "mergeMethod";
  public static readonly unmetRulesField: string = "unmetRules";
  public static readonly skippedRulesField: string = "skippedRules";
  public static readonly canSkipRulesField: string = "canSkipRules";
  public static readonly canCloseField: string = "canClose";
  public static readonly ownReviewIdField: string = "ownReviewId";
  public static readonly accountLoginField: string = "accountLogin";
  public static readonly accountNameExpected: string = "both the account's id and its login, or neither";
  public static readonly commentField: string = "comment";
  public static readonly pullRequestField: string = "pullRequest";
  public static readonly checksField: string = "checks";
  public static readonly reviewDecisionField: string = "reviewDecision";
  public static readonly mergeStateField: string = "mergeState";
  public static readonly reviewsAskedField: string = "reviewsAsked";
  public static readonly bodyField: string = "body";
  public static readonly isDraftField: string = "isDraft";
  public static readonly isPrivateField: string = "isPrivate";
  public static readonly pushedAtField: string = "pushedAt";
  public static readonly isForkField: string = "isFork";
  public static readonly isFreshField: string = "isFresh";
  public static readonly isQuietField: string = "isQuiet";
  public static readonly textField: string = "text";
  public static readonly capabilitiesField: string = "capabilities";
  public static readonly personField: string = "person";
  public static readonly voteField: string = "vote";
  public static readonly voteLabelField: string = "voteLabel";
  public static readonly isRequiredField: string = "isRequired";
  public static readonly isBlockingField: string = "isBlocking";
  public static readonly startedAtField: string = "startedAt";
  public static readonly finishedAtField: string = "finishedAt";
  public static readonly buildNumberField: string = "buildNumber";
  public static readonly itemField: string = "item";
  public static readonly reviewersField: string = "reviewers";
  public static readonly policiesField: string = "policies";
  public static readonly buildsField: string = "builds";
  public static readonly isAutoCompleteField: string = "isAutoComplete";
  public static readonly descriptionField: string = "description";
  public static readonly commitCountField: string = "commitCount";
  public static readonly workItemsField: string = "workItems";
  public static readonly autoCompleteMergeTypeField: string = "autoCompleteMergeType";
  public static readonly hasConflictsField: string = "hasConflicts";
  public static readonly runField: string = "run";
  public static readonly jobsField: string = "jobs";
  public static readonly stepsField: string = "steps";
  public static readonly attemptField: string = "attempt";
  public static readonly eventField: string = "event";
  public static readonly isCancelledField: string = "isCancelled";
  public static readonly colorField: string = "color";
  public static readonly iconField: string = "icon";
  public static readonly imageField: string = "image";
  public static readonly organizationField: string = "organization";
  public static readonly projectField: string = "project";
  public static readonly idField: string = "id";
  public static readonly typeField: string = "type";
  public static readonly categoryField: string = "category";
  public static readonly assigneeField: string = "assignee";
  public static readonly iterationField: string = "iteration";
  public static readonly areaField: string = "area";
  public static readonly parentField: string = "parent";
  public static readonly changedAtField: string = "changedAt";
  public static readonly scopeField: string = "scope";
  public static readonly idsField: string = "ids";
  public static readonly isKnownField: string = "isKnown";
  public static readonly pointsField: string = "points";
  public static readonly remainingField: string = "remaining";
  public static readonly completedField: string = "completed";
  public static readonly orderField: string = "order";
  public static readonly acceptanceField: string = "acceptance";
  public static readonly childrenField: string = "children";
  public static readonly pullRequestsField: string = "pullRequests";
  public static readonly commitsField: string = "commits";
  public static readonly branchesField: string = "branches";
  public static readonly isWaitingField: string = "isWaiting";
  public static readonly assignToMeField: string = "assignToMe";
  public static readonly approvalsField: string = "approvals";
  public static readonly passedField: string = "passed";
  public static readonly failedField: string = "failed";
  public static readonly failingField: string = "failing";
  public static readonly pendingField: string = "pending";
  public static readonly defaultBranchField: string = "defaultBranch";
  public static readonly rowsField: string = "rows";
  public static readonly hasMoreField: string = "hasMore";
  public static readonly threadsField: string = "threads";
  public static readonly subjectField: string = "subject";
  public static readonly authoredAtField: string = "authoredAt";
  public static readonly sourceCommitField: string = "sourceCommit";
  public static readonly commonCommitField: string = "commonCommit";
  public static readonly updatesField: string = "updates";
  public static readonly isSignedInField: string = "isSignedIn";
  public static readonly itemsField: string = "items";
  public static readonly isVisibleField: string = "isVisible";
  public static readonly isTruncatedField: string = "isTruncated";
  public static readonly lineField: string = "line";
  public static readonly publishedAtField: string = "publishedAt";


  public static formatInvalidField(field: string, expectation: string): string {
    return `The field ${field} is invalid: expected ${expectation}.`;
  }

  public static formatInvalidArgument(parameterName: string, expectation: string): string {
    return `The argument ${parameterName} is invalid: expected ${expectation}.`;
  }

  public static formatMemberExpected(members: readonly string[]): string {
    return `one of ${members.join(", ")}`;
  }

  public static formatMemberName(moduleId: string, member: string): string {
    return `${moduleId}.${member}`;
  }

  public static formatReference(owner: string, repository: string, number: number): string {
    return `${owner}/${repository}#${number}`;
  }

  public static formatRunReference(owner: string, repository: string, id: string): string {
    return `${owner}/${repository} run ${id}`;
  }

  public static formatCommitReference(owner: string, repository: string, commit: string): string {
    return `${owner}/${repository}@${commit}`;
  }

  public static formatBranchReference(owner: string, repository: string, branch: string): string {
    return `${owner}/${repository}:${branch}`;
  }
}
