export const REPO = "https://github.com/hungdoansy/mitten"

/** The site's public URL; absolute links in llms.txt need the host. */
export const SITE = "https://mitten-slack-app.vercel.app"

/** A file in the repository, as GitHub shows it. */
export const doc = (path: string) => `${REPO}/blob/main/${path}`

/** A file in the repository as plain text, for AI agents and other tools that read Markdown. */
export const raw = (path: string) => `https://raw.githubusercontent.com/hungdoansy/mitten/main/${path}`
