/**
 * Makes every icon file from the SVGs in public/brand. Run `npm run icons` after changing one,
 * and commit the result. The build does not run this.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { Resvg } from '@resvg/resvg-js'

const RED = '#C8102E'
const root = new URL('../../public/', import.meta.url)
const svg = (name) => readFile(new URL(`brand/${name}.svg`, root), 'utf8')

const [favicon, appIcon, symbol, wordmark] = await Promise.all(
  ['favicon', 'app-icon', 'logo-symbol-white', 'logo-wordmark'].map(svg),
)

/** Drawn straight at its final size, so nothing is blurred by shrinking a bigger picture. */
const png = (source, width) => new Resvg(source, { fitTo: { mode: 'width', value: width } }).render().asPng()

/** Puts a drawing in the middle of a plain background. */
const centred = (source, { width, height, background, size }) => {
  const [, x, y, w, h] = /viewBox="(\S+) (\S+) (\S+) (\S+)"/.exec(source).map(Number)
  const scale = size / w
  const inner = source.replace(/^[\s\S]*?<svg[^>]*>|<\/svg>\s*$/g, '')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">
    <rect width="${width}" height="${height}" fill="${background}"/>
    <g transform="translate(${(width - size) / 2 - x * scale} ${(height - h * scale) / 2 - y * scale}) scale(${scale})">${inner}</g>
  </svg>`
}
const onRed = (size) => centred(symbol, { width: 512, height: 512, background: RED, size })

/** An .ico file is a small index followed by ordinary PNGs. */
const ico = (sizes) => {
  const images = sizes.map((size) => png(favicon, size))
  const index = Buffer.alloc(6 + 16 * sizes.length)
  index.writeUInt16LE(1, 2)
  index.writeUInt16LE(sizes.length, 4)
  let offset = index.length
  images.forEach((image, i) => {
    const at = 6 + 16 * i
    index.writeUInt8(sizes[i], at)
    index.writeUInt8(sizes[i], at + 1)
    index.writeUInt16LE(1, at + 4)
    index.writeUInt16LE(32, at + 6)
    index.writeUInt32LE(image.length, at + 8)
    index.writeUInt32LE(offset, at + 12)
    offset += image.length
  })
  return Buffer.concat([index, ...images])
}

const files = {
  // Browsers ask for /favicon.ico by themselves, so it stays at the top.
  'favicon.ico': ico([16, 32, 48]),
  'icons/favicon-32.png': png(favicon, 32),
  // iPhones round the corners themselves and paint see-through ones black, so this one is a full square.
  'icons/apple-touch-icon.png': png(onRed(512 * 0.7), 180),
  'icons/icon-192.png': png(appIcon, 192),
  'icons/icon-512.png': png(appIcon, 512),
  // Android may cut this to a circle. At 53% wide, even the symbol's corners stay in the middle 66%.
  'icons/icon-maskable-512.png': png(onRed(512 * 0.53), 512),
  'icons/og-image.png': png(centred(wordmark, { width: 1200, height: 630, background: '#fff', size: 820 }), 1200),
}

await mkdir(new URL('icons/', root), { recursive: true })
for (const [name, data] of Object.entries(files)) {
  await writeFile(new URL(name, root), data)
  console.log(`${name}  ${(data.length / 1024).toFixed(1)} kB`)
}
