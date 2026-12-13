import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { applyAppearance, resolveAppearance } from './appearance.mjs'

const png = readFileSync(new URL('./fixtures/logo.png', import.meta.url))
const pngDataUrl = (bytes) => 'data:image/png;base64,' + bytes.toString('base64')

test('bounded visual settings survive serialization and remount', () => {
  const raw = {
    firstVisitLayout: 'drawer',
    brandName: '  Second Store  ',
    logoDataUrl: pngDataUrl(png),
    surface: '#fff9f6',
    text: '#321e37',
    accent: '#5B3468',
    displayFont: 'Georgia',
    bodyFont: 'system-ui',
    radius: 0,
    permissions: { advertising: true },
    hideReject: true,
  }
  const theme = resolveAppearance(raw)
  assert.deepEqual(theme, {
    firstVisitLayout: 'drawer',
    brandName: 'Second Store',
    logoDataUrl: pngDataUrl(png),
    surface: '#fff9f6',
    text: '#321e37',
    accent: '#5b3468',
    displayFont: 'Georgia',
    bodyFont: 'system-ui',
    radius: 0,
  })
  assert.deepEqual(resolveAppearance(JSON.parse(JSON.stringify(theme))), theme)
  const tokens = new Map()
  applyAppearance({ style: { setProperty: (name, value) => tokens.set(name, value) } }, theme)
  assert.equal(tokens.get('--aw-accent'), '#5b3468')
  assert.equal(tokens.get('--aw-body-font'), 'system-ui, sans-serif')
  assert.equal(tokens.get('--aw-radius'), '0px')
})

test('invalid colors, fonts, radii or layouts keep the accessible defaults', () => {
  const defaults = resolveAppearance()
  for (const value of [null, true, [], 'drawer'])
    assert.deepEqual(resolveAppearance(value), defaults)
  assert.deepEqual(
    resolveAppearance({
      firstVisitLayout: 'fullscreen',
      brandName: 'long'.repeat(27),
      logoDataUrl: '//outside.invalid/brand.svg',
      surface: '#131313',
      text: '#dddddd',
      accent: '#ffffff',
      displayFont: 'url(https://example.invalid/font.woff2)',
      bodyFont: 'inherit',
      radius: 99,
    }),
    defaults
  )
  for (const radius of [-1, 17, '12', NaN, Infinity, 7.5])
    assert.equal(resolveAppearance({ radius }).radius, 8)
  assert.equal(resolveAppearance({ radius: 16 }).radius, 16)
  assert.equal(resolveAppearance({ surface: '#ffffff', accent: '#707070' }).accent, defaults.accent) // 4.95:1
  assert.equal(resolveAppearance({ surface: '#ffffff', accent: '#6f6f6f' }).accent, '#6f6f6f') // 5.02:1
})

test('only a bounded inline PNG is admitted into a notice', () => {
  const wide = Buffer.from(png)
  wide.writeUInt32BE(1025, 16)
  const flat = Buffer.from(png)
  flat.writeUInt32BE(0, 20)
  const oversized = Buffer.alloc(32 * 1024 + 1)
  png.copy(oversized)
  png.copy(oversized, oversized.length - 12, png.length - 12)
  for (const logoDataUrl of [
    '/brand/mark.png',
    'https://outside.invalid/logo.png',
    'data:image/svg+xml;base64,PHN2Zy8+',
    pngDataUrl(Buffer.from('<svg/>')),
    'data:image/jpeg;base64,' + png.toString('base64'),
    'data:image/png;base64,%%%',
    pngDataUrl(wide),
    pngDataUrl(flat),
    pngDataUrl(oversized),
    pngDataUrl(png.subarray(0, -12)),
    pngDataUrl(png) + '\n',
  ])
    assert.equal(resolveAppearance({ logoDataUrl }).logoDataUrl, null)
  assert.equal(resolveAppearance({ logoPath: '/existing-asset.png' }).logoDataUrl, null)
  assert.equal(resolveAppearance({ logoDataUrl: pngDataUrl(png) }).logoDataUrl, pngDataUrl(png))
})
