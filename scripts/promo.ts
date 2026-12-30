// Films the promo: the built app, driven like a person would, cut to the beat of promo-music.py.
// The page's clock only moves between screenshots, so no frame is ever dropped. Needs ffmpeg and uv.
//
//   node --experimental-strip-types scripts/promo.ts                 all of it, into promo/
//   node --experimental-strip-types scripts/promo.ts landscape       or: square, story, stills
//   node --experimental-strip-types scripts/promo.ts landscape rough a small one to judge the cut by
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, rmSync } from 'node:fs'
import type { CDPSession, Page } from 'playwright'
import { hashOf, withApp } from '../e2e/app.ts'

const FPS = 60
/** Frames in a beat. A whole number, so that every cut is on one: 128.57 beats a minute. */
const BEAT = 28
/** The app's clock per frame. Its animation frames come every 16 ms, so this is exactly one of them. */
const TICK = 16

interface Size {
  width: number
  height: number
  scale: number
  /** How big the words are. */
  words: string
}
const FORMATS = {
  landscape: { width: 1280, height: 720, scale: 1.5, words: '--side: 88px; --edge: 5px; --name: 124px; --line: 46px' },
  square: { width: 864, height: 864, scale: 1.25, words: '--side: 48px; --edge: 5px; --name: 112px; --line: 38px' },
  // The narrowest the app gets before it becomes the one for phones, where the blocks cover the picture.
  story: { width: 765, height: 1360, scale: 24 / 17, words: '--side: 46px; --edge: 5px; --name: 100px; --line: 33px' },
} satisfies Record<string, Size>
type Format = keyof typeof FORMATS
/** The pictures that carry the words, by file name. */
const POSTERS: Record<string, Size> = {
  'landscape-1600x900': { ...FORMATS.landscape, scale: 1.25 },
  'square-1080x1080': FORMATS.square,
  'portrait-1080x1350': { ...FORMATS.square, height: 1080 },
  'story-1080x1920': FORMATS.story,
}

// The sketch, one block at a time

const SHAPE = 'shape(3, 0.3, 0.01)'
const REPEAT = '.repeat(6, 4)'
const SWIRL = '.modulateRotate(noise(1.2, 0.4), 2)'
const COLOR = '.mult(osc(4, 0.4, 2), 1)'
const MIRROR = '.kaleid(6)'
const TRAILS = '.add(src(o0).scale(1.04).rotate(0.03), 0.85)'
/** The same sketch with its sliders and pads. */
const PLAYED = `shape(3, 0.3, 0.01)
  .repeat(6 /* slider 1 "tiles": 2 to 12 */, 4 /* slider 1 "tiles": 2 to 8 */)
  .modulateRotate(noise(1.2, 0.4), 2 /* slider 2 "swirl": 0 to 5 */)
  .mult(osc(4 /* slider 3 "rainbow": 1 to 14 */, 0.4, 2), 1) /* pad 1 "color" */
  .kaleid(6 /* slider 4 "petals": 2 to 16 */) /* pad 2 "mirror" */
  .add(src(o0).scale(1.04).rotate(0.03), 0.85) /* pad 3 "trails" */
  .out(o0)`
const sketch = (...blocks: string[]): string => `${blocks.join('\n  ')}\n  .out(o0)\n`
const FINAL = sketch(SHAPE, REPEAT, SWIRL, COLOR, MIRROR, TRAILS)

