import { createServer } from 'node:http'
import { chmodSync, mkdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { launch, publicProxy, render } from './session.mjs'

const socket = process.env.BROWSER_SOCKET
const root = process.env.BROWSER_PROFILES
if (!socket || !root) throw new Error('BROWSER_SOCKET and BROWSER_PROFILES required')
const proxy = await publicProxy()
const sessions = new Map()
const limit = Number(process.env.BROWSER_LIMIT ?? 3)
if (!Number.isInteger(limit) || limit < 1 || limit > 3) throw new Error('Invalid BROWSER_LIMIT')

async function close(profile, session) {
  session.busy = true
  try {
    await session.context?.close()
  } finally {
    sessions.delete(profile)
  }
}

async function handle(request, response) {
  if (request.method !== 'POST' || request.url !== '/') return response.writeHead(404).end()
  let body = ''
  request.setEncoding('utf8')
  for await (const chunk of request) {
    body += chunk
    if (body.length > 32768) return response.writeHead(413).end()
  }
  const { profile, website, actions, mobile } = JSON.parse(body)
  const url = URL.parse(website)
  if (!/^\d+-\d+$/.test(profile) || url?.protocol !== 'https:' || url.username || url.password || url.port || !Array.isArray(actions)) {
    return response.writeHead(400).end()
  }
  const existing = sessions.get(profile)
  if (existing?.busy) return response.writeHead(429).end()
  if (!existing && sessions.size >= limit) {
    const idle = [...sessions].find(([, item]) => !item.busy && Date.now() - item.lastSeen > 1800)
    if (!idle) return response.writeHead(429).end()
    await close(...idle)
  }
  const session = existing ?? {}
  sessions.set(profile, session)
  session.busy = true
  try {
    if (!session.context || session.website !== website || !session.context.pages().length) {
      await session.context?.close()
      const directory = join(root, profile)
      mkdirSync(directory, { recursive: true, mode: 0o700 })
      session.context = await launch(directory, proxy, mobile)
      session.website = website
    }
    const { frame, origin } = await render(session.context, website, actions)
    response.writeHead(200, { 'Content-Type': 'image/jpeg', 'X-Site-Origin': origin }).end(frame)
  } catch (error) {
    console.error('Browser request failed:', error.name, error.message.split(':')[0].slice(0, 48))
    await close(profile, session)
    response.writeHead(502).end()
  } finally {
    session.busy = false
    session.lastSeen = Date.now()
  }
}

const server = createServer((request, response) => {
  handle(request, response).catch(() => response.writeHead(500).end())
})
const sweep = setInterval(() => {
  for (const [profile, session] of sessions) {
    if (!session.busy && Date.now() - session.lastSeen > 90000) void close(profile, session).catch(() => {})
  }
}, 10000)
if (process.platform !== 'win32') {
  try { unlinkSync(socket) } catch (error) { if (error.code !== 'ENOENT') throw error }
}
server.listen(socket, () => {
  if (process.platform !== 'win32') chmodSync(socket, 0o600)
})

async function shutdown() {
  clearInterval(sweep)
  await new Promise(resolve => server.close(resolve))
  await Promise.allSettled([...sessions.values()].map(session => session.context?.close()))
  proxy.close()
}
process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
