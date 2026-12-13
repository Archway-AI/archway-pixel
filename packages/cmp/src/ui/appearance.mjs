// Private family names resolve to local() faces in consent.css.
const fontStacks = new Map([
  ['Instrument Sans', '"AW CMP Instrument Sans", system-ui, sans-serif'],
  ['Instrument Serif', '"AW CMP Instrument Serif", Georgia, serif'],
  ['Wix Madefor Text', '"AW CMP Wix Madefor Text", Arial, sans-serif'],
  ['system-ui', 'system-ui, sans-serif'],
  ['Georgia', 'Georgia, serif'],
  ['Arial', 'Arial, sans-serif'],
  ['ui-serif', 'ui-serif, Georgia, serif'],
])

const pngPrefix = 'data:image/png;base64,'
const maxLogoBytes = 32 * 1024

/** @param {unknown} value */
function inlineLogo(value) {
  if (
    typeof value !== 'string' ||
    !value.startsWith(pngPrefix) ||
    value.length > pngPrefix.length + 4 * Math.ceil(maxLogoBytes / 3)
  )
    return null

  const encoded = value.slice(pngPrefix.length)
  let bytes
  try {
    bytes = atob(encoded)
  } catch {
    return null
  }
  if (
    bytes.length > maxLogoBytes ||
    !bytes.startsWith('\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR') ||
    !bytes.endsWith('\x00\x00\x00\x00IEND\xaeB\x60\x82') ||
    bytes.length < 57 ||
    btoa(bytes) !== encoded
  )
    return null

  const size = new DataView(
    Uint8Array.from(bytes.slice(16, 24), (char) => char.charCodeAt(0)).buffer
  )
  const width = size.getUint32(0),
    height = size.getUint32(4)
  return width >= 1 && width <= 1024 && height >= 1 && height <= 1024 ? value : null
}

/** @param {Document} doc @param {unknown} value */
export function createBrandLogo(doc, value) {
  const source = inlineLogo(value)
  if (!source) return null
  const logo = doc.createElement('img')
  logo.alt = ''
  logo.addEventListener('error', () => logo.remove(), { once: true })
  logo.src = source
  return logo
}

/** @param {unknown} value @param {string} fallback */
function hex(value, fallback) {
  return typeof value === 'string' && value.length === 7 && /^#[0-9a-f]{6}$/i.test(value)
    ? value.toLowerCase()
    : fallback
}

/** @param {string} color */
function luminance(color) {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const value = parseInt(color.slice(start, start + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** @param {unknown} value @param {string} fallback @param {number} background */
function foreground(value, fallback, background) {
  const color = hex(value, fallback)
  return (background + 0.05) / (luminance(color) + 0.05) >= 5 ? color : fallback
}

/**
 * Return the bounded visual settings that can be archived alongside a notice.
 * Region, disclosure copy, action labels and choices belong to the consent policy.
 * @param {unknown} [input]
 */
export function resolveAppearance(input) {
  const settings = /** @type {Record<string, unknown>} */ (
    input && typeof input === 'object' && !Array.isArray(input) ? input : {}
  )
  const candidate = hex(settings.surface, '#fafaf9')
  const surface = luminance(candidate) >= 0.85 ? candidate : '#fafaf9'
  const background = luminance(surface)
  const { brandName, radius } = settings
  return Object.freeze({
    firstVisitLayout: settings.firstVisitLayout === 'drawer' ? 'drawer' : 'sheet',
    brandName:
      typeof brandName === 'string' && brandName.trim().length <= 80 ? brandName.trim() : '',
    logoDataUrl: inlineLogo(settings.logoDataUrl),
    surface,
    text: foreground(settings.text, '#18181b', background),
    accent: foreground(settings.accent, '#114d48', background),
    displayFont:
      typeof settings.displayFont === 'string' && fontStacks.has(settings.displayFont)
        ? settings.displayFont
        : 'Instrument Serif',
    bodyFont:
      typeof settings.bodyFont === 'string' && fontStacks.has(settings.bodyFont)
        ? settings.bodyFont
        : 'Instrument Sans',
    radius:
      typeof radius === 'number' && Number.isInteger(radius) && radius >= 0 && radius <= 16
        ? radius
        : 8,
  })
}

/** Apply each validated property via CSSOM, including when inline style attributes are blocked by CSP.
 * @param {HTMLElement} element @param {unknown} [input]
 */
export function applyAppearance(element, input) {
  const theme = resolveAppearance(input)
  element.style.setProperty('--aw-surface', theme.surface)
  element.style.setProperty('--aw-text', theme.text)
  element.style.setProperty('--aw-accent', theme.accent)
  element.style.setProperty('--aw-on-accent', '#ffffff')
  element.style.setProperty(
    '--aw-display-font',
    /** @type {string} */ (fontStacks.get(theme.displayFont))
  )
  element.style.setProperty(
    '--aw-body-font',
    /** @type {string} */ (fontStacks.get(theme.bodyFont))
  )
  element.style.setProperty('--aw-radius', theme.radius + 'px')
  return theme
}