/** 1 on every beat, and gone before the next. */
const THUMP = `Math.exp(-((time / ${(BEAT * TICK) / 1000}) % 1) * 5)`
/** After the drop: a look, and how many beats it stays. */
const CUTS: [code: string, beats: number][] = [
  [`osc(9, 0.25, 1.5)\n  .rotate(0.8)\n  .layer(src(o0).scale(() => 0.88 - 0.1 * ${THUMP}).rotate(0.07).mask(shape(4, 0.82)))\n  .out(o0)`, 2],
  [`osc(24, 0.15, 0)\n  .thresh(0.5, 0.02)\n  .modulate(noise(1.4, 0.4), () => 0.3 + 0.25 * ${THUMP})\n  .diff(shape(60, () => 0.5 + 0.25 * ${THUMP}, 0.01))\n  .mult(gradient(0.3).saturate(2), 1)\n  .out(o0)`, 2],
  [`osc(40, 0.12, 0.9)\n  .modulateRotate(osc(6), () => 1.4 + 0.5 * ${THUMP})\n  .kaleid(4)\n  .modulateKaleid(osc(4), 4)\n  .posterize(5, 0.8)\n  .saturate(1.6)\n  .out(o0)`, 2],
  [`noise(1.8, 0.4)\n  .modulate(noise(2.4), () => 0.4 + 0.3 * ${THUMP})\n  .thresh(0.08, 0.25)\n  .color(1.3, 0.35, 0.1)\n  .add(noise(3, 0.12).color(0.5, 0.05, 0.6), 0.8)\n  .out(o0)`, 2],
  [`osc(60, 0.05, 0.6)\n  .kaleid(50)\n  .diff(osc(60, -0.05, 0.6).kaleid(50).scrollX(() => 0.05 + 0.1 * ${THUMP}))\n  .saturate(1.6)\n  .out(o0)`, 1],
  [`noise(3, 0.5)\n  .colorama(1.6)\n  .pixelate(32, 18)\n  .modulateScale(osc(4, 0.3), () => 0.6 + 0.6 * ${THUMP})\n  .out(o0)`, 1],
  [`shape(3, 0.3, 0.01)\n  .repeat(6, 4)\n  .modulateRotate(noise(1.2, 0.4), () => 2 + ${THUMP})\n  .mult(osc(4, 0.4, 2), 1)\n  .add(src(o0).scale(0.95), 0.85)\n  .out(o0)`, 1],
  [`voronoi(9, 1.2, 0.7)\n  .color(0.1, 0.9, 0.8)\n  .add(osc(5, 0.2, 1.8).color(0.9, 0.2, 1), 0.6)\n  .modulateScale(osc(3), () => 0.4 + 0.5 * ${THUMP})\n  .kaleid(8)\n  .contrast(1.6)\n  .out(o0)`, 1],
  // Four cuts in a second are too many for bright pictures: more than three flashes can cause seizures. These stay dark in green, which is most of what makes a picture bright.
  ...[3, 5, 8, 14].map((sides): [string, number] => [`osc(14, 0.2, 1.3)\n  .modulate(noise(2.2, 0.3), 0.4)\n  .posterize(4, 1)\n  .kaleid(${sides})\n  .contrast(1.9)\n  .color(1, 0.35, 1)\n  .out(o0)`, 0.5]),
  [sketch(SHAPE, '.repeat(3, 3)', SWIRL, COLOR, MIRROR, '.add(src(o0).scale(0.95).rotate(0.05), 0.85)'), 2],
]

// What lies over the app: the words, the pointer and the fingers

interface Word {
  text: string
  tone: string
  /** The beat it lands on and the beat it goes, counted from the start of the film. */
  from: number
  to: number
  size?: 'name' | 'middle'
}
const HOOK = 0
const BUILD = 4
const DROP = 24
const SLAM = 32
const END = 48
const LAST = 58
const WORDS: Word[] = [
  { text: '11 blocks', tone: 'source', from: HOOK, to: BUILD, size: 'name' },
  { text: 'No code', tone: 'geometry', from: HOOK + 2, to: BUILD, size: 'name' },
  { text: 'Play it live', tone: 'color', from: DROP, to: DROP + 2, size: 'name' },
  { text: 'Sliders, pads, MIDI', tone: 'modulate', from: DROP + 4, to: DROP + 6, size: 'middle' },
  { text: 'Hydra blocks', tone: 'source', from: END, to: LAST + 1, size: 'name' },
  { text: 'Snap together a modular video synth', tone: 'geometry', from: END + 1, to: LAST + 1 },
  { text: 'Play it live', tone: 'color', from: END + 2, to: LAST + 1 },
  { text: 'hydra-blocks.codyh.xyz', tone: 'output', from: END + 4, to: LAST + 1 },
]

