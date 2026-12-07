// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'
import { TOOLS, ToolInputError, type Call } from '../mcp/tools'

// Stage 1 MCP server at /mcp, sessionless Streamable HTTP transport: each POST carries one JSON-RPC message and
// gets a plain JSON reply, no SSE. Auth uses the same API key as REST (Authorization: Bearer pm_…),
// for Claude Code, Claude Desktop, Cursor and other agents. OAuth for Claude.ai and ChatGPT connectors comes in
// stage 2.

const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26']

interface RpcRequest { jsonrpc?: string, id?: string | number | null, method?: string, params?: Record<string, unknown> }

const rpcError = (id: RpcRequest['id'], code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } })
const rpcResult = (id: RpcRequest['id'], result: unknown) => ({ jsonrpc: '2.0', id, result })

// HTTP errors are answered with JSON directly. If thrown, Nuxt renders an HTML error page for paths outside /api and
// then redirects to /login, so the client gets a 200 full of HTML.
function httpError(event: H3Event, status: number, code: string) {
  setResponseStatus(event, status)
  setResponseHeader(event, 'content-type', 'application/json')
  return { error: { code } }
}

const INSTRUCTIONS = [
  'Posmed schedules short vertical videos and photo posts to YouTube, Instagram, Facebook, and TikTok for the brands of this workspace.',
  'Start with list_brands. To post a video: get_upload_url, send the file, complete_upload, then create_post with dry_run true, show the planned targets to the user, and create the post only after they confirm.',
  'Times are ISO 8601. publish_date and HH:MM times are in the brand time zone.',
].join(' ')

export default defineEventHandler(async (event) => {
  if (event.method !== 'POST') {
    // No sessions and no server-sent notifications, so GET (SSE stream) and DELETE (end session) aren't used.
    setResponseHeader(event, 'allow', 'POST')
    return httpError(event, 405, 'method_not_allowed')
  }
  let key
  try {
    key = await requireApiKey(event, { rate: false })
  }
  catch (err) {
    setResponseHeader(event, 'www-authenticate', 'Bearer realm="posmed", error="invalid_token"')
    const e = err as { statusCode?: number, data?: { code?: string } }
    return httpError(event, e.statusCode ?? 401, e.data?.code ?? 'invalid_api_key')
  }

  const body = await readBody<RpcRequest | RpcRequest[]>(event).catch(() => null)
  if (!body || typeof body !== 'object') return rpcError(null, -32700, 'Parse error')
  const messages = Array.isArray(body) ? body : [body]

  const authorization = getRequestHeader(event, 'authorization')!
  const call: Call = async (path, opts = {}) => {
    try {
      return await event.$fetch(`/api/v1${path}`, {
        method: (opts.method ?? 'GET') as 'GET',
        headers: { authorization },
        ...(opts.body === undefined ? {} : { body: opts.body as Record<string, unknown> }),
        ...(opts.query ? { query: Object.fromEntries(Object.entries(opts.query).filter(([, v]) => v !== undefined && v !== null && v !== '')) } : {}),
      })
    }
    catch (err) {
      // Errors from a v1 route (ofetch FetchError) carry the status and a reply body with the error code.
      const fe = err as { statusCode?: number, data?: { data?: { code?: string, fields?: Record<string, string> } } }
      if (typeof fe.statusCode === 'number') {
        const data = fe.data?.data
        const fields = data?.fields ? ` (${Object.entries(data.fields).map(([k, v]) => `${k}: ${v}`).join(', ')})` : ''
        throw new ToolInputError(`${data?.code ?? `http_${fe.statusCode}`}${fields}`)
      }
      throw err
    }
  }

  const replies = []
  for (const msg of messages) {
    // Notifications (no id) get no reply.
    if (msg.id === undefined || msg.id === null) continue
    replies.push(await handle(msg, call, key.keyName))
  }
  if (!replies.length) {
    setResponseStatus(event, 202)
    return null
  }
  return Array.isArray(body) ? replies : replies[0]
})

async function handle(msg: RpcRequest, call: Call, keyName: string) {
  const params = msg.params ?? {}
  switch (msg.method) {
    case 'initialize': {
      const requested = String(params.protocolVersion ?? '')
      return rpcResult(msg.id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'posmed', title: 'Posmed', version: useRuntimeConfig().public.version as string },
        instructions: INSTRUCTIONS,
      })
    }
    case 'ping':
      return rpcResult(msg.id, {})
    case 'tools/list':
      return rpcResult(msg.id, { tools: TOOLS.map(({ run: _run, ...t }) => t) })
    case 'tools/call': {
      const tool = TOOLS.find(t => t.name === params.name)
      if (!tool) return rpcError(msg.id, -32602, `Unknown tool: ${String(params.name)}`)
      const args = params.arguments && typeof params.arguments === 'object' ? params.arguments as Record<string, unknown> : {}
      try {
        const out = await tool.run(args, call) as Record<string, unknown>
        return rpcResult(msg.id, { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }], structuredContent: out, isError: false })
      }
      catch (err) {
        // API errors come back as a tool result, so the model can read the code and fix its input.
        if (err instanceof ToolInputError) return rpcResult(msg.id, { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true })
        console.error(`[mcp] ${tool.name} gagal untuk key ${keyName}`, err)
        return rpcResult(msg.id, { content: [{ type: 'text', text: 'Error: internal error' }], isError: true })
      }
    }
    default:
      return rpcError(msg.id, -32601, `Method not found: ${String(msg.method)}`)
  }
}
