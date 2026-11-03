# FAQ

## A collaborator gets a 404 on "Link GitHub". Why?

Linking sends the person to `github.com/login/oauth/authorize` with the GitHub App's Client ID. A
GitHub App is private by default, so GitHub answers 404 to anyone but the account that owns it. A
collaborator invited to one repository of a personal account hits this; the owner never sees it.

Tracking is not affected: mitten reads PRs with the App's installation token for the repository's
owner, not with the poster's access, so a collaborator's pasted links still track.

**This is out of scope.** mitten targets a team with a Slack workspace and a GitHub (or GitLab)
organization, with the App installed at the organization or enterprise level. There, every member
can reach the App: install it on the organization and, if the organization has more than one, see
[More than one organization](github-app-setup.md#more-than-one-organization).

If you do need personal-account collaborators, either make the App public ("Any account" under
Advanced), or put a separate OAuth App's Client ID and secret in `GITHUB_CLIENT_ID` and
`GITHUB_CLIENT_SECRET`. The linking flow requests no scope and uses only the plain
`/login/oauth/*` endpoints, so an OAuth App works unchanged. Neither has been tested.
