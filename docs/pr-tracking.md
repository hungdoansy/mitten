# Using mitten

Post a pull request or merge request link in Slack, and mitten follows it: every push, review,
comment, merge and close is posted as a reply in that message's thread.

mitten must be in the channel first (`/invite @mitten`). Public and private channels both work;
direct messages do not.

## Start tracking

Any of these, on a message that contains one or more PR or MR links:

| How | What to do |
| --- | --- |
| Ask for a review | Write **review** in a top-level message with the link, e.g. "can someone review https://github.com/acme/app/pull/12" |
| React | React to a top-level message with `:mitten:` |
| Shortcut | On any message, thread replies included, open **⋯ More actions → Track PRs** |

mitten replies in the thread with **✅ Now tracking:** and each PR's title. One message can carry
up to 10 links, from GitHub and GitLab both; each is tracked in the same thread. Past 10, mitten
sends you a private note saying how many it left out.

A link without "review" is left alone, so sharing a PR in passing does not start a thread. The
word is matched whole, in any case, and outside the links: "review https://…" and "can someone
Review this?" count; "reviewed", "preview" or a repository named `code-review` do not. Reacting to
a message that is already tracked does nothing.

If the confirmation says it **can't read** a PR, the link is still tracked, but mitten's GitHub App or
GitLab token cannot see that repository; ask whoever runs mitten. If mitten instead sends you a
private note that it **isn't set up** for a host, that provider is not configured on this
deployment; a message whose only links are on such hosts gets no confirmation.

Nothing is tracked in a channel mitten is off in (an admin turned it off, or it became shared with
another organization), or for someone tracking is off for. By default, guests and people from other organizations cannot track, and channels shared with
other organizations start off: mitten posts what its own token can read, which would show private
PRs to people outside the team. You get a private note the first time, not on every try; the App
Home tab says whether you can track. You can always stop tracking PRs you started yourself. See
[who sees what](deployment.md#who-sees-what).

## What gets posted

| On the PR | In the thread |
| --- | --- |
| New commits pushed | who pushed |
| A review: approved, changes requested, or a review comment | the verdict (✅ approved, ✏️ requested changes, 💬 reviewed), and any review text in a gray box |
| GitLab approval revoked | removed approval |
| GitLab review submitted with **Request changes** | ✏️ requested changes; the review's text follows as its own comment |
| A comment, inline or on the conversation | the comment and a **View** link; in a thread tracking several PRs the link names the PR (`View acme/app#12`). A code block starts with a `> ts` line naming its language, or `> suggestion` for a review suggestion |
| Merged | 🎉 merged, and `:pr-merged:` on the original message |
| Closed | 🔒 closed, and `:x:` on the original message |
| Reopened | 🔓 reopened, and the `:x:` comes off |

Comment and review text arrives as GitHub or GitLab markdown and is rewritten for Slack: bold,
italics, strikethrough and links come through, headings become bold lines, lists get bullets and
task lists get ☐/☑ boxes. Images, including pasted screenshots, become 🖼️ links named by their
alt text. A table becomes a code block with its columns lined up. `<details>` shows its summary and
then its content. A PR template's `<!-- -->` comments are dropped, and a link goes only to a web
or mail address.

Opening a PR posts nothing; mitten starts with what happens after you shared it. Comments, reviews
and pushes from bot accounts are skipped, but a bot's merge or close still posts.

The first time someone pushes, reviews, comments, merges or closes in a thread, mitten posts a small
**👋 @them joined the thread** line just before it. Whoever asked for the review is never
announced, and nor are bots. Only threads tracked since this feature shipped announce joins, so an
older thread does not suddenly announce everyone already in it.

## Stop tracking

- In the thread, send **`@mitten untrack`**. It stops every PR tracked in that thread.
- Or, on the original message, **⋯ More actions → Untrack PRs**.

mitten posts **🛑 Stopped tracking** in the thread. `/mitten untrack` cannot tell which thread you are
in, so it only explains these two ways.

Deleting the original message also stops it, quietly, with no post in the thread. That holds whether
Slack removes it or leaves a "This message was deleted" placeholder over its replies, and when the
whole conversation is deleted.

## Commands

Use them as `/mitten <command>` or `@mitten <command>`. Replies are visible only to you.

| Command | Does |
| --- | --- |
| `help` | Lists the commands |
| `status` | Whether mitten is in this channel, how many PRs are tracked here, which providers are on, and your account links |
| `untrack` | Inside a tracked thread, as `@mitten untrack`: stops tracking its PRs |
| `link github` / `link gitlab` | Sends you a link to connect that account |
| `unlink github` / `unlink gitlab` | Disconnects it |

mitten's **App Home** tab (click mitten in the sidebar) shows the same commands and a button per
provider to link or unlink.

## Linking your account

Without linking, mitten writes whoever pushed, reviewed, commented or merged as plain `@username`.
After you link, two things change. Your comments, reviews, merges and closes post under your
own Slack name and avatar (Slack still tags them as an app post), and your pushes show as your
Slack `@mention`. And when a comment or review @-mentions you on GitHub or GitLab, that `@you`
becomes your Slack mention in the post, in place, so Slack notifies you.
Someone who has not linked stays plain `@username`.

Whoever posted the PR link needs none of this to hear about it: every update is a reply in the
thread they started, and Slack notifies them as it does for any reply. mitten does not mention a
PR's author separately.

A mention counts only where the host would notify: not in code, not in an email address, not a
team or group (`@org/team`). mitten matches the username you had when you linked; after renaming
on the host, link again. Slack may not notify someone who is not in the channel.

Run `/mitten link github` (or `gitlab`), follow the link, and approve. mitten then shows which Slack
user the account will be linked to; check that it is you and press **Connect**, and mitten DMs you
to confirm. If the page names someone else, press **Cancel**: whoever sent you that link would
otherwise get your account. Linking an account that another Slack user had linked moves it to you.
Linking reads your username and id; mitten never acts on GitHub or GitLab as you. The first time you
share a PR from a provider you have not linked, mitten suggests it once.

Linking is only offered when the deployment has it configured for that provider.
