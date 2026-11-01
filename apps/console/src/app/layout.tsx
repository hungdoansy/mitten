import type { Metadata, Viewport } from "next"
import { Geist, Geist_Mono } from "next/font/google"

import { THEME_SCRIPT } from "@/lib/theme"

import "./globals.css"

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
})

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
})

export const metadata: Metadata = {
  title: { default: "mitten console", template: "%s · mitten console" },
  description:
    "Run a mitten deployment: health, queues, tracked pull requests, linked accounts, usage and setup for the Slack bot.",
  applicationName: "mitten console",
  // An admin tool behind a sign-in: nothing here is for a search engine, even if one finds the host.
  robots: { index: false, follow: false },
  referrer: "same-origin",
}

// The browser chrome matches the page, as on the landing page.
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0b0e16" },
    { media: "(prefers-color-scheme: light)", color: "#f5f6fa" },
  ],
}

// Typed explicitly rather than with Next's generated `LayoutProps` global. That global
// lives in .next/types, which only exists after a build or a dev run — and CI runs
// typecheck before build, so depending on it makes the gate fail on a clean checkout.
//
// `suppressHydrationWarning` on <html> only: the theme script below sets its class before
// React hydrates, so the server's markup and the browser's differ there by design.
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        {/* The console themes itself; this tells the Dark Reader extension to leave it alone. */}
        <meta name="darkreader-lock" />
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-full">{children}</body>
    </html>
  )
}
