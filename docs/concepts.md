# Concepts

The words mitten's code and docs use with a specific meaning. A glossary, not a spec: each entry
says what the thing is and where it lives.

## Tracking

The link between one PR/MR and one Slack thread: a `PRTracking` row holding the channel, the
message that shared the link, the thread mitten posts into, and the PR's identity. A PR tracked
from two messages has two trackings and gets every event in both threads. Untracking sets its
status to `STOPPED`; the row stays.

## Thread anchor

The `thread_ts` a tracking's posts carry: the root of the thread the shared message starts, or sits
in when the shortcut was used on a reply. Never a reply's ts: Slack posts a reply to a deleted
message at the top of the channel. PRs added later to an already tracked message reuse that message's existing anchor.
Trackings made before this anchored on the "Now tracking" reply; deleting that reply moves them to
the root.

Deleting a tracked message stops its trackings without a post: on Slack's `message_deleted`, or on
the `message_changed` that turns it into a `tombstone` placeholder over its replies. As the backstop
for a deletion mitten missed, a post that comes back without a `thread_ts` stops every tracking on
that thread, and the stray post is deleted.

## Trigger

One of the three ways a link becomes a tracking: a message asking for review in a channel mitten
is in and on in, a `:mitten:` reaction on a top-level message, or the *Track PRs* message shortcut. All
three run `handleReviewMessage`.

## Participant

Someone from the git host who has posted in a thread. mitten keeps each thread's participants in a
Redis set (`thread_participants:{channel}:{root ts}`) and announces a participant's first post with
"joined the thread". The set is opened when the thread's first PR is tracked, so a thread
without one never announces; it expires after 180 days without an event.

## Provider

A git host mitten can serve — `github` or `gitlab` (`ProviderKind`). A provider is on when its
whole environment group is set; GitHub Enterprise Server and self-managed GitLab are the same
providers on a different base URL.

## Adapter

A provider's implementation of `ProviderAdapter` (`apps/bot/src/providers/types.ts`): it matches
its links in Slack text, verifies and parses its webhooks, reads a PR's title and state, and
optionally runs account-linking OAuth. The core reaches adapters only through
`providers/registry.ts`.

## PrRef

One PR or MR's identity: `kind`, `host`, `repoPath` (lowercase, may nest on GitLab), `number`
(GitHub PR number or GitLab MR iid), plus the `url` as written. Two spellings of one PR share a
`refKey`.

## PrEvent

A neutral event an adapter parses out of a webhook: `pushed`, `merged`, `closed`, `reopened`,
`reviewed` (approved, changes requested, commented, unapproved) or `commented`. An event with no
counterpart on a host never fires there.

## Delivery

One webhook as a provider sent it, identified by the provider's delivery id. A delivery parses
into zero or more `PrEvent`s, each fanned out to every tracking of its PR as one notice.

## Notice and outbox

A notice is what to say in a channel, never how Slack shows it (`Notice`,
`apps/bot/src/services/outbox/types.ts`): a git `event`, a participant `joined`, the `tracked` and
`untracked` replies, or a root-message `reaction` badge. Each channel has its own outbox, the Bull
queue `slack-channel-{id}`, whose worker (`deliverNotice`, `services/outbox/worker.ts`) renders one
notice at a time with `renderNotice` and sends it through `slackSender`. A notice is dropped, not
held, while mitten is paused or off in that channel.

## Delivered marker

The Redis key `delivered:{key}`, written after a notice posts; the key is also its Bull job id. A
git event's key is `{provider}:{deliveryId}:{channelId}:{trackingId}`, and the other notices' keys
are built beside it in `services/outbox/keys.ts`. It is what makes a retried send safe: a notice
whose marker exists is skipped. The delivery lock beside it only keeps two workers from posting at
the same moment.

## Account link

A Slack user's verified account on one provider's host (`AccountLink`), made through that host's
OAuth. It lets mitten write the user as a Slack mention in threads, tag them where a comment
@-mentions them on the host, and cc them on reviews and comments on PRs they authored; tracking
never needs one. A
user without one is offered a link once per provider (the link nudge).

## Channel on or off

Whether mitten works in a channel (`SlackChannel.enabled`, `apps/bot/src/services/channels.ts`).
Off, nothing is tracked there and its notices are dropped by the outbox worker. A channel takes the
console's default for new or shared channels when mitten joins it, and changes only when an admin
switches it or it becomes shared. *Waiting* means it started off and no admin has acted on it.

## Kind, switch and default

A person's **kind** is what Slack says they are to this workspace: a full member, a guest, or
someone from another organization (`SlackUser.kind`, read on every tracking attempt). Whether they
may track is their **switch** when an admin set one (`SlackUser.mayTrack`), otherwise the console's
**default** for their kind (`services/access.ts`). Someone who may not track can still untrack what
they started.

## Approval

A channel that starts off, or a guest or someone from another organization who is refused, waits
for an admin. Admins get one Slack DM about each (`services/approvals.ts`), and the console's
sidebar counts them.
