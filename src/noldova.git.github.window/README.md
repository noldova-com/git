# @noldova/git.github.window

The GitHub module's window part, in Angular: the sign-in page, the Git view's row with a branch's pull request and checks, and the chips and cards for links to GitHub's issues, pull requests, CI runs, commits and branches, in GitHub's labels, icons and colours.
It is compiled by Angular's compiler in partial compilation mode; Angular, Noldova Desktop's and context's packages, the interface kit and the Git module's window part are optional peers, which the app's window workspace provides.

An app reaches its API through [`@noldova/git.github`](https://github.com/noldova-com/git/tree/main/src/noldova.git.github)'s `./window` export, and the module pins it at its own version.
[documents/ARCHITECTURE.md](https://github.com/noldova-com/git/blob/main/documents/ARCHITECTURE.md) says how it is built, and the [README](https://github.com/noldova-com/git#readme) how to build and test it.
It is licensed under the [MIT License](https://github.com/noldova-com/git/blob/main/LICENSE).
