import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

interface PackageManifest {
  readonly name?: unknown
  readonly icon?: unknown
  readonly description?: unknown
  readonly exports?: Readonly<Record<string, unknown>>
  readonly files?: readonly string[]
}

interface LocaleFile {
  readonly meta?: {
    readonly title?: unknown
    readonly description?: unknown
  }
}

const manifest = JSON.parse(
  readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'),
) as PackageManifest
const iconPath = fileURLToPath(new URL('../icon.png', import.meta.url))
const bannerPath = fileURLToPath(new URL('../docs/naiwa-banner.png', import.meta.url))

describe('plugin icon', () => {
  test('declares the package-root icon and ships it with its license notice', () => {
    assert.equal(manifest.icon, './icon.png')
    assert.equal(manifest.exports?.['./icon'], './icon.png')
    assert.ok(manifest.files?.includes('icon.png'))
    assert.ok(manifest.files?.includes('THIRD-PARTY-NOTICES.md'))
  })

  test('is a PNG within the host metadata limits', () => {
    const stat = statSync(iconPath)
    assert.ok(stat.isFile())
    assert.ok(stat.size > 0 && stat.size <= 256 * 1024)

    const bytes = readFileSync(iconPath)
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    assert.equal(bytes.readUInt32BE(16), 256)
    assert.equal(bytes.readUInt32BE(20), 256)
  })

  test('ships the artwork license notice', () => {
    const notice = readFileSync(
      fileURLToPath(new URL('../THIRD-PARTY-NOTICES.md', import.meta.url)),
      'utf8',
    )
    assert.match(notice, /Copyright \(c\) 2026 Ti/)
    assert.match(notice, /MIT License/)
  })

  test('keeps the original plugin name and neutral description', () => {
    assert.equal(manifest.name, 'dsh-control-hub')
    assert.equal(manifest.description, 'Cross-session and workspace tools for DeepSeek Harness')
    assert.equal(manifest.exports?.['./locale/*.json'], './locale/*.json')
    assert.ok(manifest.files?.includes('locale'))

    for (const language of ['en', 'zh']) {
      const locale = JSON.parse(
        readFileSync(fileURLToPath(new URL(`../locale/${language}.json`, import.meta.url)), 'utf8'),
      ) as LocaleFile
      assert.equal(locale.meta?.title, undefined)
      assert.equal(typeof locale.meta?.description, 'string')
      assert.equal(String(locale.meta?.description).includes('奶蛙'), false)
    }
  })

  test('ships the Naiwa banner the README shows', () => {
    assert.ok(manifest.files?.includes('docs'))
    const stat = statSync(bannerPath)
    assert.ok(stat.isFile())
    assert.ok(stat.size > 0 && stat.size <= 5 * 1024 * 1024)

    const bytes = readFileSync(bannerPath)
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    assert.equal(bytes.readUInt32BE(16), 1200)
    assert.equal(bytes.readUInt32BE(20), 360)

    const readme = readFileSync(
      fileURLToPath(new URL('../README.md', import.meta.url)),
      'utf8',
    )
    assert.match(readme, /!\[[^\]]*\]\(docs\/naiwa-banner\.png\)/)
  })
})