const OVERLAY = `
  #film { position: fixed; inset: 0; z-index: 99; pointer-events: none; overflow: hidden; }
  #film .words { position: absolute; inset: 0; display: grid; align-content: center; justify-items: start; padding: 0 var(--side); }
  #film .word { border: var(--edge) solid #000; border-radius: calc(var(--edge) * 4.4); color: #000; font-variation-settings: 'CASL' 1; margin-top: calc(var(--edge) * -1); transform-origin: 0 50%; }
  #film .name { font-size: var(--name); font-weight: 800; line-height: 1; letter-spacing: -0.02em; padding: 0.17em 0.36em 0.22em 0.3em; }
  #film .word { white-space: nowrap; }
  #film .middle { font-size: calc(var(--name) * 0.62); font-weight: 800; line-height: 1; letter-spacing: -0.02em; padding: 0.26em 0.5em 0.32em 0.44em; }
  #film .line { font-size: var(--line); font-weight: 700; line-height: 1.2; padding: 0.42em 0.9em 0.55em 0.8em; }
  #film .pointer { position: absolute; left: 0; top: 0; }
  #film .finger { position: absolute; left: 0; top: 0; width: 44px; height: 44px; margin: -22px; border-radius: 50%; background: rgb(255 255 255 / 0.55); border: 3px solid #fff; box-shadow: 0 0 0 2px #000; }
`

interface Shoot {
  page: Page
  goto: (hash: string) => Promise<void>
}

/** Opens a sketch as if it had been running for some beats. A whole number, so what thumps in it thumps with the music. */
async function open({ page, goto }: Shoot, code: string, bare: boolean, beats = 5): Promise<void> {
  await goto(hashOf(code))
  await page.evaluate((bare) => (window as unknown as Film).film.bare(bare), bare)
  for (let i = 0; i < beats * BEAT; i++) await page.clock.runFor(TICK)
}

