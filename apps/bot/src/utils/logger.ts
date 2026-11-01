import { hostname } from "node:os"

import winston from "winston"

// eslint-disable-next-line import/no-relative-parent-imports -- package.json sits outside src/, so the @/ alias cannot reach it
import { version } from "../../package.json"
import { config } from "@/config"

type ErrorFields = { kind?: string; message?: string; stack?: string }

const stringOrUndefined = (value: unknown) => (typeof value === "string" ? value : undefined)

/** Keeps only the parts that have content, so a record never shows `message: undefined` or `""`. */
function errorFields(parts: ErrorFields): ErrorFields {
  const fields: ErrorFields = {}
  for (const key of ["kind", "message", "stack"] as const) {
    const value = parts[key]
    if (value) fields[key] = value
  }
  return fields
}

/**
 * Gives each record the shape JSON log pipelines read without setup. `status` repeats `level`,
 * the field most of them take severity from. The error a call carries lands in
 * `error.{kind,message,stack}`, which error-tracking views group by. Call sites hand over the
 * caught value as `{ error }`; a pre-split `{ error: text, stack }` is folded the same way.
 *
 * The final branch only rescues a stack that winston lifted to the top level from an Error passed
 * positionally. That call is banned by `logging-convention.test.ts`: splat has already glued the
 * Error's text onto the log message, so the kind (from `name`) and the stack are all that is left.
 */
const structuredFormat = winston.format((info) => {
  info.status = info.level
  const { error, stack, name } = info as Record<string, unknown>

  if (error instanceof Error) {
    info.error = errorFields({ kind: error.name, message: error.message, stack: error.stack })
    return info
  }

  if (typeof error === "string") {
    info.error = errorFields({ message: error, stack: stringOrUndefined(stack) })
    delete info.stack
    return info
  }

  // An object the caller built is theirs to shape. Anything else may still have a hoisted stack.
  const callerShaped = typeof error === "object" && error !== null
  if (!callerShaped && typeof stack === "string") {
    info.error = errorFields({ kind: stringOrUndefined(name), stack })
    delete info.stack
    delete info.name
  }
  return info
})

/** Local output: one line per record, colored level, stack escaped onto the same line. */
const devConsoleFormat = winston.format.combine(
  winston.format.colorize(),
  winston.format.printf((info) => {
    // `status` only repeats the level, which the color already shows.
    const { timestamp, level, message, status: _status, error, ...context } = info as Record<string, unknown>

    let stackSuffix = ""
    if (typeof error === "object" && error !== null) {
      const { stack, ...rest } = error as ErrorFields
      if (typeof stack === "string") stackSuffix = ` stack="${stack.replace(/\n/g, "\\n")}"`
      if (Object.keys(rest).length > 0) context.error = rest
    } else if (error !== undefined) {
      context.error = error
    }

    const contextSuffix = Object.keys(context).length > 0 ? ` ${JSON.stringify(context)}` : ""
    return `${timestamp} [${level}]: ${message}${stackSuffix}${contextSuffix}`
  })
)

const logger = winston.createLogger({
  level: config.app.logLevel,
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    structuredFormat(),
    winston.format.json()
  ),
  defaultMeta: {
    // Match the name the platform gives the container, so one query also pulls in neighbors such as
    // a proxy's access log; tell them apart by a per-container field, not a second service name.
    service: "mitten",
    // The deployment tier from APP_ENV. NODE_ENV says how the image was built, not where it runs.
    env: config.app.appEnv,
    version,
    // Distinguishes replicas. `pid` could not: the Dockerfile's bare CMD makes node PID 1 everywhere.
    hostname: hostname(),
  },
  // stdout alone: the platform collects it, and a file inside the container would only grow
  // unrotated. Production keeps the JSON format above; development swaps in the readable one.
  transports: [new winston.transports.Console(config.app.nodeEnv === "production" ? {} : { format: devConsoleFormat })],
})

export { logger, structuredFormat }
