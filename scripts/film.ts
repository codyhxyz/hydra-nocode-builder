// Films docs/demo.gif: the built app, driven like a person would, one screenshot per frame.
// The page's clock only moves between screenshots, so no frame is ever dropped. Needs ffmpeg.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hashOf, withApp } from '../e2e/app.ts'

const FPS = 15
/** Stands still by itself, so everything that moves is moved by the pointer. Few colors keep the file small. */
const SKETCH = `speed = 0

osc(9 /* slider 1 "stripes": 4 to 26 */, 0, 1.3)
  .modulate(noise(2.2), 0.08 /* slider 2 "melt": 0 to 0.7 */) /* pad 1 "melt" */
  .posterize(4, 1)
  .contrast(1.9)
  .out(o0)
`
const frames = mkdtempSync(join(tmpdir(), 'film-'))

await withApp(async ({ page, goto }) => {
  page.setDefaultTimeout(5000)
  await page.clock.install()
  await goto(hashOf(SKETCH))
  await page.evaluate(() => {
    const arrow = document.createElement('div')
    arrow.id = 'arrow'
    arrow.innerHTML = '<svg width="30" height="36" viewBox="0 0 20 24"><path d="M2 1v18l4.6-4.2 3 7 3.2-1.4-3-6.8H16z" fill="#fff" stroke="#000" stroke-width="1.6"/></svg>'
    arrow.style.cssText = 'position:fixed;left:0;top:0;z-index:99;pointer-events:none'
    arrow.popover = 'manual'
    arrow.style.margin = arrow.style.padding = arrow.style.border = '0'
    arrow.style.background = 'none'
    document.body.append(arrow)
    arrow.showPopover()
  })
  const camera = await page.context().newCDPSession(page)
  let taken = 0
  let at = { x: 700, y: 330 }
  const frame = async () => {
    await page.clock.runFor(1000 / FPS)
    const { data } = await camera.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })
    writeFileSync(join(frames, `${String(taken++).padStart(4, '0')}.png`), Buffer.from(data, 'base64'))
  }
  const hold = async (count: number) => {
    for (let i = 0; i < count; i++) await frame()
  }
  const place = async (x: number, y: number) => {
    await page.mouse.move(x, y)
    await page.evaluate(([x, y]) => ((document.querySelector('#arrow') as HTMLElement).style.translate = `${x}px ${y}px`), [x, y])
    at = { x, y }
  }
  /** Moves the pointer in `count` frames, starting and stopping gently. */
  const go = async (x: number, y: number, count: number) => {
    const from = at
    for (let i = 1; i <= count; i++) {
      const t = i / count
      const eased = t * t * (3 - 2 * t)
      await place(from.x + (x - from.x) * eased, from.y + (y - from.y) * eased)
      await frame()
    }
  }
  const middle = async (selector: string) => {
    const box = await page.locator(selector).first().boundingBox()
    if (!box) throw new Error(`${selector} is not on the page`)
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  const drag = async (path: [x: number, y: number, count: number][]) => {
    await page.mouse.down()
    for (const [x, y, count] of path) await go(x, y, count)
    await page.mouse.up()
  }

  await place(at.x, at.y)
  for (let i = 0; i < 12; i++) await page.clock.runFor(200)
  await hold(6)

  // A block goes in, and its number is turned.
  const geometry = await middle('.bar:has-text("geometry")')
  await go(geometry.x, geometry.y, 9)
  await page.mouse.down()
  await page.mouse.up()
  await hold(4)
  const tile = await middle('[data-tile="kaleid"]')
  await go(tile.x, tile.y, 6)
  const last = await page.locator('[data-stacks] [aria-label="contrast"]').first().boundingBox()
  if (!last) throw new Error('there is no contrast block')
  await drag([[last.x + 100, last.y + 6, 15]])
  const chain = await page.locator('[data-stacks]').innerText()
  if (!/posterize[^]*kaleid[^]*contrast/.test(chain)) throw new Error(`kaleid landed elsewhere: ${chain}`)
  await hold(6)
  const sides = await middle('[data-stacks] [aria-label="kaleid"] .slots')
  await go(sides.x, sides.y, 6)
  await drag([[sides.x + 48, sides.y, 14]])
  await hold(4)

  // Then it is played.
  const perform = await page.getByRole('button', { name: 'Perform' }).boundingBox()
  if (!perform) throw new Error('there is no Perform button')
  await go(perform.x + perform.width / 2, perform.y + perform.height / 2, 9)
  await page.mouse.down()
  await page.mouse.up()
  await hold(5)
  const [one, two] = [1280 / 4, (1280 / 4) * 3]
  await go(one, 470, 8)
  await drag([[one, 230, 13], [one, 420, 9]])
  await go(two, 520, 6)
  await drag([[two, 200, 15], [two, 330, 8]])
  await hold(2)
  const pad = await middle('.pad-face')
  await go(pad.x, pad.y, 7)
  for (let i = 0; i < 2; i++) {
    await page.mouse.down()
    await page.mouse.up()
    await hold(6)
  }

  // Everything is taken back, which is also where it began.
  await page.keyboard.press('p')
  await hold(4)
  const undo = await middle('button:text-is("Undo")')
  await go(undo.x, undo.y, 9)
  while (await page.getByRole('button', { name: 'Undo' }).isEnabled()) {
    await page.mouse.down()
    await page.mouse.up()
    await hold(4)
  }
  await go(700, 330, 9)
  console.log(`${taken} frames`)
})

const look = `fps=${FPS},scale=800:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(frames, '%04d.png'), '-vf', look, new URL('../docs/demo.gif', import.meta.url).pathname])
rmSync(frames, { recursive: true })
