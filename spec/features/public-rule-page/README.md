---
format: https://specscore.org/feature-specification
status: Draft
---

# Feature: Public rule page

> [SpecsCore.**Studio**](https://specscore.studio): | [Explore](https://specscore.studio/app/github.com/specscore/specscore-studio-app/spec/features/public-rule-page?op=explore) | [Edit](https://specscore.studio/app/github.com/specscore/specscore-studio-app/spec/features/public-rule-page?op=edit) | [Ask question](https://specscore.studio/app/github.com/specscore/specscore-studio-app/spec/features/public-rule-page?op=ask) | [Request change](https://specscore.studio/app/github.com/specscore/specscore-studio-app/spec/features/public-rule-page?op=request-change) |
**Status:** Draft
**Source Ideas:** —

## Summary

Show one public specification to anyone, with each requirement beside the code, formal model and tests that belong to it.

## Problem

A player opens a shared game rule and wants to know how it works. GitHub shows its specification, code and proof as three separate files. Studio asks the player to sign in before it shows anything, ignores the version in the link, and gives the same page for Explore, Edit, Ask and Request change.

## Behavior

### Reading public repositories

#### REQ: public-without-sign-in

For a repository on `github.com`, try to read it as public first, whether or not the visitor is signed in. Ask for a sign-in only when GitHub reports that the repository or version cannot be found publicly, and say that it may be private, misspelled or missing. A visitor signed in with GitHub then continues with the private path in [Project page](../project-page/README.md). An account without a GitHub credential is asked to connect one. When GitHub does not show the content to that credential, say that the account may lack access.

#### REQ: private-stays-private

A GitHub credential belongs to the account it was given to and is not used for another account, also when the account changes in another tab. Private content belongs to the credential that read it. Remove it from the page, the sidebar and memory when that credential changes or ends, and ignore answers that arrive later.

#### REQ: github-only

Read only `github.com`. For another allowed forge, say so and link to the project there. Never show the GitHub project with the same name.

#### REQ: archive-route

`GET /app/api/archive/{owner}/{repo}?ref={ref}` returns one compressed archive of a public GitHub repository. The Worker builds the address from a fixed GitHub host and validated parts. It accepts only requests that the browser marks as same-origin, allows 60 a minute for each address, sends no visitor headers or cookies to GitHub, refuses archives over 10 MB, gives up after 20 seconds and stores nothing. It never runs or unpacks the contents.

#### REQ: archive-reading

The browser unpacks the archive in memory. Stop at 60 MB unpacked or 20,000 entries. Refuse an archive that is damaged or cut short. Keep regular text files up to 256 KB. Ignore links and any path that is absolute or contains `..`. Keep at most four recent archives in memory, for five minutes. The exact commit comes from the archive itself. Requests for the same repository and version share one download.

#### REQ: large-repositories

When the archive is too large or unavailable, show the requested file alone, up to 1 MB, from GitHub's public file address. Say that linked code and the exact version are not shown.

### The page

#### REQ: linked-sources

On `spec/features/{slug}`, show each `REQ` with the blocks whose comments point to it: `specscore:implements` as code, `specscore:formalizes` as the formal model and `specscore:verifies` as tests. A block runs from its comment to the next SpecsCore comment in that file. Show its file, lines and a link to those lines on GitHub at the shown commit. Shorten long blocks, with a control to show the rest. Show at most 40 blocks of each kind for one requirement. Say when a requirement has no linked code, even if it has a model or tests.

#### REQ: three-columns

Show each requirement beside its code, in two columns. When a formal model is linked, offer a *Show the proof* button that adds the model as a third column for that requirement, and hides it again. Keep proofs closed at first. Say in the open column that the proof is about the model and that Studio does not run it.

Name a column after its language when it has only one, such as Lean or Starlark. Show real line numbers. On a middle-sized screen put the open proof below the other two. On a small one put all parts below each other: the specification, the code, then the proof.

Match whole requirements only. A row says that its parts are linked, not that single lines or steps correspond. Nothing could check such smaller matches.

#### REQ: examples-with-requirement

Show an acceptance criterion under the requirement it verifies. Use its `(verifies REQ:…)` list or its **Requirements:** line, or the same name when it has neither. List the others, and examples of another feature's requirements, under *More examples*.

#### REQ: explain-in-place

Explain in one sentence what code, a formal model and tests are for, where each appears. State that a proof is about the model and not about the code itself.

#### REQ: exact-version

Honour `?ref` on every public page and keep it in sidebar links. Show the exact commit and link to it. Links to files use that commit. Refuse a version name that Git does not allow.

#### REQ: honest-actions

*Ask* and *Request change* open a new GitHub issue with a title and a link to this page at the shown commit. *Edit* opens the newest file on GitHub. A page fixed to a version offers *View on GitHub* instead. A link with `?op=` shows that action first. The Studio link row inside a specification is not repeated in the page.

#### REQ: untrusted-text

Treat everything from a repository as untrusted. Rendered Markdown passes through Angular's sanitizer. Code is shown as text. One rule covers links written as Markdown and as HTML. They keep only `http`, `https` and `mailto`, and relative links stay inside the repository at the shown commit.

#### REQ: small-screens

At 320 CSS pixels the page has no sideways scrolling. Long code lines scroll inside their own block.

## Dependencies

- studio-url-scheme
- project-page

## Acceptance Criteria

### AC: farm-signed-out (verifies REQ:public-without-sign-in, REQ:linked-sources, REQ:examples-with-requirement, REQ:exact-version)

Scenario: a player reads the Farm rule without an account
**Given** a visitor who is not signed in
**When** they open `/app/github.com/sneat-games/hextlers-ext-farm/spec/features/farm`
**Then** the page shows the Farm requirements, each beside its Starlark and with its example, and the exact commit, without a request to GitHub's API
**And** they can open the Lean proof and the Go tests of each requirement

### AC: three-columns (verifies REQ:three-columns)

Scenario: a visitor opens a proof
**Given** a requirement with linked Lean and Starlark
**When** its page opens at 1600 pixels
**Then** the specification and the Starlark stand beside each other and no Lean is shown
**When** the visitor presses *Show the proof*
**Then** the Lean model stands beside them as a third column, and pressing again hides it
**And** at 320 pixels the open parts stand below each other without sideways scrolling

### AC: private-or-missing (verifies REQ:public-without-sign-in)

Scenario: a repository cannot be read publicly
**Given** a visitor who is not signed in
**When** they open a private or missing repository
**Then** the page says it may be private, misspelled or missing and offers a sign-in

### AC: account-switch (verifies REQ:private-stays-private)

Scenario: another person signs in on the same tab
**Given** a private page opened by one visitor
**When** they sign out, or another visitor signs in, before or after a slow answer arrives
**Then** none of the first visitor's content is shown

### AC: other-forge (verifies REQ:github-only)

Scenario: a GitLab project has the same name as a GitHub one
**Given** a `gitlab.com` address
**When** it opens
**Then** the page links to GitLab and requests nothing from GitHub

### AC: pinned (verifies REQ:exact-version)

Scenario: a link fixes a version
**Given** a link with `?ref=` set to an earlier commit
**When** it opens
**Then** the specification, code and commit shown are from that commit

### AC: archive-guards (verifies REQ:archive-route, REQ:archive-reading)

Scenario: the archive route and reader refuse unsafe input
**Given** another site as the source, another method, an invalid owner, repository or version, an oversized archive, a link entry or a path containing `..`
**When** the request or entry is processed
**Then** it is refused or ignored, and no other host is contacted

### AC: too-large (verifies REQ:large-repositories)

Scenario: the repository is too large to download
**Given** an archive over the limit
**When** the page opens
**Then** it shows the specification and says that linked code could not be loaded

### AC: hostile-text (verifies REQ:untrusted-text)

Scenario: a specification contains script, event attributes and a `javascript:` link
**Given** that specification
**When** it is rendered
**Then** nothing runs and the link has no script address

### AC: actions (verifies REQ:honest-actions)

Scenario: a link asks for a Studio operation
**Given** links with `?op=edit`, `?op=ask` and `?op=request-change`
**When** each opens
**Then** the matching action is shown first and leads to the file or a new issue for that repository

### AC: phone (verifies REQ:small-screens)

Scenario: the Farm page on a narrow phone
**Given** a 320 pixel wide screen
**When** the Farm page has loaded
**Then** the document is not wider than the screen

## Open Questions

- Add a **Play** button for Hextlers extensions once their shared play links exist.
- Should the page show the result of the repository's latest checks?

---
*This document follows the https://specscore.org/feature-specification*