async function film({ page, goto }: Shoot, format: Format, rough: boolean, out: string): Promise<void> {
  const size: Size = FORMATS[format]
  const every = rough ? 4 : 1
  const camera = await page.context().newCDPSession(page)
  await prepare(page, size)

  const video = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS / every), '-c:v', 'png', '-i', '-', ...(rough ? ['-vf', 'scale=iw/2:-2'] : []), '-c:v', 'libx264', '-preset', rough ? 'veryfast' : 'slow', '-crf', rough ? '24' : '20', '-pix_fmt', 'yuv420p', '-r', String(FPS / every), out], { stdio: ['pipe', 'inherit', 'inherit'] })
  const closed = once(video, 'close')

  let now = 0
  let at = { x: size.width * 0.62, y: size.height * 0.45 }
  const beat = (b: number) => Math.round(b * BEAT)

  /** One frame: the clock moves, the words take their place, and the picture is taken. */
  const frame = async () => {
    await page.clock.runFor(TICK)
    if (now % every === 0) {
      await page.evaluate(([words, b]) => (window as unknown as Film).film.words(words as Word[], b as number), [WORDS, now / BEAT] as const)
      const { data } = await camera.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true, clip: { x: 0, y: 0, width: size.width, height: size.height, scale: size.scale } })
      if (!video.stdin.write(Buffer.from(data, 'base64'))) await once(video.stdin, 'drain')
    }
    now++
  }
  /** Films until a beat, telling `act` how much of the way is done. */
  const until = async (b: number, act?: (share: number) => Promise<void> | void) => {
    const from = now
    const to = beat(b)
    if (to < from) throw new Error(`beat ${b} is over: the film is at ${now / BEAT}`)
    while (now < to) {
      await act?.((now - from + 1) / (to - from))
      await frame()
    }
  }
  const place = async (x: number, y: number) => {
    await page.mouse.move(x, y)
    await page.evaluate(([x, y]) => (window as unknown as Film).film.pointer(x as number, y as number), [x, y])
    at = { x, y }
  }
  const glide = (x: number, y: number) => {
    const from = at
    return async (t: number) => {
      const eased = t * t * (3 - 2 * t)
      await place(from.x + (x - from.x) * eased, from.y + (y - from.y) * eased)
    }
  }
  const boxOf = async (selector: string, which: 'first' | 'last' = 'first') => {
    const box = await page.locator(selector)[which]().boundingBox()
    if (!box) throw new Error(`${selector} is not on the page`)
    return { ...box, cx: box.x + box.width / 2, cy: box.y + box.height / 2 }
  }
  /** Scrolls what is in a strip into reach, over a few frames. */
  const reveal = async (selector: string, beats: number) => {
    const far = await page.locator(selector).first().evaluate((element) => {
      let strip = element.parentElement
      while (strip && !(strip.scrollWidth > strip.clientWidth + 2 && getComputedStyle(strip).overflowX !== 'visible')) strip = strip.parentElement
      if (!strip) return 0
      const [box, room] = [element.getBoundingClientRect(), strip.getBoundingClientRect()]
      if (box.left >= room.left + 8 && box.right <= room.right - 8) return 0
      strip.dataset.reveal = String(strip.scrollLeft)
      return box.left + box.width / 2 - (room.left + room.width * 0.6)
    })
    if (far === 0) return
    await until(now / BEAT + beats, (t) => page.evaluate((by) => {
      const strip = document.querySelector<HTMLElement>('[data-reveal]')
      if (strip) strip.scrollLeft = Number(strip.dataset.reveal) + by
    }, far * t * t * (3 - 2 * t)))
    await page.evaluate(() => delete document.querySelector<HTMLElement>('[data-reveal]')?.dataset.reveal)
  }
  const click = async () => {
    await page.mouse.down()
    await page.mouse.up()
  }
  const cutTo = (code: string, bare: boolean, beats?: number) => open({ page, goto }, code, bare, beats)
  /** Sets the numbers of the sketch to the ones it is filmed with, between two frames. */
  const tune = async (code: string) => {
    await page.evaluate((text) => {
      const data = new DataTransfer()
      data.setData('text/plain', text)
      window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    }, code)
    await page.locator('.code button', { hasText: 'Done' }).click()
    if (format !== 'landscape') await page.keyboard.press('c')
  }

  // The end of the story first: all eleven blocks at work.
  // It runs through its colors in ten beats, and these are its brightest.
  await cutTo(FINAL, true, 9)
  await until(BUILD)

  // Then from the start: one block, and one more on each of the big beats.
  await cutTo(sketch(SHAPE), false)
  // Only the wide picture has room for the code as well.
  if (format !== 'landscape') await page.keyboard.press('c')
  await place(at.x, at.y)
  const have = [SHAPE]
  const add = async (group: string, tile: string, tuned: string, land: number, hold: number, marks?: string) => {
    await until(hold)
    const tab = await boxOf(`.bar:has-text("${group}")`)
    const room = land - now / BEAT
    await until(now / BEAT + room * 0.3, glide(tab.cx, tab.cy))
    await click()
    await until(now / BEAT + 3 / BEAT)
    await reveal(`[data-tile="${tile}"]`, 5 / BEAT)
    const from = await boxOf(`[data-tile="${tile}"]`)
    await until(now / BEAT + room * 0.22, glide(from.cx, from.cy))
    await page.mouse.down()
    const under = await boxOf('[data-stacks] .stack > [data-block]', 'last')
    await until(land, glide(Math.min(under.x + 110, size.width - 40), Math.min(under.y + under.height + 8, size.height - 190)))
    await page.mouse.up()
    const names = await page.locator('[data-stacks]').innerText()
    if (!names.includes(tile)) throw new Error(`${tile} did not land: ${names}`)
    have.push(tuned)
    await tune(marks ?? sketch(...have))
  }
  await add('geometry', 'repeat', REPEAT, BUILD + 4, BUILD + 1.5)
  await add('modulate', 'modulateRotate', SWIRL, BUILD + 8, BUILD + 5.5)
  await add('blend', 'mult', COLOR, BUILD + 10, BUILD + 8.4)
  await add('geometry', 'kaleid', MIRROR, BUILD + 12, BUILD + 10.4)
  await add('blend', 'add', TRAILS, BUILD + 14, BUILD + 12.4, PLAYED)
  // From here on the picture has the screen.
  if (format === 'landscape') await page.keyboard.press('c')

  // A number is turned, further on each beat, and then it is time to play.
  const sides = await boxOf('[data-stacks] [aria-label="kaleid"] [data-number]')
  await until(BUILD + 15, glide(sides.x + sides.width * 0.24, sides.cy))
  await page.mouse.down()
  for (const [i, share] of [0.4, 0.3, 0.6, 0.45, 0.85].entries()) await until(BUILD + 15.75 + i * 0.75, glide(sides.x + sides.width * share, sides.cy))
  await page.mouse.up()
  const perform = await boxOf('button:text-is("Perform")')
  await until(DROP - 0.5, glide(perform.cx, perform.cy))
  await until(DROP)
  await click()

  // Played with four fingers.
  await page.evaluate(() => (window as unknown as Film).film.pointer(-99, -99))
  await until(DROP + 1 / BEAT)
  await play({ page, camera, until, now: () => now / BEAT })

  // Cut after cut, on the beat.
  for (const [code, beats] of CUTS) {
    const start = now / BEAT
    await cutTo(code, true)
    await until(start + beats)
  }
  await cutTo(FINAL, true, 7)
  await until(LAST)

  video.stdin.end()
  const [status] = await closed
  if (status !== 0) throw new Error(`ffmpeg ended with ${status}`)
}

