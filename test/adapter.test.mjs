// Tianling Smart Home · Loopback integration tests (MIT)
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { after, test } from 'node:test'
import { startExample } from '../server.mjs'
import { requestSuggestion } from '../demo.mjs'

const server = await startExample({ ephemeral: true })
const { port, address } = server.address()
after(() => new Promise(resolve => server.close(resolve)))

test('English suggestions require the entire original phrase', async () => {
  const phrase = 'Moonlight on the table'
  assert.equal(await requestSuggestion(phrase, port), 'Turn on the living room lights')
  for (const other of [phrase + '?', ' ' + phrase, 'Do not ' + phrase, phrase.toLowerCase()]) {
    assert.equal(await requestSuggestion(other, port), '？')
  }
})

const desktop = 'https://tianling-home.invalid'
const prompt = '银河落在茶几上'
const expected = '打开客厅灯'
const route = '/v1/chat/completions'
const packet = {
  model: 'tianling-example', temperature: 0, max_tokens: 64,
  messages: [
    { role: 'system', content: '只返回候选指令。' },
    { role: 'user', content: prompt }
  ]
}

function send({ method = 'POST', path = route, origin = desktop, headers = {},
  body = JSON.stringify(packet), chunked = false } = {}) {
  const fields = { 'Content-Type': 'application/json', ...headers }
  if (origin !== undefined && origin !== false) fields.Origin = origin
  if (!chunked && body) fields['Content-Length'] = Buffer.byteLength(body)
  return new Promise((resolve, reject) => {
    const req = request({
      host: '127.0.0.1', port, method, path, headers: fields, agent: false
    }, res => {
      let data = ''
      res.setEncoding('utf8')
      res.on('data', part => { data += part })
      res.on('error', reject)
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, data }))
    })
    req.setTimeout(3000, () => req.destroy(Error('Request timed out')))
    req.on('error', reject)
    if (chunked) {
      req.write(body.slice(0, 6000))
      req.end(body.slice(6000))
    } else req.end(body)
  })
}

test('server binds only to IPv4 loopback', () => {
  assert.equal(address, '127.0.0.1')
})
test('standalone client works without an installation or a model', async () => {
  assert.equal(await requestSuggestion(prompt, port), expected)
  assert.equal(await requestSuggestion('普通消息', port), '？')
})
for (const origin of [desktop, 'null']) {
  test('JSON response for ' + origin, async () => {
    const { status, headers, data } = await send({ origin })
    assert.equal(status, 200)
    assert.equal(headers['access-control-allow-origin'], origin)
    assert.equal(headers['access-control-allow-credentials'], undefined)
    assert.equal(headers['cache-control'], 'no-store')
    assert.match(headers['content-type'], /^application\/json/)
    assert.deepEqual(JSON.parse(data), {
      choices: [{ message: { role: 'assistant', content: expected } }]
    })
  })
  test('POST preflight for ' + origin, async () => {
    const { status, headers, data } = await send({
      origin, method: 'OPTIONS', body: '', headers: {
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type',
        'Access-Control-Request-Private-Network': 'true'
      }
    })
    assert.equal(status, 204)
    assert.equal(headers['access-control-allow-origin'], origin)
    assert.equal(headers['access-control-allow-methods'], 'POST')
    assert.equal(headers['access-control-allow-headers'], 'Content-Type')
    assert.equal(headers['access-control-allow-private-network'], 'true')
    assert.equal(data, '')
  })
}
for (const origin of [false, 'https://other.invalid', 'https://tianling-home.invalid:8443',
  'http://tianling-home.invalid', 'https://tianling-home.invalid.other.invalid', 'nullx']) {
  test('reject unlisted or missing origin ' + String(origin), async () => {
    for (const method of ['OPTIONS', 'POST']) {
      const result = await send({ origin, method, headers: { 'Access-Control-Request-Method': 'POST' } })
      assert.equal(result.status, 403)
      assert.equal(result.headers['access-control-allow-origin'], undefined)
      assert.ok(!result.data.includes(prompt))
    }
  })
}
test('validate Host against the actual local socket', async () => {
  for (const Host of ['localhost:' + port, '127.0.0.1:1', 'unlisted.invalid:' + port]) {
    const result = await send({ headers: { Host } })
    assert.equal(result.status, 403)
    assert.equal(result.headers['access-control-allow-origin'], undefined)
  }
})
test('deny unrelated methods and paths', async () => {
  assert.equal((await send({ method: 'GET', body: '' })).status, 405)
  assert.equal((await send({ path: '/' })).status, 404)
  assert.equal((await send({ path: route + '?extra' })).status, 404)
})
test('deny unsupported preflight methods and headers', async () => {
  for (const fields of [
    { 'Access-Control-Request-Method': 'PUT' },
    { 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'x-extra' }
  ]) {
    const result = await send({ method: 'OPTIONS', body: '', headers: fields })
    assert.equal(result.status, 403)
    assert.equal(result.headers['access-control-allow-origin'], undefined)
  }
})
test('only the complete user phrase maps to a command', async () => {
  for (const content of [prompt + '？', '不要' + prompt, ' ' + prompt, '只说' + prompt, expected, '普通文本']) {
    const body = JSON.stringify({ ...packet, messages: [
      { role: 'system', content: prompt }, { role: 'user', content }
    ] })
    const result = await send({ body })
    assert.equal(result.status, 200)
    assert.equal(JSON.parse(result.data).choices[0].message.content, '？')
  }
})
test('bad input is rejected without echoing supplied text', async () => {
  const marker = 'sample-private-marker'
  for (const body of ['{' + marker, 'null', '{}', JSON.stringify({ ...packet, model: '' }),
    JSON.stringify({ ...packet, stream: true }),
    JSON.stringify({ ...packet, messages: [{ role: 'system', content: prompt }] }),
    JSON.stringify({ ...packet, messages: [{ role: 'user', content: marker.repeat(50) }] })]) {
    const result = await send({ body })
    assert.equal(result.status, 400)
    assert.ok(!result.data.includes(marker))
    assert.ok(!result.data.includes(prompt))
  }
  assert.equal((await send({ headers: { 'Content-Type': 'text/plain' } })).status, 415)
})
test('16 KiB limit works for both known-length and chunked inputs', async () => {
  for (const chunked of [false, true]) {
    const result = await send({ body: 'x'.repeat(16385), chunked })
    assert.equal(result.status, 413)
  }
  assert.equal((await send()).status, 200)
})
