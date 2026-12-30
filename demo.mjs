// Tianling Smart Home · Standalone sample client (MIT)
import { request } from 'node:http'
import { pathToFileURL } from 'node:url'

export async function requestSuggestion(input, port = 11434) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid loopback port')
  const body = JSON.stringify({
    model: 'tianling-example',
    temperature: 0,
    max_tokens: 64,
    messages: [
      { role: 'system', content: 'Return a single candidate command or a question mark.' },
      { role: 'user', content: input }
    ]
  })
  // A direct HTTP connection keeps requests on the chosen loopback socket.
  // Never follow redirects or pass credentials to the service.
  const raw = await new Promise((resolve, reject) => {
    const req = request({
      host: '127.0.0.1', port, path: '/v1/chat/completions',
      method: 'POST', agent: false, signal: AbortSignal.timeout(4000),
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
        Origin: 'https://tianling-home.invalid'
      }
    }, res => {
      res.on('error', reject)
      if (res.statusCode !== 200) {
        res.destroy()
        return reject(Error('HTTP ' + res.statusCode))
      }
      let text = ''
      res.setEncoding('utf8')
      res.on('data', part => {
        text += part
        if (text.length > 16384) res.destroy(Error('Reply too large'))
      })
      res.on('end', () => resolve(text))
    })
    req.on('error', reject)
    req.end(body)
  })
  const result = JSON.parse(raw)
  const suggestion = result.choices?.[0]?.message?.content
  if (typeof suggestion !== 'string') throw Error('Invalid reply')
  return suggestion
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(await requestSuggestion(process.argv[2] ?? '银河落在茶几上'))
  } catch {
    console.error('No valid reply. Check that the local example server is running.')
    process.exitCode = 1
  }
}
