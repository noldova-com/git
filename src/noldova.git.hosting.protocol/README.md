# @noldova/git.hosting.protocol

What every host module of Git shares: a reference to an issue or pull request on a host, the item and its checks, a reference to a CI run or a commit and what it reads as, a branch's pull request, a pull request draft, and the sign-in's account and device code.

`SignInFailure.AlreadyKept`, added with several accounts per host, says an added account signed in as an account the module already keeps; JSON from earlier versions reads the same, and a consumer's `Record` over `SignInFailure`, such as a window's failure titles, must cover it.
`HostAccountEntry.place`, added with it, names where an account signs in, for any host with more than one place, such as `dev.azure.com/fabrikam` for an Azure DevOps organization or `github.example.com` for a GitHub Enterprise server; it is written only when it isn't null, so JSON from earlier versions reads the same, and a module whose host has one place leaves it null.
`IHostEvents`, `IHostEventsListener`, `HostEventKey` and `HostEventKind` let a part that shows pull requests or checks hear about a change on a host's repository from an events service and read again at once; a repository the service doesn't cover is still read on its poll.

`ReferenceKind.Run` and `ReferenceKind.Commit`, added with CI run and commit links, are the kinds of a `HostActivityReference`, which `HostRun` and `HostCommit` read; a `HostItem` still takes only a pull request or an issue, so JSON from earlier versions reads the same, and a consumer's `Record` over `ReferenceKind` must cover the two.

A host module, such as [`@noldova/git.github`](https://github.com/noldova-com/git/tree/main/src/noldova.git.github), implements it: its runtime part reads the host into these models, and its window part shows them.
[documents/ARCHITECTURE.md](https://github.com/noldova-com/git/blob/main/documents/ARCHITECTURE.md) says how the parts talk, and the [README](https://github.com/noldova-com/git#readme) how to build and test it.
It is licensed under the [MIT License](https://github.com/noldova-com/git/blob/main/LICENSE).
