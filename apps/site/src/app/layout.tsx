import type { Metadata, Viewport } from "next"
import { Archivo, Hanken_Grotesk, Lato, Martian_Mono } from "next/font/google"
import "./globals.css"

const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo" })
const hanken = Hanken_Grotesk({ subsets: ["latin"], variable: "--font-hanken" })
const martian = Martian_Mono({ subsets: ["latin"], axes: ["wdth"], variable: "--font-martian" })
// Slack's typeface, for the demo thread only.
const lato = Lato({ subsets: ["latin"], weight: ["400", "700"], variable: "--font-lato" })

export const metadata: Metadata = {
  title: "mitten · code review, threaded",
  description:
    "An open-source Slack bot for GitHub and GitLab. Post a pull request link, and every push, review, comment and merge lands in its thread.",
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0b0e16" },
    { media: "(prefers-color-scheme: light)", color: "#f5f6fa" },
  ],
}

// Runs before first paint, so a saved light theme never flashes dark (dark is the default), and
// marks that JavaScript runs, which lets the demo wait until it is on screen.
const themeScript = `document.documentElement.classList.add("js");try{var t=localStorage.getItem("mitten-theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`

// Typed explicitly rather than with Next's generated `LayoutProps` global, which only exists
// after a build; CI runs typecheck first.
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      data-theme="dark"
      suppressHydrationWarning
      className={`${archivo.variable} ${hanken.variable} ${martian.variable} ${lato.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-screen">{children}</body>
    </html>
  )
}
