import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = fileURLToPath(new URL('..', import.meta.url))
const target = path.join(root, 'dist/gzclp-tracker')
await rm(target, { recursive: true, force: true })
execFileSync(process.execPath, ['node_modules/typescript/bin/tsc'], { cwd: root, stdio: 'inherit' })
await cp(path.join(root, 'src/web'), target, { recursive: true })
const shell = (await readdir(target, { recursive: true, withFileTypes: true }))
  .filter(file => file.isFile() && file.name !== 'sw.js')
  .map(file => './' + path.relative(target, path.join(file.parentPath, file.name)).split(path.sep).join('/'))
  .sort()
const hash = createHash('sha256')
for (const file of [...shell, './sw.js']) hash.update(file).update(await readFile(path.join(target, file)))
const worker = (await readFile(path.join(target, 'sw.js'), 'utf8'))
  .replace("'__CACHE_VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 16)))
  .replace("['__APP_SHELL__']", JSON.stringify(['./', ...shell]))
await writeFile(path.join(target, 'sw.js'), worker)
console.log('Built dist/gzclp-tracker/')
