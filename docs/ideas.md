# Ideas

Features that are not built. Each is worth doing only if a team asks for it.

## Daily reminder of PRs awaiting review

A scheduled post per channel listing the open PRs still waiting for a review: link, author and
title, one line each. The trackings already hold the PR identity, and `getPr` returns the title,
state and author, so the list needs a Bull repeatable job, a per-channel opt-in and a time zone
setting. Not decided: whether "waiting" means no review yet or no approval yet, and whether drafts
are listed.

## Require a PR to be sent to a channel, enforced by a check

A GitHub Action or GitLab CI job that fails a PR until it has been posted to the team's Slack
channel, so a PR cannot merge unseen. mitten would expose a lookup by PR identity (`refKey`) on a
token-protected route; the check calls it and passes only when a tracking exists in the required
channel. Not decided: how a repository names its required channel, and how mitten reports back
(commit status or check run) without granting the App write access it does not have today.
