import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../dist', import.meta.url))
const port = Number(process.env.PORT || 4173)
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.csv': 'text/csv; charset=utf-8', '.webmanifest': 'application/manifest+json',
}
createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost')
  if (url.pathname === '/' || url.pathname === '/gzclp-tracker') {
    response.writeHead(302, { location: '/gzclp-tracker/' }).end()
    return
  }
  const pathname = path.resolve(root, '.' + url.pathname)
  if (!pathname.startsWith(root + path.sep)) {
    response.writeHead(404).end()
    return
  }
  const file = url.pathname.endsWith('/') ? path.join(pathname, 'index.html') : pathname
  try {
    const body = await readFile(file)
    response.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' }).end(body)
  } catch {
    response.writeHead(404).end('File not found')
  }
}).listen(port, '127.0.0.1', () => console.log(`Preview: http://127.0.0.1:${port}/gzclp-tracker/`))
