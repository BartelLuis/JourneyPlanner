/* Entwicklung: startet Produktionsserver (API + Login) und Vite-Dev-Server
 * parallel. Vite proxied /api, /login, /logout und /healthz zum Server. */

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

const serverEntry = resolve('server/index.mjs')
const viteEntry = resolve('node_modules/vite/bin/vite.js')

if (!existsSync(viteEntry)) {
  console.error('vite nicht gefunden – zuerst „npm install" ausführen.')
  process.exit(1)
}

const node = process.execPath

const server = spawn(node, [serverEntry], {
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, PORT: process.env.PORT ?? '8787', HOST: '127.0.0.1' },
})
const vite = spawn(node, [viteEntry], { stdio: ['ignore', 'pipe', 'pipe'] })

const prefix = (tag, color) => (chunk) => {
  const text = chunk.toString().replace(/\s+$/, '')
  if (!text) return
  for (const line of text.split('\n')) console.log(`${color}${tag}\u001b[0m ${line}`)
}

server.stdout.on('data', prefix('[server]', '\u001b[36m'))
server.stderr.on('data', prefix('[server]', '\u001b[31m'))
vite.stdout.on('data', prefix('[vite]', '\u001b[95m'))
vite.stderr.on('data', prefix('[vite]', '\u001b[31m'))

console.log('\nAnmeldung läuft über den Node-Server: http://localhost:8787/login')
console.log('App (dev): http://localhost:5173 – nutzt dieselbe Sitzung.\n')

let dying = false
const killAll = () => {
  if (dying) return
  dying = true
  for (const proc of [vite, server]) {
    try {
      proc.kill('SIGINT')
    } catch {
      /* ignore */
    }
  }
}
process.on('SIGINT', () => {
  killAll()
  process.exit(0)
})
server.on('exit', (code) => {
  if (!dying) console.log(`Server beendet (Code ${code}).`)
  killAll()
})
vite.on('exit', () => {
  if (!dying) console.log('Vite beendet.')
  killAll()
})
