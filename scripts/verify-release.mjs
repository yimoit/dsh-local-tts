/**
 * Release gate: manifest/locale checks, CI-safe unit tests, and `npm pack --dry-run`
 * whitelist verification (no model weights, no test fixtures in the tarball).
 *
 * Usage:
 *   node scripts/verify-release.mjs
 * Optional env:
 *   TAG_NAME / GITHUB_REF_NAME = v1.0.0  -> also asserts package.json version matches.
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const readJson = rel => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'))

const pkg = readJson('package.json')
console.log(`Verifying release for ${pkg.name}@${pkg.version} ...`)

// 1. Manifest & DSH bundle rules
assert.ok(typeof pkg.name === 'string' && pkg.name.length > 0, 'package.json name required')
assert.ok(!pkg.name.startsWith('@deepseek-ai') && !pkg.name.startsWith('@deepseek/'), 'Do not impersonate official @deepseek-ai scope')
assert.ok(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(pkg.version), `Invalid semver version: ${pkg.version}`)
assert.notEqual(pkg.private, true, 'package.json must not be private when publishing to npm')
assert.equal(pkg.license, 'MIT', 'Expected MIT license field')
assert.ok(pkg.engines && typeof pkg.engines.dsh === 'string' && pkg.engines.dsh.includes('0.4.0-rc.2'), 'engines.dsh must accept DSH 0.4.0-rc.2')
assert.ok(pkg.dsh && pkg.dsh.bundle && pkg.dsh.bundle.patch, 'dsh.bundle.patch declaration missing')
assert.ok(pkg.dsh.client && pkg.dsh.client.platform === 'web', 'dsh.client.platform must be web')
assert.ok(existsSync(join(ROOT, pkg.dsh.bundle.patch)), 'Bundle patch file missing')
assert.ok(pkg.exports && pkg.exports['./client'] && pkg.exports['./icon'] && pkg.exports['./package.json'], 'Required exports missing')
assert.ok(existsSync(join(ROOT, 'LICENSE')), 'LICENSE file missing (MIT text required)')
assert.ok(existsSync(join(ROOT, 'THIRD_PARTY_NOTICES.md')), 'THIRD_PARTY_NOTICES.md missing')
assert.ok(existsSync(join(ROOT, 'icon.svg')), 'icon.svg missing')
assert.ok(readFileSync(join(ROOT, 'icon.svg')).length < 256 * 1024, 'icon.svg exceeds 256 KiB limit')

for (const loc of ['en', 'zh']) {
  const l = readJson(`locale/${loc}.json`)
  assert.ok(l.meta && typeof l.meta.title === 'string' && l.meta.title.trim(), `${loc}: meta.title required`)
  assert.ok(l.meta && typeof l.meta.description === 'string' && l.meta.description.trim().length > 20, `${loc}: meta.description too short`)
  assert.ok(!/[<>]/.test(l.meta.title + l.meta.description), `${loc}: meta title/description must be plain text (no HTML tags)`)
  assert.equal(l.meta.detail, undefined, `${loc}: meta.detail omitted so README fallback is used`)
}
console.log('  [ok] manifest, locales and icon rules')

// 2. CI-safe offline unit & design tests
const t = spawnSync(process.execPath, ['--test', 'tests/unit.test.mjs', 'tests/design-audit.test.mjs'], { cwd: ROOT, stdio: 'inherit' })
assert.equal(t.status, 0, 'Unit tests failed')
console.log('  [ok] unit and design-audit tests')

// 3. npm pack dry-run (stdout separated from npm stderr notices)
function runNpmPackDryRun() {
  // On Windows Node 20.12+/24 spawning npm.cmd without shell throws EINVAL.
  // Prefer invoking npm-cli.js directly with process.execPath.
  const candidates = [
    process.env.npm_execpath && process.env.npm_execpath.endsWith('.js') ? process.env.npm_execpath : null,
    join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ].filter(Boolean)
  for (const cli of candidates) {
    if (existsSync(cli)) {
      return spawnSync(process.execPath, [cli, 'pack', '--dry-run', '--json'], { cwd: ROOT, encoding: 'utf8', shell: false })
    }
  }
  // Fallback: constant literal command (no user input) with shell on Windows.
  return spawnSync('npm pack --dry-run --json', { cwd: ROOT, encoding: 'utf8', shell: true })
}

const packRes = runNpmPackDryRun()
assert.equal(packRes.status, 0, `npm pack --dry-run failed:\n${packRes.stderr || packRes.stdout}`)
const packed = JSON.parse(packRes.stdout.trim())
const info = Array.isArray(packed) ? packed[0] : packed
const files = new Set(info.files.map(f => f.path))

const requiredFiles = [
  'package.json', 'index.js', 'client.js', 'cordis.patch.yml', 'icon.svg', 'README.md',
  'LICENSE', 'THIRD_PARTY_NOTICES.md', 'locale/en.json', 'locale/zh.json',
  'lib/presets.js', 'lib/model-inspect.js', 'lib/worker-manager.js', 'lib/downloader.js', 'lib/provider.js',
  'worker/tts-worker.cjs',
]
for (const f of requiredFiles) assert.ok(files.has(f), `Packed tarball missing required file: ${f}`)

for (const f of files) {
  assert.ok(!f.endsWith('.onnx') && !f.endsWith('voices.bin') && !f.endsWith('.tar.bz2'), `Model weight/archive must not be packed: ${f}`)
  assert.ok(!f.startsWith('tests/') && !f.startsWith('.github/'), `Test/workflow file should not be in package: ${f}`)
}
assert.ok(info.unpackedSize < 5_000_000, `Package unpacked size too large: ${info.unpackedSize}`)
console.log(`  [ok] npm pack dry-run: ${files.size} files, ${info.size} B tarball, ${info.unpackedSize} B unpacked`)

// 4. Tag/version consistency (release workflow)
const tag = process.env.TAG_NAME || ''
if (tag) {
  assert.equal(tag, `v${pkg.version}`, `Tag ${tag} does not match package.json version v${pkg.version}`)
  console.log(`  [ok] tag ${tag} matches package.json version`)
}

console.log('Release verification PASSED.')
