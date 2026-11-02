"use client"

import { useEffect, useState, useTransition } from "react"

import type { AccessSettingValues, AccessSettingsView, ActionResult } from "@mitten/wire"

import { buttonClass } from "@/components/ui"

import { saveSettings } from "../actions"
import { SETTING_TITLES, describeChanges } from "./describe-changes"

type Field = keyof AccessSettingValues

/** Each setting's explanation, in the words the spec settled. */
const HELP: Record<Field, string[]> = {
  newChannelsOn: [
    "When someone invites mitten to a channel, it starts working there right away. Turn this off to make each new channel wait until an admin turns it on from the Channels page.",
    "Only affects channels mitten joins after you save. Channels it is already in keep their own setting.",
  ],
  sharedChannelsOn: [
    "A channel shared through Slack Connect includes people from another company. They see every post in a tracked PR's thread: its title, comments and reviews, even from private repositories. While this is off, a shared channel waits until an admin turns it on from the Channels page.",
    "Only affects channels mitten joins after you save. If a channel mitten is already in becomes shared, mitten turns itself off there, whatever this says.",
  ],
  membersMayTrack: ["People with a full account in your workspace."],
  guestsMayTrack: [
    "Single-channel and multi-channel guests in your workspace, such as contractors. With this off, a guest who pastes a PR link is told tracking is off for them, and appears in Users for you to turn on.",
  ],
  externalMayTrack: [
    "People from another company in a channel shared through Slack Connect. With this off, they are told tracking is off for them, and appear in Users for you to turn on.",
  ],
  dmAdminsOnApproval: [
    "mitten sends a Slack DM to each admin when a channel is waiting to be turned on, and when a guest or someone from another organization is refused for the first time. One DM per channel or person, until an admin turns it on; none while mitten is paused.",
    "Only admins who have signed in to this console get it: mitten learns an admin's Slack account when they sign in.",
  ],
}

const GROUPS: { title: string; intro?: string[]; fields: Field[] }[] = [
  { title: "Channels", fields: ["newChannelsOn", "sharedChannelsOn"] },
  {
    title: "Who can track PRs",
    intro: [
      "Tracking means pasting a PR link for mitten to follow, or stopping one. These are the starting values for each kind of person. A switch you set on one person in Users always wins.",
      "Anyone can stop tracking a PR they started themselves, even with tracking off.",
    ],
    fields: ["membersMayTrack", "guestsMayTrack", "externalMayTrack"],
  },
  { title: "Notifications", fields: ["dmAdminsOnApproval"] },
]

const REACH: Partial<Record<Field, "MEMBER" | "GUEST" | "EXTERNAL">> = {
  membersMayTrack: "MEMBER",
  guestsMayTrack: "GUEST",
  externalMayTrack: "EXTERNAL",
}

const onOff = (value: boolean) => (value ? "On" : "Off")

/**
 * The Settings form. Nothing saves until the admin reviews what each change will do and confirms;
 * a save against values another admin changed meanwhile is refused by the bot, not overwritten.
 */
