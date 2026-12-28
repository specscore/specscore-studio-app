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

For a repository on `github.com`, try to read it as public first, whether or not the visitor is signed in. Ask for a sign-in only when GitHub reports that the repository or version cannot be found publicly, and say that it may be private, misspelled or missing. A signed-in visitor then continues with the private path in [Project page](../project-page/README.md).

#### REQ: archive-route

`GET /app/api/archive/{owner}/{repo}?ref={ref}` returns one compressed archive of a public GitHub repository. The Worker builds the address from a fixed GitHub host and validated parts. It accepts only same-origin requests, sends no visitor headers or cookies to GitHub, refuses archives over 10 MB and stores nothing. It never runs or unpacks the contents.

#### REQ: archive-reading

The browser unpacks the archive in memory. Stop at 60 MB unpacked or 20,000 entries. Keep regular files up to 256 KB. Ignore links and any path that is absolute or contains `..`. The exact commit comes from the archive itself. Requests for the same repository and version share one download.

#### REQ: large-repositories

When the archive is too large or unavailable, show the requested Markdown file alone from GitHub's public file address and say that linked code could not be loaded.

### The page

#### REQ: linked-sources

On `spec/features/{slug}`, show each `REQ` with the blocks whose comments point to it: `specscore:implements` as code, `specscore:formalizes` as the formal model and `specscore:verifies` as tests. A block runs from its comment to the next SpecsCore comment in that file. Show its file, lines and a link to those lines on GitHub at the shown commit. Shorten long blocks, with a control to show the rest. Say when a requirement has no linked code.

#### REQ: examples-with-requirement

Show an acceptance criterion under the requirement it verifies. Use its `(verifies REQ:…)` list, or the same name when it has none. List the others under *More examples*.

#### REQ: explain-in-place

Explain in one sentence what code, a formal model and tests are for, the first time each appears. State that a proof is about the model, and that a separate comparison connects it to the code.

#### REQ: exact-version

Honour `?ref` on every public page. Show the exact commit and link to it. Links to files use that commit.

#### REQ: honest-actions

*Ask* and *Request change* open a new GitHub issue with a title and a link to this page filled in. *Edit* opens the file on GitHub. A link with `?op=` shows that action first. The Studio link row inside a specification is not repeated in the page.

#### REQ: untrusted-text

Treat everything from a repository as untrusted. Rendered Markdown passes through Angular's sanitizer. Code is shown as text. Links keep only `http`, `https` and `mailto`.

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
**Then** the page shows the Farm requirements, each beside its Starlark, Lean and Go blocks and its example, and the exact commit, without a request to GitHub's API

### AC: private-or-missing (verifies REQ:public-without-sign-in)

Scenario: a repository cannot be read publicly
**Given** a visitor who is not signed in
**When** they open a private or missing repository
**Then** the page says it may be private, misspelled or missing and offers a sign-in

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
