import { ADMIN_JWT_AUDIENCE, ADMIN_JWT_TTL_SECONDS } from "@mitten/wire"
import type express from "express"
import { errors, jwtVerify } from "jose"

import { config } from "@/config"
import { noteAdminSeen } from "@/services/admin/admins"
import type { AdminActor } from "@/services/admin/audit"

/** Where `requireConsoleAdmin` leaves the actor for the handlers after it. */
export function actorOf(res: express.Response): AdminActor {
  return res.locals.admin as AdminActor
}

/** Seconds of clock difference between the console and the bot that a token survives. */
const CLOCK_TOLERANCE_SECONDS = 5

/**
 * Gate for every `/admin` route.
 *
 * - No `CONSOLE_API_SECRET`: 404, so a bot deployed without a console exposes nothing new.
 * - A missing, forged, expired or long-lived token: 401. The console mints one per request
 *   (`apps/console/src/lib/bot-api.ts`), so a token older than its TTL is a replay, not a slow call.
 * - An email off `CONSOLE_ADMIN_EMAILS`: 403. Checked here too, not only at the console's sign-in,
 *   so a console bug or a stale session cannot act for someone the bot does not list.
 *
 * A request that passes also records the admin's Slack account (`noteAdminSeen`), so mitten can
 * DM them about approvals.
 */
export function requireConsoleAdmin(): express.RequestHandler {
  return (req, res, next) => {
    const { apiSecret, adminEmails } = config.console
    if (!apiSecret) {
      res.status(404).json({ error: "Not found" })
      return
    }

    const [scheme, token] = (req.headers.authorization ?? "").split(" ")
    if (scheme !== "Bearer" || !token) {
      res.status(401).json({ error: "Missing token" })
      return
    }

    jwtVerify(token, new TextEncoder().encode(apiSecret), {
      algorithms: ["HS256"],
      audience: ADMIN_JWT_AUDIENCE,
      requiredClaims: ["sub", "iat", "exp"],
      maxTokenAge: ADMIN_JWT_TTL_SECONDS + CLOCK_TOLERANCE_SECONDS,
      clockTolerance: CLOCK_TOLERANCE_SECONDS,
    })
      .then(({ payload }) => {
        const email = typeof payload.email === "string" ? payload.email.toLowerCase() : ""
        if (!email || !payload.sub || !adminEmails.includes(email)) {
          res.status(403).json({ error: "Not an admin" })
          return
        }
        res.locals.admin = { slackUserId: payload.sub, email } satisfies AdminActor
        void noteAdminSeen(email, payload.sub)
        next()
      })
      .catch((error: unknown) => {
        const reason = error instanceof errors.JWTExpired ? "Token expired" : "Invalid token"
        res.status(401).json({ error: reason })
      })
  }
}
