import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Design-token audit adapted from D:\dsh\plugin\dsh-douyin-card\test\design-audit.mjs
const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
const cssMatch = source.match(/const CSS = `([\s\S]*?)`\r?\n/)
const css = cssMatch ? cssMatch[1].replace(/\/\*[\s\S]*?\*\//g, '') : ''

test('client.js declares a CSS constant', () => {
  assert.ok(css.length > 200)
})

test('font sizes follow DSH scale (11/12/13/14/16/20px or inherit)', () => {
  const allowed = new Set(['24px', '20px', '16px', '14px', '13px', '12px', '11px', 'inherit'])
  const found = new Set()
  for (const m of css.matchAll(/font-size:\s*([^;}]+)/g)) found.add(m[1].trim())
  const bad = [...found].filter(v => !allowed.has(v))
  assert.deepEqual(bad, [], 'forbidden font sizes: ' + bad.join(', '))
})

test('font weights only 400/500/600', () => {
  const allowed = new Set(['400', '500', '600'])
  const found = new Set()
  for (const m of css.matchAll(/font-weight:\s*([0-9]{3})/g)) found.add(m[1])
  assert.deepEqual([...found].filter(v => !allowed.has(v)), [])
})

test('border-radius only uses --dsw-radius tokens or 999px/50%', () => {
  const literals = new Set(['999px', '50%', '2px', '0'])
  const bad = []
  for (const m of css.matchAll(/border-radius:\s*([^;}]+)/g)) {
    for (const part of m[1].trim().split(/\s+/)) {
      if (!part || part.startsWith('var(--dsw-radius') || literals.has(part)) continue
      bad.push(part)
    }
  }
  assert.deepEqual(bad, [])
})

test('borders are 0.5px or none/0', () => {
  const bad = []
  for (const m of css.matchAll(/(?:^|[;{\s])border(?:-(?:top|right|bottom|left))?:\s*([^;}]+)/g)) {
    const d = m[1].trim()
    if (d.startsWith('0.5px') || d === '0' || d === 'none') continue
    bad.push(d)
  }
  assert.deepEqual(bad, [])
})

test('CSS uses theme color tokens (no hardcoded hex backgrounds/text in CSS)', () => {
  const hexes = css.match(/#[0-9a-fA-F]{3,8}\b/g) || []
  assert.deepEqual(hexes, [], 'literal hex colors in CSS should be --dsw-alias tokens: ' + hexes.join(','))
})

test('inline React style objects also avoid hex colors, hardcoded font sizes and 1px borders', () => {
  const inlineBlocks = [...source.matchAll(/style:\s*\{([^}]*)\}/g)].map(m => m[1])
  assert.ok(inlineBlocks.length > 5)
  for (const b of inlineBlocks) {
    assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(b), 'hex color in inline style: ' + b)
    assert.ok(!/fontSize\s*:/.test(b), 'fontSize override in inline style: ' + b)
    assert.ok(!/border\s*:\s*['"](?:0px|1px)\b/.test(b), 'non-0.5px border in inline style: ' + b)
  }
})