/** Where a slider's hand is, from 0 to 1, by the beats since the drop. The music follows the first two. */
const HANDS: ((b: number) => number)[] = [
  (b) => 0.4 + 0.45 * Math.sin((b * Math.PI) / 2),
  (b) => 0.4 + 0.5 * Math.abs(Math.sin((b * Math.PI) / 4)) * (b % 1 < 0.5 ? 1 : 0.75),
  (b) => 0.25 + 0.6 * ((b / 8) % 1),
  (b) => [0.3, 0.85, 0.5, 1, 0.2, 0.7, 0.4, 0.95][Math.floor(b)] ?? 0.5,
]
const HITS: Record<number, number> = { 3: 2, 3.5: 2, 5: 1, 5.5: 1, 6: 3, 6.5: 3, 7: 2, 7.5: 2 }

async function play({ page, camera, until, now }: { page: Page; camera: CDPSession; until: (b: number, act?: (share: number) => Promise<void> | void) => Promise<void>; now: () => number }) {
  const tracks = await page.locator('.fader .track').evaluateAll((all) => all.map((e) => e.getBoundingClientRect()).map((r) => ({ x: r.x + r.width / 2, top: r.top, height: r.height })))
  if (tracks.length !== 4) throw new Error(`${tracks.length} sliders`)
  const levels = await page.locator('.fader').evaluateAll((all) => all.map((e) => Number(e.getAttribute('aria-valuenow'))))
  const fingers = tracks.map((track, id) => ({ ...track, id, share: levels[id] ?? 0, hand: HANDS[id] ?? (() => 0) }))
  const points = () => fingers.map(({ id, x, top, height, share }) => ({ id, x, y: top + height * (1 - share) }))
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: { x: number; y: number; id: number }[]) => camera.send('Input.dispatchTouchEvent', { type, touchPoints })
  await touch('touchStart', points())
  await until(SLAM, async () => {
    const b = now() - DROP
    for (const finger of fingers) finger.share += (finger.hand(b) - finger.share) * 0.22
    await touch('touchMove', points())
    await page.evaluate((all) => (window as unknown as Film).film.fingers(all), points())
    const pad = HITS[Math.round(b * BEAT) / BEAT]
    if (pad) await page.keyboard.press(String(pad))
  })
  await touch('touchEnd', [])
  await page.evaluate(() => (window as unknown as Film).film.fingers([]))
}

interface Film {
  film: {
    words: (all: Word[], beat: number) => void
    pointer: (x: number, y: number) => void
    fingers: (all: { x: number; y: number }[]) => void
    bare: (bare: boolean) => void
  }
}

