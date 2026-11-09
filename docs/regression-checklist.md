# Regression checklist

Every user-facing feature, as a step to try and what should happen. Run it before a release, or
after a change to the area. Use a test workspace, a test repository, and a channel mitten is in and on in;
where a step names a provider, repeat it on GitLab when the deployment has both.

**When a feature ships, add its rows here in the same pull request.** The behavior behind each
row is described in [pr-tracking.md](pr-tracking.md) and [console.md](console.md).

## Start tracking

- [ ] Post "can someone review <PR link>" → thread reply **✅ Now tracking:** with the PR title.
- [ ] Post a PR link without the word review → nothing.
- [ ] "please preview <link>", "reviewed <link>", or a repo named `code-review` → nothing.
- [ ] One message with a GitHub and a GitLab link → both tracked in one thread.
- [ ] One message with 12 PR links → 10 tracked; private note says 2 were left out.
- [ ] React `:mitten:` to a top-level message with a link → tracked.
- [ ] React `:mitten:` to an already-tracked message → nothing more.
- [ ] Track, untrack, then track the same message again → a second **✅ Now tracking**, not silence.
- [ ] **⋯ More actions → Track PRs** on a thread reply with a link → tracked.
- [ ] Link to a repo the App cannot see → tracked, confirmation says it **can't read** the PR.
- [ ] A guest posts "review <link>" (or reacts, or uses the shortcut) → nothing tracked; one private note "A mitten admin has turned off tracking for you."; a second try → no note.
- [ ] That guest appears first on **Users**, marked refused; each console admin who signed in gets one DM linking to them.
- [ ] Turn the guest on in the console → they get a DM "A mitten admin turned on tracking for you. Paste a PR link to start."; their next link is tracked.
- [ ] Turn a full member off → their link is not tracked, one private note; App Home says tracking is off for them.
- [ ] A person tracking is off for runs `@mitten untrack` in a thread they started → stopped; in someone else's → "You can only stop PRs you started."
- [ ] Link on a host this deployment has no provider for → private **isn't set up** note, no thread reply.
- [ ] First PR from a provider you have not linked → one suggestion to link; not on the next.

## What gets posted

- [ ] GitLab: replay a captured Note Hook delivery with its body edited (curl with the real secret) → GitLab's own copy of the note posts, not the edited body.
- [ ] GitLab: close an MR and reopen it within seconds → both "closed" and "reopened" post.
- [ ] Push commits → who pushed.
- [ ] Approve → ✅ approved; request changes → ✏️; review with only comments → 💬, review text in a gray box.
- [ ] GitLab: revoke an approval → removed approval.
- [ ] GitLab: approve an MR that needs one approval (GitLab sends `approved`, not `approval`) → ✅ approved.
- [ ] GitLab: submit a review with **Request changes** → ✏️ requested changes, then the review's text as a comment. Requesting changes again without another state in between posts only the comment.
- [ ] Conversation comment and inline comment → comment text and a **View** link.
- [ ] In a thread tracking several PRs → the link reads `View owner/repo#N`.
- [ ] Merge → 🎉 merged, `:pr-merged:` on the original message.
- [ ] Merge right after a burst of comments → the 🎉 post lands after the comments, and `:pr-merged:` appears only after the 🎉 post.
- [ ] Close → 🔒 closed, `:x:` on the original message; reopen → 🔓 reopened, `:x:` removed.
- [ ] Opening a new PR → nothing.
- [ ] A bot account comments or pushes → nothing; a bot merges or closes → posted.
- [ ] The same webhook redelivered (GitHub: **Recent Deliveries → Redeliver**) → no second post.

### Markdown in comments and reviews

- [ ] Bold, italics, strikethrough, links → rendered in Slack.
- [ ] Heading → bold line; list → bullets; task list → ☐/☑.
- [ ] Code block with a language → starts with a `> ts` line; a review suggestion → `> suggestion`.
- [ ] Pasted screenshot or image → 🖼️ link named by its alt text.
- [ ] Table → code block with aligned columns.
- [ ] `<details>` → summary, then content. PR template `<!-- -->` comments → dropped.

