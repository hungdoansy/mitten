# Slack app setup

mitten is one Slack app, created from [`slack-app-manifest.yml`](../slack-app-manifest.yml). The
manifest carries the slash command, both message shortcuts, the events and every scope, so there is
nothing to click through by hand.

## 1. Create the app from the manifest

1. Copy `slack-app-manifest.yml` and replace `YOUR_HOST` with the host mitten is reachable on, for
   example `mitten.example.com`. Slack must reach it over HTTPS; see
   [deployment.md](deployment.md#tls).
2. If you will run the [admin console](console.md), replace `YOUR_CONSOLE_HOST` too. If not, delete
   the `redirect_urls` entry.
3. At <https://api.slack.com/apps>, choose **Create New App → From a manifest**, pick the workspace
   and paste the edited manifest.

Every Slack request (the command, shortcuts, buttons and events) goes to one path,
`https://YOUR_HOST/slack/events`.

## 2. Install it and copy two secrets

1. **Install App → Install to Workspace.**
2. Copy the **Bot User OAuth Token** (`xoxb-…`) into `SLACK_BOT_TOKEN`.
3. Under **Basic Information → App Credentials**, copy the **Signing Secret** into
   `SLACK_SIGNING_SECRET`.
4. For the console only: copy the **Client ID** and **Client Secret** from the same page into
   `SLACK_CLIENT_ID` and `SLACK_CLIENT_SECRET`.

Event Subscriptions shows the Request URL as unverified until mitten is running and reachable.
Start it, then press **Retry** there.

Optional: under **Basic Information → Display Information**, upload
[`assets/logo/app-icon.png`](../assets/logo/app-icon.png) as the **App icon** and set the
**Background color** to `#d4372d`. The manifest cannot carry an icon. Posts that go out as mitten
show it as their avatar.

## 3. Upload the two custom emoji

mitten uses two custom emoji. Upload both under **Customize workspace → Emoji → Add custom emoji**,
with exactly these names:

| Name | File | What it does |
| --- | --- | --- |
| `mitten` | [`assets/emoji/mitten.png`](../assets/emoji/mitten.png) | React with `:mitten:` on a message to track the PR links in it |
| `pr-merged` | [`assets/emoji/pr-merged.png`](../assets/emoji/pr-merged.png) | mitten adds it to the root message when the PR merges |

> `mitten.png` is mitten's logo; the logo's source is [`assets/logo/mitten.svg`](../assets/logo/mitten.svg).
> `pr-merged.png` is a placeholder. Any square image works for either; Slack scales it down.

Both are optional. Without `mitten` the reaction trigger does nothing, because nobody can react with
it; the link-with-"review" message and the **Track PRs** shortcut still work. Without `pr-merged`
the merge badge is skipped, and the thread still gets its "merged" post.

## 4. Invite mitten to channels

mitten only sees messages in channels it is a member of:

```
/invite @mitten
```

Public and private channels both work. Direct messages do not track PRs.

## Scopes, and why each is there

`apps/bot/src/services/slack/__tests__/manifest.test.ts` fails CI when the code calls a Web API method, or
listens to an event, that the manifest does not cover.

| Bot scope | Used for |
| --- | --- |
| `app_mentions:read` | `@mitten <command>` |
| `channels:history`, `groups:history` | Reading messages with PR links in public and private channels |
| `channels:read`, `groups:read` | Channel names and membership for `/mitten status`; the channels mitten is in, and the events for mitten joining or leaving a channel and a channel becoming shared, which keep the console's **Channels** page current |
| `chat:write` | Posting in threads and replying ephemerally |
| `chat:write.customize` | Posting a linked user's comments, reviews, merges and closes under their Slack name and avatar |
| `commands` | `/mitten` |
| `im:write` | The DM sent after linking an account, the approval DMs to admins, and the DM telling someone tracking was turned on for them |
| `reactions:read` | The `:mitten:` reaction trigger |
| `reactions:write` | The merged and closed badges on the root message |
| `users:read` | mitten's own identity, so it never tracks its own posts; whether someone is a guest or from another organization; a linked user's Slack name and avatar; Slack names in the console |

The app has no user scopes. Console sign-in asks for `openid` and `email` in its own flow; listed
under **User Token Scopes** they make **Install to Workspace** fail with "Invalid permissions
requested", because Slack will not grant them in the same flow as bot scopes.

**A scope or event change does nothing until the app is reinstalled.** Slack keeps serving the
token from the last install. After editing the manifest, use **Install App → Reinstall to
Workspace**. Until an app made before the channel events (`member_joined_channel`,
`member_left_channel`, `channel_shared`, `channel_unshared`) is reinstalled, mitten records a
channel the first time someone uses it there, and reads whether it is shared each time.

## Troubleshooting

- **Nothing happens in one channel.** Check that mitten is a member (`/mitten status` says so),
  and that the message is top-level, with the word "review" next to the link. See
  [pr-tracking.md](pr-tracking.md). Then check the console: mitten may be off in that channel
  (**Channels**), or the person may not be allowed to track (**Users**); either way they got one
  private note saying so.
- **Works in public channels, silent in private ones.** The private-channel event
  (`message.groups`) needs `groups:history`. Both are in the manifest; an app created by hand often
  lacks one, and Slack then delivers nothing and logs nothing.
- **mitten restarts over and over, and `/health` never answers.** If its log shows
  `invalid_auth`, Slack rejected `SLACK_BOT_TOKEN`: it is mistyped, revoked, or belongs to another
  app. Copy the **Bot User OAuth Token** again from **Install App**.
- **`dispatch_failed` or a timeout on `/mitten`.** Slack cannot reach `https://YOUR_HOST/slack/events`,
  or `SLACK_SIGNING_SECRET` is wrong (mitten answers 401).
