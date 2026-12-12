import { createServer, request } from 'node:http'
import { createReadStream, statSync } from 'node:fs'
import { resolve, sep, extname } from 'node:path'

const mime = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.geojson': 'application/geo+json',
  '.woff2': 'font/woff2',
}
const apps = [
  [5173, 'apps/launchpad'],
  [5174, 'apps/web/dist', 8000],
  [5175, 'apps/representative-portal/dist', 8020],
  [5176, 'apps/verifier-web/dist'],
  [5180, 'apps/owner-web/dist', 8010],
]
if (process.argv.includes('--admin')) apps.push([5181, 'frontend/dist', 8030])
for (const [port, dir, api] of apps) {
  const root = resolve(dir)
  createServer((req, res) => {
    if (api && req.url.startsWith('/api/')) {
      const path = port === 5175 ? req.url : req.url.slice(4)
      const proxy = request(
        {
          hostname: '127.0.0.1',
          port: api,
          path,
          method: req.method,
          headers: { ...req.headers, host: '127.0.0.1:' + api },
        },
        (r) => {
          res.writeHead(r.statusCode, r.headers)
          r.pipe(res)
        },
      )
      proxy.on('error', () => {
        if (!res.headersSent)
          res.writeHead(503, { 'Content-Type': 'application/json' })
        res.end('{"detail":"Local service offline"}')
      })
      req.pipe(proxy)
      return
    }
    let name
    try {
      name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    } catch {
      res.writeHead(400).end()
      return
    }
    const file = resolve(root, '.' + (extname(name) ? name : '/index.html'))
    if (
      !file.startsWith(root + sep) ||
      !statSync(file, { throwIfNoEntry: false })?.isFile()
    ) {
      res.writeHead(404).end()
      return
    }
    res.setHeader(
      'Content-Type',
      mime[extname(file)] || 'application/octet-stream',
    )
    createReadStream(file)
      .on('error', () => res.destroy())
      .pipe(res)
  }).listen(port, '127.0.0.1')
}