## Joins

- [ ] Someone new pushes, reviews or comments in a thread → **👋 @them joined the thread** just before their post.
- [ ] Their second post → no join line.
- [ ] Whoever asked for the review, or a bot → never announced.

## Linking

- [ ] `/mitten link github` → link, approve → page names your Slack user → **Connect** → confirmation DM.
- [ ] Open someone else's link URL and approve → page names *their* Slack user → **Cancel** → nothing linked.
- [ ] Link a GitHub account another Slack user had linked → linked to you; gone from them.
- [ ] After linking, your comment or review → posts under your Slack name and avatar.
- [ ] After linking, your push → shows your Slack `@mention`.
- [ ] `/mitten unlink github` → disconnected; your posts go back to plain `@username`.
- [ ] App Home tab → commands and a link/unlink button per provider.

### Mention tagging

- [ ] Comment `@<your username> please check` → `@you` becomes your Slack mention, in place, and Slack notifies you.
- [ ] Same in a review body and an inline review comment → tagged.
- [ ] GitLab note `@<your username>` → tagged; `@jane.doe.` at a sentence end tags `jane.doe`.
- [ ] Mention inside a code block or `` `inline code` `` → stays plain text.
- [ ] Email address `you@example.com` or a team `@org/team` → stays plain text.
- [ ] Mention of an unlinked user → stays plain `@username`.
- [ ] Different case, `@HungDoanSy` → still tagged.
- [ ] Longer name that starts with yours, `@<username>x` → not tagged.

## Stop tracking

- [ ] `@mitten untrack` in the thread → **🛑 Stopped tracking**; later PR activity posts nothing.
- [ ] **⋯ More actions → Untrack PRs** on the original message → same.
- [ ] `/mitten untrack` → explains the two ways above, stops nothing.
- [ ] Delete the original message → tracking stops quietly, no post.
- [ ] Delete the whole thread → tracking stops.

## Commands

- [ ] `/mitten help` and `@mitten help` → command list, visible only to you.
- [ ] `/mitten status` → in-channel or not, tracked count, providers on, your links.

## Admin console

