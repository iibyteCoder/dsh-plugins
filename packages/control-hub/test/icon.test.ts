import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

interface PackageManifest {
  readonly icon?: unknown
  readonly files?: readonly string[]
}

const manifest = JSON.parse(
  readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'),
) as PackageManifest
const iconPath = fileURLToPath(new URL('../icon.png', import.meta.url))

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
})