/** Puts the words, the pointer and the fingers on every page that is opened from here on. */
async function prepare(page: Page, { scale, words }: Size): Promise<void> {
  // Unless it is paused, the clock also runs by itself while the pictures are taken.
  await page.clock.install({ time: 0 })
  await page.clock.pauseAt(1000)
  await page.addInitScript(
    ({ css, words, scale }) => {
      // The picture is drawn for the pixels of the film, which are finer than the page's.
      for (const side of ['innerWidth', 'innerHeight'] as const) {
        const real = side === 'innerWidth' ? () => document.documentElement.clientWidth : () => document.documentElement.clientHeight
        Object.defineProperty(window, side, { get: () => Math.round(real() * scale) })
      }
      let root: HTMLElement | null = null
      const layer = (): HTMLElement => {
        if (root) return root
        document.head.insertAdjacentHTML('beforeend', `<style>${css} #film.bare ~ *, body.bare #app { visibility: hidden !important }</style>`)
        document.body.insertAdjacentHTML('beforeend', `<div id="film" style="${words}"><div class="words"></div><div class="fingers"></div><div class="pointer"></div></div>`)
        root = document.querySelector('#film') as HTMLElement
        const pointer = root.querySelector('.pointer') as HTMLElement
        pointer.innerHTML = '<svg width="34" height="41" viewBox="0 0 20 24"><path d="M2 1v18l4.6-4.2 3 7 3.2-1.4-3-6.8H16z" fill="#fff" stroke="#000" stroke-width="1.6"/></svg>'
        pointer.style.translate = '-99px -99px'
        return root
      }
      const film: Film['film'] = {
        words(all, beat) {
          const box = layer().querySelector('.words') as HTMLElement
          // Those that are still to come already have their place, so nothing moves when they land.
          const here = all.filter((w) => beat < w.to && all.some((v) => v.to === w.to && beat >= v.from))
          const key = here.map((w) => w.text).join()
          if (box.dataset.key !== key) {
            box.dataset.key = key
            box.innerHTML = here.map((w) => `<div class="word ${w.size ?? 'line'}" style="background: var(--${w.tone})">${w.text}</div>`).join('')
          }
          for (const [i, w] of here.entries()) {
            // It snaps in like a block: a little too big, then right. The very first one is there at once.
            const since = (beat - w.from) * 28
            const pop = w.from === 0 ? 1 : since < 7 ? 1 + 0.22 * Math.cos((since / 7) * (Math.PI / 2)) ** 2 : 1
            const element = box.children[i] as HTMLElement
            element.style.visibility = since < 0 ? 'hidden' : 'visible'
            element.style.transform = `scale(${pop})`
          }
        },
        pointer(x, y) {
          ;(layer().querySelector('.pointer') as HTMLElement).style.translate = `${x}px ${y}px`
        },
        fingers(all) {
          ;(layer().querySelector('.fingers') as HTMLElement).innerHTML = all.map((f) => `<div class="finger" style="translate: ${f.x}px ${f.y}px"></div>`).join('')
        },
        bare(bare) {
          layer()
          document.body.classList.toggle('bare', bare)
        },
      }
      ;(window as unknown as Film).film = film
    },
    { css: OVERLAY, words, scale },
  )
}

/** The end card as pictures, and the app itself. */
async function stills(into: string): Promise<void> {
  /** When it is pink and violet, which the words stand out from. */
  const pink = 13
  for (const [name, size] of Object.entries(POSTERS)) {
    await withApp(async ({ page, goto }) => {
      await prepare(page, size)
      await open({ page, goto }, FINAL, true, pink)
      await page.evaluate(([words, beat]) => (window as unknown as Film).film.words(words as Word[], beat as number), [WORDS, LAST] as const)
      await page.screenshot({ path: `${into}${name}.png` })
    }, size, size.scale)
  }
  const desk = { ...FORMATS.landscape, scale: 2 }
  await withApp(async ({ page, goto }) => {
    await prepare(page, desk)
    await open({ page, goto }, PLAYED, false, pink)
    await page.keyboard.press('c')
    await page.clock.runFor(TICK)
    await page.screenshot({ path: `${into}screenshot-blocks.png` })
    await page.locator('button:text-is("Perform")').click()
    for (let i = 0; i < BEAT; i++) await page.clock.runFor(TICK)
    await page.screenshot({ path: `${into}screenshot-perform.png` })
  }, desk, desk.scale)
}

const root = new URL('../', import.meta.url).pathname
const [what = 'all', how] = process.argv.slice(2)
const formats = (Object.keys(FORMATS) as Format[]).filter((f) => what === 'all' || what === f)
if (formats.length === 0 && what !== 'stills') throw new Error(`there is no ${what}`)
mkdirSync(`${root}promo/video`, { recursive: true })
mkdirSync(`${root}promo/images`, { recursive: true })

if (what === 'all' || what === 'stills') await stills(`${root}promo/images/`)

const music = `${root}promo/video/music.wav`
if (formats.length > 0) execFileSync('uv', ['run', '-q', `${root}scripts/promo-music.py`, music], { stdio: 'inherit' })
for (const format of formats) {
  const size: Size = FORMATS[format]
  const silent = `${root}promo/video/${format}-silent.mp4`
  const name = how === 'rough' ? `${format}-rough` : `${format}-${Math.round(size.width * size.scale)}x${Math.round(size.height * size.scale)}`
  await withApp(async (app) => {
    app.page.setDefaultTimeout(5000)
    await film(app, format, how === 'rough', silent)
  }, size, size.scale)
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', silent, '-i', music, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', `${root}promo/video/${name}.mp4`], { stdio: 'inherit' })
  rmSync(silent)
  console.log(name)
}
rmSync(music, { force: true })