- [ ] Sign in with Slack using an email on `CONSOLE_ADMIN_EMAILS` → in; any other → not authorized.
- [ ] Open the console with no session → sign-in page with a **Sign in with Slack** button, not Slack straight away.
- [ ] Sign out → sign-in page says you are signed out; signing in again works.
- [ ] Sign in with a Slack account not on the admin list → sign-in page explains it.
- [ ] Favicon in the tab is the mitten tile, on the console and the landing page.
- [ ] Light, dark and system themes; the sidebar collapses to a drawer on a phone width.
- [ ] Light theme stays light with Chrome's Auto Dark Mode or the Dark Reader extension on.
- [ ] **Overview** → health, counts, recent posts.
- [ ] **Health** → Bot, Postgres, Redis, Slack all green; last webhook per host; queue counts.
- [ ] Health: retry one failed job, then **Retry all** in a queue → job requeued, audit entry.
- [ ] **Pull requests** search: a repo fragment, a PR URL, `owner/repo#N`, `#N`, `#channel`, and the Slack name of who tracked it → each finds the PR.
- [ ] Pull requests: filter by provider, channel, status, quiet, merged or closed; **Clear** resets.
- [ ] Every list shows `1–N of N` and the pager, even on one page; 10 rows by default, the previous and next arrows page through.
- [ ] Pager: pick 25/50/100 per page → list resizes, filters kept, back to page 1.
- [ ] Pager: past 3 pages, page buttons read `1 … 4 5 6 … N`; clicking a number opens that page.
- [ ] Console opened through the ngrok tunnel in dev → theme switch and action buttons respond.
- [ ] Pull requests: **Check against hosts** → result message; merged/closed PRs flagged.
- [ ] Pull requests: stop one, then **Stop all** filtered → 🛑 posted in each thread "from the admin console".
- [ ] **Stop all** on many PRs in one channel → the console answers at once; the 🛑 posts follow about a second apart, one per thread, none lost.
- [ ] Untrack from the console, the **Untrack PRs** shortcut and `/mitten untrack` → the same 🛑 confirmation; only the console's says "from the admin console".
- [ ] **Pull request** detail → where it posts, who tracked it, timeline with failures; both card headers the same height, timeline dots on the dashed line.
- [ ] **Linked accounts** → search by git username and by Slack name; filter by provider.
- [ ] Linked accounts: unlink → link gone, token revoked.
- [ ] **Usage** → weekly trackings, daily posts, top repos and channels.
- [ ] **Audit log** → every action above, with who and the bot's answer.
- [ ] Audit log: filter by action, admin, and Done/Failed.
- [ ] **Setup** → checklist and copyable webhook, callback and Slack URLs; a card for GitHub and GitLab each, a provider that is off marked **Not enabled** with how to turn it on.
- [ ] Times read `5m ago`, `2h ago`, `3d ago`; the active sidebar item has a solid red bar.
- [ ] Bot stopped → every page says the bot did not answer, the sidebar marks Health **Down**, actions say the bot could not be reached.
- [ ] `CONSOLE_API_SECRET` different on bot and console → pages name the setting to fix; `/admin` with no token → 401; bot without the secret → `/admin` 404.
- [ ] Health → **Pause mitten** → sidebar and Overview show paused; App Home shows the banner.
- [ ] While paused: a pasted PR link is not tracked; `/mitten status` and the shortcuts answer "paused"; a push on a tracked PR posts nothing.
- [ ] While paused: stop a PR from the console → it stops, but no 🛑 is posted, now or after **Resume**.
- [ ] **Resume** → the next push posts; nothing from the pause is replayed; both appear in the audit log.
- [ ] Pause, restart the bot → still paused.
- [ ] While paused, invite mitten to a channel with new channels off → it shows **Waiting** on Channels; no note to the inviter, no admin DM.
- [ ] **Settings** → change two settings → each marked "Changed, not saved"; **Save changes** → review lists both with what each does; **Back to editing** saves nothing; **Save 2 changes** → saved, two audit entries.
- [ ] Settings: change a default for guests with 3 guests on Users → review says "3 guests without their own switch can now track PRs."
- [ ] Settings: two tabs, save in one, then save in the other → "Another admin changed these settings. Reload…", nothing overwritten.
- [ ] Settings: leave the page with an unsaved change → the browser asks first.
- [ ] Settings: turn new channels off, invite mitten to a channel → it shows **Waiting** on Channels with a sidebar count; the inviter gets a private note; admins get one DM.
- [ ] **Channels** → turn a channel off → a push on a PR tracked there posts nothing; a pasted link there gets one private note; turn it on → the next push posts, nothing replayed.
- [ ] Share a channel with another organization → it turns off and waits; turning it on warns that the other organization will see posts.
- [ ] Remove mitten from a channel → greyed out, "mitten is not in this channel", no switch.
- [ ] Turn a channel on or off on **Channels**, or a person on their user page → a callout says what changed and the row's badge blinks, both gone after 5 seconds.
- [ ] Settings in dark mode → an off switch's handle is visible.
- [ ] **Users** → filter by kind, tracking and refused; a person's name opens their page; a git username opens its profile on the host.
- [ ] **User** page → turn off, turn on, reset to default → the badge and the line under it say where the answer comes from; each is in the audit log and the person's activity.
- [ ] User page: **PRs they started** → Pull requests filtered **Started by** that person.

## MCP server

- [ ] Start `apps/mcp` with no settings → it exits naming each missing variable.
- [ ] Add it to Claude Code with writes off → only the read tools are listed; "what is mitten tracking?" answers from `list_trackings`.
- [ ] Wrong `CONSOLE_API_SECRET` → each tool says to check it; an email off `CONSOLE_ADMIN_EMAILS` → says to check that.
- [ ] Bot stopped → each tool says the bot could not be reached at `MITTEN_BOT_URL`.
- [ ] Writes on, ask it to stop a PR → 🛑 in the thread "from the admin console"; the audit log names `MITTEN_ADMIN_EMAIL`.
- [ ] Writes on, pause and resume → same as the console's buttons, both in the audit log.
