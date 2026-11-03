#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"

import { callBot } from "@/bot-api"
import { readConfig } from "@/config"
import { toolsFor } from "@/tools"

/**
 * mitten's MCP server: an AI assistant reads and runs mitten through the bot's `/admin` API, as
 * one console admin. It speaks MCP over stdio, so stdout belongs to the protocol: anything for a
 * person goes to stderr.
 */
async function main(): Promise<void> {
  const config = readConfig(process.env)
  const server = new McpServer({ name: "mitten", version: "1.0.0" })

  for (const tool of toolsFor(config.MITTEN_MCP_WRITES)) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.input,
        annotations: { readOnlyHint: !tool.writes, destructiveHint: tool.writes, openWorldHint: false },
      },
      async (args: Record<string, unknown>) => {
        const result = await callBot(config, tool.request(args))
        return result.ok
          ? { content: [{ type: "text" as const, text: JSON.stringify(result.data, null, 2) }] }
          : { content: [{ type: "text" as const, text: result.error }], isError: true }
      }
    )
  }

  await server.connect(new StdioServerTransport())
  console.error(
    `mitten MCP server: ${config.MITTEN_BOT_URL} as ${config.MITTEN_ADMIN_EMAIL}, writes ${config.MITTEN_MCP_WRITES ? "on" : "off"}`
  )
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
