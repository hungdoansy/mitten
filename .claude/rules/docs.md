---
paths:
  - "docs/setup.md"
  - "docs/setup.html"
  - "apps/site/src/app/setup/**"
---

# Docs with two copies

The setup guide exists twice, with the same content. The owner settled this.

| Copy | For |
| --- | --- |
| `apps/site/src/app/setup/page.tsx`, published at `/setup` on the site | People: a designed page to read and follow along with the video |
| `docs/setup.md` | AI agents and plain-text readers |

`docs/setup.html` holds no content: it only redirects to the site's `/setup`, so a reader who opens
it from the repository lands on the page people read.

- **Change one, change the other in the same commit.** Same steps, in the same order, with the same
  numbers, values, commands and wording. Only the presentation differs: the page may add layout,
  a step sidebar, copy buttons and callout boxes, never steps, facts or caveats the Markdown lacks.
- **The Markdown is the source of truth when they disagree.** Fix the page to match it.
- Step numbers are cited inside the text ("step 8.5", "step 4.7"). Renumbering a step means
  updating those references in both.
- Relative links in the Markdown (`pr-tracking.md`) become `doc("docs/pr-tracking.md")` on the page,
  which links to the file on GitHub.
