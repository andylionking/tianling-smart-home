// Tianling Smart Home · Independent example adapter (MIT)
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

const HOST = '127.0.0.1'
const PORT = 11434
const ROUTE = '/v1/chat/completions'
const ORIGINS = new Set(['https://tianling-home.invalid', 'null'])
const LIMIT = 16 * 1024

// Match only the user turn. Never interpret the system text, request metadata
// or a fragment of a longer sentence as an instruction.
function suggest(body) {
  if (typeof body?.model !== 'string' || !body.model.trim() || body.model.length > 80) return
  if (body.stream !== undefined && body.stream !== false) return
  const messages = body.messages
  if (!Array.isArray(messages) || ![1, 2].includes(messages.length)) return
  if (messages.length === 2 &&
      (messages[0]?.role !== 'system' || typeof messages[0]?.content !== 'string')) return
  const last = messages.at(-1)
  if (last?.role !== 'user' || typeof last.content !== 'string' ||
      !last.content.trim() || last.content.length > 500) return
  if (last.content === 'Moonlight on the table') return 'Turn on the living room lights'
  return last.content === '银河落在茶几上' ? '打开客厅灯' : '？'
}

function handle(req, res) {
  function reply(status, data) {
    if (res.writableEnded || res.destroyed) return
    res.statusCode = status
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    if (status >= 400) res.setHeader('Connection', 'close')
    res.end(data === undefined ? undefined : JSON.stringify(data))
  }
  const host = req.headersDistinct.host
  const origins = req.headersDistinct.origin
  if (host?.length !== 1 || host[0] !== HOST + ':' + req.socket.localPort ||
      origins?.length !== 1 || !ORIGINS.has(origins[0])) {
    return reply(403, { error: 'Forbidden' })
  }
  if (req.url !== ROUTE) return reply(404, { error: 'Not found' })

  res.setHeader('Vary', 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers')
  if (req.method === 'OPTIONS') {
    const method = req.headers['access-control-request-method']
    const headers = (req.headers['access-control-request-headers'] ?? '').trim().toLowerCase()
    if (method !== 'POST' || (headers && headers !== 'content-type')) {
      return reply(403, { error: 'Unsupported preflight' })
    }
    res.setHeader('Access-Control-Allow-Origin', origins[0])
    res.setHeader('Access-Control-Allow-Methods', 'POST')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    if (req.headers['access-control-request-private-network'] === 'true') {
      res.setHeader('Access-Control-Allow-Private-Network', 'true')
    }
    return reply(204)
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS')
    return reply(405, { error: 'Method not allowed' })
  }
  res.setHeader('Access-Control-Allow-Origin', origins[0])
  if (req.headersDistinct['content-type']?.length !== 1 ||
      !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'])) {
    return reply(415, { error: 'Expected JSON' })
  }
  const overflow = () => reply(413, { error: 'Body too large' })
  if (Number(req.headers['content-length']) > LIMIT) return overflow()
  let total = 0
  const chunks = []
  req.on('error', () => res.destroy())
  req.on('data', chunk => {
    total += chunk.length
    if (total > LIMIT) return overflow()
    chunks.push(chunk)
  })
  req.on('end', () => {
    if (total > LIMIT) return
    let content
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))
      content = suggest(JSON.parse(text))
    } catch {
      // Return a fixed error. Do not echo user text or parser diagnostics.
    }
    if (!content) return reply(400, { error: 'Invalid request' })
    reply(200, { choices: [{ message: { role: 'assistant', content } }] })
  })
}

// Tests may request an ephemeral port. Both paths use IPv4 loopback only.
export async function startExample({ ephemeral = false } = {}) {
  const server = createServer({
    headersTimeout: 5000, requestTimeout: 10000, keepAliveTimeout: 1000,
    maxHeaderSize: 8192
  }, handle)
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen({ host: HOST, port: ephemeral ? 0 : PORT, exclusive: true }, () => {
      server.off('error', reject)
      resolve()
    })
  })
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await startExample()
    console.log('天凌智能家 · Tianling Smart Home')
    console.log('http://127.0.0.1:11434/v1/chat/completions')
  } catch (error) {
    console.error(error.code === 'EADDRINUSE'
      ? 'Port 11434 is busy. 示例未启动，端口已占用。'
      : 'Could not start the local example. 本地示例未能启动。')
    process.exitCode = 1
  }
}
