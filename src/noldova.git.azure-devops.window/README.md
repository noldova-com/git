# @noldova/git.azure-devops.window

The Azure DevOps module's window part, in Angular: the accounts on Git's Accounts and hosts page, a card for each, which sign in to Azure DevOps with a Microsoft account or a personal access token, show the account, sign out and add another; the Git view's row with a branch's pull request, its builds and policies, and the account it is read with, which the person can switch; the pull request page; My work items; and reference chips for work items, `#N` and `AB#N` in a commit's message among them.
It is compiled by Angular's compiler in partial compilation mode; Angular, Noldova Desktop's and context's packages, the interface kit and the Git module's window part are optional peers, which the app's window workspace provides.

An app reaches its API through [`@noldova/git.azure-devops`](https://github.com/noldova-com/git/tree/main/src/noldova.git.azure-devops)'s `./window` export, and the module pins it at its own version.
[documents/ARCHITECTURE.md](https://github.com/noldova-com/git/blob/main/documents/ARCHITECTURE.md) says how it is built, and the [README](https://github.com/noldova-com/git#readme) how to build and test it.
It is licensed under the [MIT License](https://github.com/noldova-com/git/blob/main/LICENSE).
