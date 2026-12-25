/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export const RunAction = {
  RerunFailedJobs: "RerunFailedJobs",
  RerunAllJobs: "RerunAllJobs",
  RerunJob: "RerunJob",
  Cancel: "Cancel"
} as const;

export type RunAction = (typeof RunAction)[keyof typeof RunAction];
