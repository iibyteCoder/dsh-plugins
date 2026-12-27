import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

interface PackageManifest {
  readonly icon?: unknown
  readonly description?: unknown
  readonly exports?: Readonly<Record<string, unknown>>
  readonly files?: readonly string[]
}

const manifest = JSON.parse(
  readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'),
) as PackageManifest
const iconPath = fileURLToPath(new URL('../icon.png', import.meta.url))
const bannerPath = fileURLToPath(new URL('../docs/naiwa-banner.png', import.meta.url))

describe('plugin icon', () => {
  test('declares the package-root icon and ships it with its license notice', () => {
    assert.equal(manifest.icon, './icon.png')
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

  test('exports localized titles and descriptions with the Naiwa theme', () => {
    assert.equal(manifest.exports?.['./locale/*.json'], './locale/*.json')
    assert.ok(manifest.files?.includes('locale'))
    assert.match(String(manifest.description), /Naiwa/)

    const zh = JSON.parse(
      readFileSync(fileURLToPath(new URL('../locale/zh.json', import.meta.url)), 'utf8'),
    ) as { readonly meta?: { readonly title?: unknown; readonly description?: unknown } }
    const en = JSON.parse(
      readFileSync(fileURLToPath(new URL('../locale/en.json', import.meta.url)), 'utf8'),
    ) as { readonly meta?: { readonly title?: unknown; readonly description?: unknown } }

    assert.equal(zh.meta?.title, '奶蛙控制枢纽')
    assert.match(String(zh.meta?.description), /奶蛙/)
    assert.equal(en.meta?.title, 'Naiwa control hub')
    assert.match(String(en.meta?.description), /Naiwa/)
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
    assert.match(readme, /!\[[^\]]*奶蛙[^\]]*\]\(docs\/naiwa-banner\.png\)/)
  })
})