export function SettingsForm({ view }: { view: AccessSettingsView }) {
  const [saved, setSaved] = useState(view.values)
  const [version, setVersion] = useState(view.version)
  const [draft, setDraft] = useState(view.values)
  const [reviewing, setReviewing] = useState(false)
  const [result, setResult] = useState<ActionResult | null>(null)
  const [pending, startTransition] = useTransition()

  // A save refreshes the page; take the values it now serves as the saved ones.
  useEffect(() => {
    setSaved(view.values)
    setDraft(view.values)
    setVersion(view.version)
  }, [view.values, view.version])

  const changes = describeChanges(saved, draft, view)
  const dirty = changes.length > 0

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])

  const toggle = (field: Field) => {
    setResult(null)
    setDraft((current) => ({ ...current, [field]: !current[field] }))
  }

  const save = () => {
    startTransition(async () => {
      let answer: ActionResult
      try {
        answer = await saveSettings(draft, version)
      } catch {
        answer = { ok: false, message: "The console could not reach the server. Reload and try again." }
      }
      setResult(answer)
      if (answer.ok) setReviewing(false)
    })
  }

  return (
    <div className="flex flex-col gap-6 pb-24">
      {GROUPS.map((group) => (
        <section key={group.title} className="overflow-hidden rounded-xl border border-line bg-raised">
          <div className="border-b border-line px-5 py-3.5">
            <h2 className="text-sm font-semibold">{group.title}</h2>
            {group.intro?.map((line) => (
              <p key={line} className="mt-1 max-w-3xl text-xs text-muted">
                {line}
              </p>
            ))}
          </div>
          <ul className="divide-y divide-line">
            {group.fields.map((field) => {
              const changed = saved[field] !== draft[field]
              const kind = REACH[field]
              const reach = kind ? view.withoutSwitch[kind] : null
              return (
                <li key={field} className="flex items-start gap-4 px-5 py-4">
                  <Switch
                    id={`setting-${field}`}
                    checked={draft[field]}
                    onChange={() => toggle(field)}
                    disabled={pending || reviewing}
                  />
                  <div className="min-w-0 flex-1">
                    <label
                      htmlFor={`setting-${field}`}
                      className="flex flex-wrap items-center gap-2 text-sm font-medium"
                    >
                      {SETTING_TITLES[field]}
                      <span className="text-xs font-normal text-muted">{onOff(draft[field])}</span>
                      {changed && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-warn-soft px-2 py-0.5 text-[11px] font-medium text-warn">
                          <span aria-hidden="true" className="size-1.5 rounded-full bg-warn" />
                          Changed, not saved
                        </span>
                      )}
                    </label>
                    {HELP[field].map((line) => (
                      <p key={line} className="mt-1 max-w-3xl text-xs text-muted">
                        {line}
                      </p>
                    ))}
                    {reach !== null && (
                      <p className="mt-1.5 text-xs text-faint">
                        Applies right away to {reach} {reach === 1 ? "person" : "people"} on the Users page without
                        their own switch, and to everyone new.
                      </p>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      ))}

      {reviewing && dirty && (
        <section
          aria-labelledby="review-title"
          className="overflow-hidden rounded-xl border border-line-strong bg-raised"
        >
          <div className="border-b border-line px-5 py-3.5">
            <h2 id="review-title" className="text-sm font-semibold">
              Review {changes.length === 1 ? "this change" : `these ${changes.length} changes`}
            </h2>
            <p className="mt-0.5 text-xs text-muted">Nothing is saved until you confirm.</p>
          </div>
          <ul className="divide-y divide-line">
            {changes.map((change) => (
              <li key={change.field} className="px-5 py-3.5">
                <p className="text-sm font-medium">
                  {change.title}: {onOff(change.from).toLowerCase()} → {onOff(change.to).toLowerCase()}
                </p>
                <p className="mt-0.5 text-xs text-muted">{change.effect}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center justify-end gap-3 border-t border-line bg-bg/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10">
        {result && (
          <span role="status" className={`mr-auto text-sm ${result.ok ? "text-ok" : "text-red-ink"}`}>
            {result.message}
          </span>
        )}
        {!result && dirty && !reviewing && (
          <span className="mr-auto text-sm text-muted">
            {changes.length === 1 ? "1 change" : `${changes.length} changes`} not saved yet.
          </span>
        )}
        {reviewing ? (
          <>
            <button
              type="button"
              onClick={() => setReviewing(false)}
              disabled={pending}
              className={buttonClass.secondary}
            >
              Back to editing
            </button>
            <button type="button" onClick={save} disabled={pending} className={buttonClass.primary}>
              {pending ? "Saving…" : `Save ${changes.length === 1 ? "1 change" : `${changes.length} changes`}`}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => {
                setDraft(saved)
                setResult(null)
              }}
              disabled={!dirty || pending}
              className={buttonClass.secondary}
            >
              Discard
            </button>
            <button
              type="button"
              onClick={() => {
                setResult(null)
                setReviewing(true)
              }}
              disabled={!dirty || pending}
              className={buttonClass.primary}
            >
              Save changes
            </button>
          </>
        )}
      </div>
    </div>
  )
}

function Switch({
  id,
  checked,
  onChange,
  disabled,
}: {
  id: string
  checked: boolean
  onChange: () => void
  disabled: boolean
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onChange}
      disabled={disabled}
      className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg disabled:opacity-50 ${
        checked ? "border-fg bg-fg" : "border-line-strong bg-sunken"
      }`}
    >
      <span
        aria-hidden="true"
        className={`size-3.5 rounded-full shadow-sm transition-transform ${checked ? "translate-x-[18px] bg-bg" : "translate-x-0.5 bg-muted"}`}
      />
    </button>
  )
}
