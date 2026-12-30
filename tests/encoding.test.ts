import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

function collect(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const p = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === 'data' || entry.name === 'fixtures' ? [] : collect(p)
    return /\.(ts|tsx|css|json|html|md|mjs|yml)$/.test(entry.name) ? [p] : []
  })
}

const targets = [
  ...collect('src'),
  ...collect('server'),
  ...collect('docs'),
  ...collect('deploy'),
  'index.html',
  'README.md',
  'Dockerfile',
  'docker-compose.yml',
  'compose.image.yml',
  'deploy/Caddyfile',
].filter(
  // server/validate.mjs enthält die Detektor-Muster als Regex
  (file) => file.replace(/\\/g, '/') !== 'server/validate.mjs',
)

const MOJIBAKE = /(Ã¤|Ã¶|Ã¼|ÃŸ|Ã©|Â´|â€|Ã[\u0080-\u00BF]|Â[\u0080-\u00BF])/
/* Kein CJK: das Projekt ist deutsch – CJK-Zeichen sind hier immer Kontamination. */
const CJK = /[\u3400-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/

describe('Umlaut-/Encoding-Hygiene', () => {
  it('alle Quelldateien existieren', () => {
    expect(targets.length).toBeGreaterThan(5)
  })

  for (const file of targets) {
    it(`${file}: sauberes UTF-8 (keine Doppelt-Encodierung, kein BOM, keine CJK-Reste)`, () => {
      const bytes = readFileSync(file)
      expect(
        bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf,
        'Datei beginnt mit UTF-8-BOM',
      ).toBe(false)
      const text = bytes.toString('utf8')
      // U+FFFD entsteht, wenn ungültige Bytes mit UTF-8 dekodiert werden
      expect(text.includes('\ufffd'), 'Ersetzungszeichen (U+FFFD) gefunden').toBe(false)
      const bad = text.match(MOJIBAKE)
      expect(bad, `verdächtige Doppelt-Encodierung: ${bad?.slice(0, 3).join(' ')}`).toBeNull()
      const cjk = text.match(CJK)
      expect(cjk, `CJK-Zeichen gefunden (Kontamination): ${cjk?.slice(0, 3).join(' ')}`).toBeNull()
    })
  }

  it('deutsche UI-Texte enthalten echte Umlaute', () => {
    const nav = readFileSync('src/components/Layout.tsx', 'utf8')
    expect(nav).toContain('Bahnhöfe')
    expect(nav).toContain('unterstützen')
  })
})
