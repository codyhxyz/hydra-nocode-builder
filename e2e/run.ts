// Drives the built app the way a person does and checks the picture, not only the state.
// The sketch runs at speed 0, so the picture stands still and every changed pixel comes from an edit.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { CATALOGUE } from '../src/core/catalogue.ts'
import { STARTERS } from '../src/core/starters.ts'
import { differenceOf, hashOf, steps, withApp, type App } from './app.ts'

const OUT = new URL('./out/', import.meta.url).pathname
mkdirSync(OUT, { recursive: true })

const SKETCH = `speed = 0

osc(12, 0.1, 1.2)
  .rotate(0.4)
  .modulate(noise(3), 0.2)
  .out(o0)
`

await withApp(async (app: App) => {
  const { page, goto, complaints } = app
  /** The part of the picture that no block, code or palette covers. */
  const clip = { x: 440, y: 260, width: 520, height: 330 }
  const settle = () => page.waitForTimeout(250)
  /** All of the picture between the blocks and the code, for blocks that only change its edges. */
  const tall = { x: 360, y: 50, width: 560, height: 580 }
  const picture = async (area = clip): Promise<string> => {
    await page.mouse.move(700, 20)
    await settle()
    return (await page.screenshot({ clip: area })).toString('base64')
  }
  const difference = (a: string, b: string) => differenceOf(page, a, b)
  const code = async () => (await page.locator('.code pre').innerText()).replace(/\n+/g, '\n').trim()
  const centre = async (selector: string) => {
    const box = await page.locator(selector).first().boundingBox()
    assert(box, `${selector} is not on the page`)
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, ...{ left: box.x, top: box.y, bottom: box.y + box.height, width: box.width } }
  }
  const group = async (name: string) => {
    await page.locator('.bar', { hasText: name }).click()
    await page.waitForTimeout(700)
  }
  const drag = async (from: { x: number; y: number }, to: { x: number; y: number }, before?: () => Promise<void>) => {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 8, from.y - 8, { steps: 2 })
    await page.mouse.move(to.x, to.y, { steps: 8 })
    await before?.()
    await page.mouse.up()
  }
  const step = steps(complaints)

  await step('opens on a sketch that is moving', async () => {
    await goto()
    const first = await picture()
    await page.waitForTimeout(600)
    const moved = await difference(first, await picture())
    assert(moved > 0.05, `only ${moved} of the picture moved`)
  })

  await goto(hashOf(SKETCH))
  const start = await picture()
  const startCode = await code()
  await step('stands still at speed 0', async () => assert.equal(await difference(start, await picture()), 0))

  await step('a block dragged from the palette lands where it is dropped', async () => {
    await group('geometry')
    const rotate = await centre('[data-stacks] [aria-label="rotate"]')
    const shot = page.screenshot.bind(page)
    await drag(await centre('[data-tile="kaleid"]'), { x: rotate.left + 40, y: rotate.bottom + 16 }, async () => {
      await settle()
      assert.match(await code(), /rotate\(0\.4\)\s+\.kaleid\(4\)/, 'the code does not preview the drop')
      await shot({ path: `${OUT}drag.png` })
    })
    assert.equal(await code(), startCode.replace('.rotate(0.4)', '.rotate(0.4)\n  .kaleid(4)'))
    assert((await difference(start, await picture())) > 0.2)
  })

  await step('a dragged number changes the picture', async () => {
    const before = await picture()
    const sides = await centre('[data-stacks] [aria-label="kaleid"] [data-number]')
    await page.mouse.move(sides.x, sides.y)
    await page.mouse.down()
    await page.mouse.move(sides.x + 60, sides.y, { steps: 6 })
    await page.mouse.up()
    // 60 pixels of a box this wide, on an axis from 1 to 24.
    assert.match(await code(), new RegExp(`\\.kaleid\\(${Math.round(4 + (60 / sides.width) * 23)}\\)`))
    assert((await difference(before, await picture())) > 0.1)
  })

  await step('one undo takes back the whole number drag', async () => {
    await page.keyboard.press('Meta+z')
    assert.match(await code(), /\.kaleid\(4\)/)
  })

  await step('a source dropped into a modulate block replaces what it holds', async () => {
    const before = await picture()
    await group('source')
    await drag(await centre('[data-tile="voronoi"]'), await centre('[data-stacks] [aria-label="modulate"] [aria-label="noise"]'))
    assert.match(await code(), /\.modulate\(voronoi\(5\), 0\.2\)/)
    assert((await difference(before, await picture())) > 0.1)
  })

  await step('a chain nests inside a modulate block', async () => {
    const before = await picture()
    await group('geometry')
    const inner = await centre('[data-stacks] [aria-label="modulate"] [aria-label="voronoi"]')
    await drag(await centre('[data-tile="repeat"]'), { x: inner.left + 40, y: inner.bottom + 14 })
    assert.match(await code(), /\.modulate\(voronoi\(5\)\.repeat\(3\), 0\.2\)/)
    assert((await difference(before, await picture())) > 0.1)
    await page.screenshot({ path: `${OUT}nested.png` })
  })

  await step('a stack pulled out of a mouth leaves it empty, and the block sits out', async () => {
    const inner = await centre('[data-stacks] [aria-label="modulate"] [aria-label="voronoi"]')
    await drag({ x: inner.left + 12, y: inner.top + 14 }, await centre('.strip'))
    assert.match(await code(), /\/\/ \.modulate\(undefined, 0\.2\)/)
    await page.screenshot({ path: `${OUT}empty-mouth.png` })
    await group('source')
    await drag(await centre('[data-tile="osc"]'), await centre('[data-mouth]'))
    assert.match(await code(), /\.modulate\(osc\(10, 0\.1, 1\.2\), 0\.2\)/)
  })

  await step('undo goes all the way back, redo returns', async () => {
    const latest = await code()
    for (let i = 0; i < 5; i++) await page.keyboard.press('Meta+z')
    assert.equal(await code(), startCode)
    assert.equal(await difference(start, await picture()), 0)
    for (let i = 0; i < 5; i++) await page.keyboard.press('Meta+Shift+z')
    assert.equal(await code(), latest)
    for (let i = 0; i < 5; i++) await page.keyboard.press('Meta+z')
  })

  await step('a number block drops into a number slot and moves the picture', async () => {
    await group('number')
    await drag(await centre('[data-tile="mouse"]'), await centre('[data-stacks] [aria-label="rotate"] [data-slot]'))
    assert.match(await code(), /\.rotate\(\(\) => mouse\.x \/ width \* 0\.4 \+ 0\.2\)/)
    await page.mouse.move(460, 300)
    await settle()
    const left = (await page.screenshot({ clip })).toString('base64')
    await page.mouse.move(1200, 300)
    await settle()
    assert((await difference(left, (await page.screenshot({ clip })).toString('base64'))) > 0.1)
    await page.screenshot({ path: `${OUT}mover.png` })
    await page.keyboard.press('Meta+z')
  })

  await step('blocks are reordered and removed by dragging', async () => {
    const [rotate, modulate] = [await centre('[data-stacks] [aria-label="rotate"]'), await centre('[data-stacks] [aria-label="modulate"]')]
    await drag({ x: rotate.left + 60, y: rotate.top + 14 }, { x: rotate.left + 60, y: modulate.bottom + 14 })
    assert.match(await code(), /\.modulate\(noise\(3\), 0\.2\)\s+\.rotate\(0\.4\)/)
    const moved = await centre('[data-stacks] [aria-label="rotate"]')
    await drag({ x: moved.left + 60, y: moved.top + 14 }, await centre('.strip'))
    assert.doesNotMatch(await code(), /rotate/)
    await page.keyboard.press('Meta+z')
    await page.keyboard.press('Meta+z')
    assert.equal(await code(), startCode)
  })

  await step('the keyboard alone can build', async () => {
    await page.keyboard.press('/')
    await page.keyboard.type('mirror')
    await page.keyboard.press('Enter')
    assert.match(await code(), /\.kaleid\(4\)/)
    await page.keyboard.press('Escape')
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowUp')
    assert.match(await code(), /\.kaleid\(5\)/)
    await page.keyboard.press('Enter')
    await page.keyboard.type('7')
    await page.keyboard.press('Enter')
    assert.match(await code(), /\.kaleid\(7\)/)
    await page.keyboard.press('Escape')
    await page.keyboard.press('m')
    assert.match(await code(), /\/\/ \.kaleid\(7\)/)
    await page.keyboard.press('Alt+ArrowUp')
    assert.match(await code(), /\/\/ \.kaleid\(7\)\s+\.modulate/)
    await page.keyboard.press('Backspace')
    assert.equal(await code(), startCode)
  })

  await step('pasted code becomes blocks, and what has no block is named', async () => {
    const paste = (text: string) => page.evaluate((t) => (navigator.clipboard.writeText(t)), text).then(() => page.keyboard.press('Meta+v'))
    await page.locator('body').press('Escape')
    await paste('let x = 3\nvoronoi(x, 0.3).wobble(2).kaleid(5).out()')
    await page.locator('.issues').waitFor()
    const issues = await page.locator('.issues').innerText()
    assert.match(issues, /No block for named values/)
    assert.match(issues, /Hydra has no function wobble/)
    assert.equal(await page.locator('[data-stacks] [aria-label="voronoi"]').count(), 0, 'it was used without asking')
    await page.screenshot({ path: `${OUT}issues.png` })
    await page.getByRole('button', { name: 'Use the rest' }).click()
    assert.equal(await page.locator('[data-stacks] [aria-label="voronoi"]').count(), 1)
    await page.getByRole('button', { name: 'Done' }).click()
    assert.equal(await code(), 'voronoi(5)\n  .kaleid(5)\n  .out(o0)')
  })

  await step('a link brings the same sketch back, here and in Hydra', async () => {
    await page.getByRole('button', { name: 'Copy link' }).click()
    const link = await page.evaluate(() => navigator.clipboard.readText())
    await goto(new URL(link).hash)
    assert.equal(await code(), 'voronoi(5)\n  .kaleid(5)\n  .out(o0)')
    // Hydra itself is not visited: the address is checked against what its editor decodes.
    await page.context().route('https://hydra.ojack.xyz/**', (route) => route.fulfill({ body: 'ok' }))
    const popup = page.waitForEvent('popup')
    await page.getByRole('button', { name: 'Open in Hydra' }).click()
    const url = new URL((await popup).url())
    await (await popup).close()
    assert.equal(url.origin, 'https://hydra.ojack.xyz')
    assert.equal(decodeURIComponent(atob(url.searchParams.get('code') ?? '')), 'voronoi(5)\n  .kaleid(5)\n  .out(o0)\n')
  })

  await step('a second output feeds the first', async () => {
    await page.getByRole('button', { name: '+ o1' }).click()
    assert.match(await code(), /noise\(4, 0\.2\)\s+\.out\(o1\)/)
    const stacks = page.locator('.stacks')
    await stacks.getByRole('button', { name: 'Mix into o0' }).click()
    assert.match(await code(), /\.blend\(src\(o1\), 0\.5\)\s+\.out\(o0\)/)
    assert.equal(await stacks.getByRole('button', { name: 'Mix into o0' }).count(), 0)
    await page.getByRole('button', { name: 'Undo' }).click()
    assert.doesNotMatch(await code(), /src\(o1\)/)
    await stacks.getByRole('button', { name: 'Show all' }).click()
    assert.match(await code(), /render\(\)/)
    await stacks.getByRole('button', { name: 'Show o0' }).click()
    assert.doesNotMatch(await code(), /render\(/)
    await group('source')
    await drag(await centre('[data-tile="src o1"]'), await centre('[data-stacks] [aria-label="voronoi"]'))
    assert.match(await code(), /src\(o1\)\s+\.kaleid\(5\)\s+\.out\(o0\)/)
    await stacks.evaluate((el) => el.scrollTo(0, 9999))
    await stacks.getByRole('button', { name: 'Show o1' }).click()
    assert.match(await code(), /render\(o1\)/)
    await page.screenshot({ path: `${OUT}outputs.png` })
  })

  await step('the sketch is still there after a reload', async () => {
    const before = await code()
    await page.waitForTimeout(400)
    await goto()
    assert.equal(await code(), before)
  })

  await step('every Hydra function compiles on the graphics card', async () => {
    await page.getByRole('button', { name: 'Edit', exact: true }).click()
    for (const def of CATALOGUE.values()) {
      const inside = [...(def.takesTexture ? ['o0'] : def.takesChain ? ['noise(3)'] : []), ...def.params.map((_, i) => (i % 2 ? '() => Math.sin(time) + 2' : '[1, 2].smooth()'))].join(', ')
      await page.locator('.code textarea').fill(def.kind === 'source' ? `${def.name}(${inside}).out()` : `osc(12).${def.name}(${inside}).out()`)
      await page.waitForTimeout(60)
      assert.equal(await page.locator('.message.problem').count(), 0, `${def.name}: ${await page.locator('.message.problem').allInnerTexts()}`)
      assert.equal(await page.locator('.issues').count(), 0, `${def.name} was not read`)
    }
    await page.getByRole('button', { name: 'Done' }).click()
  })

  await step('every block in the palette changes the big picture, as it comes', async () => {
    await goto(hashOf(SKETCH))
    const before = await picture(tall)
    const weak: string[] = []
    const waits = ['camera', 'screen'] // They need a person to agree first.
    for (const name of await page.locator('[data-tile]').evaluateAll((tiles) => tiles.map((t) => (t as HTMLElement).dataset.tile ?? ''))) {
      if (!CATALOGUE.has(name) || waits.includes(name)) continue
      await page.locator(`[data-tile="${name}"]`).first().evaluate((tile: HTMLElement) => tile.click())
      const after = await picture(tall)
      const changed = await difference(before, after)
      const { light } = await levels(app)
      if (changed < 0.03 || light < 0.03) weak.push(`${name}: changed ${changed.toFixed(3)}, light ${light.toFixed(3)}`)
      await page.keyboard.press('ControlOrMeta+z')
    }
    assert.deepEqual(weak, [])
  })

  /** Headless Chromium cannot refuse a camera, so the refusal is the error the standard gives for one. */
  const refuseOnce = () =>
    page.evaluate(() => {
      const { mediaDevices } = navigator
      const real = mediaDevices.getUserMedia.bind(mediaDevices)
      mediaDevices.getUserMedia = () => {
        mediaDevices.getUserMedia = real
        return Promise.reject(new DOMException('Permission denied', 'NotAllowedError'))
      }
    })
  const block = (name: string) => page.locator(`[data-stacks] [aria-label="${name}"]`).first()
  const CAMERA = 'speed = 0\ns0.initCam()\nsrc(s0).out(o0)\n'

  await step('a camera waits for a click, says when it is refused, and runs when it is allowed', async () => {
    await goto(hashOf(CAMERA))
    const start = block('src').getByRole('button', { name: 'Start camera' })
    await start.waitFor()
    assert.equal(await block('src').locator('.problem').count(), 0)
    assert((await levels(app)).light < 0.01)
    await refuseOnce()
    await start.click()
    await block('src').locator('.problem', { hasText: 'Not allowed' }).waitFor()
    await start.click()
    // Gone once the camera is on. Until then it says Starting.
    await block('src').locator('.start').waitFor({ state: 'detached' })
    // The first frame takes as long as the camera needs, which on a busy computer is a while.
    for (let i = 0; (await levels(app)).light <= 0.1; i++) {
      assert(i < 40, 'the camera is black')
      await settle()
    }
    const first = await picture()
    await page.waitForTimeout(500)
    assert((await difference(first, await picture())) > 0.001, 'the camera stands still')
    await page.screenshot({ path: `${OUT}camera.png` })
  })

  await step('a shared screen shows up', async () => {
    // A drawn stream stands in for the screen: the real one would ask the person in front of it.
    await page.evaluate(() => {
      navigator.mediaDevices.getDisplayMedia = () => {
        const canvas = Object.assign(document.createElement('canvas'), { width: 320, height: 180 })
        const context = canvas.getContext('2d') as CanvasRenderingContext2D
        context.fillStyle = '#3f8'
        const stream = canvas.captureStream(30)
        setInterval(() => context.fillRect(0, 0, 320, 180), 30)
        return Promise.resolve(stream)
      }
    })
    await group('source')
    await page.locator('[data-tile="screen"]').click()
    await page.waitForTimeout(600)
    assert((await levels(app)).light > 0.4)
  })

  await step('a picture comes from a file, and a bad address says so', async () => {
    await goto(hashOf('speed = 0\nosc(12).out(o0)\n'))
    await group('source')
    await page.locator('[data-tile="image"]').click()
    const card = await picture()
    await block('src').locator('input[type="file"]').setInputFiles(new URL('../public/starters/silk.jpg', import.meta.url).pathname)
    await page.waitForTimeout(500)
    const silk = await picture()
    assert((await difference(card, silk)) > 0.3)
    await page.screenshot({ path: `${OUT}image.png` })
    await goto(hashOf('speed = 0\ns0.initImage("data:image/png;base64,AAAA")\nsrc(s0).out(o0)\n'))
    await block('src').locator('.problem', { hasText: 'This picture cannot be loaded' }).waitFor()
  })

  await step('the microphone says when it is refused, and moves the picture when it is allowed', async () => {
    await goto(hashOf(SKETCH))
    await group('number')
    await refuseOnce()
    await drag(await centre('[data-tile="sound"]'), await centre('[data-stacks] [aria-label="rotate"] [data-slot]'))
    assert.match(await code(), /a\.fft\[0\]/)
    await page.locator('.mover .problem', { hasText: 'Not allowed' }).waitFor()
    await page.getByRole('button', { name: 'Start microphone' }).click()
    await page.getByRole('button', { name: 'Start microphone' }).waitFor({ state: 'detached' })
    // Chromium's made-up microphone gives a short beep once a second, which screenshots can miss.
    const { light, most } = await watchPicture(page, 3000)
    assert(light > 0.1, 'the picture is black')
    assert(most > 0.02, `the beeps moved the picture by ${most}`)
  })

  /** Where the bar of a number ends, in pixels from the left edge of its box. */
  const barOf = (selector: string) =>
    page.locator(selector).first().evaluate((box) => {
      const bar = box.querySelector('.number-fill')?.getBoundingClientRect()
      return bar ? bar.right - bar.left : -1
    })
  const ANGLE = '[data-stacks] [aria-label="rotate"] [data-number]'
  /** The first number of the code's rotate. */
  const angle = async () => Number(/rotate\((-?[\d.]+)/.exec(await code())?.[1])

  await step('the bar of a number goes exactly as far as the pointer, and stops at the ends', async () => {
    await goto(hashOf(SKETCH))
    const box = await centre(ANGLE)
    const from = await barOf(ANGLE)
    await page.mouse.move(box.left + 20, box.y)
    await page.mouse.down()
    for (const by of [10, 25, 40, -15]) {
      await page.mouse.move(box.left + 20 + by, box.y + 9)
      await settle()
      const went = (await barOf(ANGLE)) - from
      assert(Math.abs(went - by) < 0.6, `the bar went ${went} for ${by}`)
    }
    await page.mouse.move(box.left + box.width + 300, box.y)
    await settle()
    assert.equal(await angle(), 3.14)
    // Back over the end by 30: the bar is where it would be had there been no end.
    await page.mouse.move(box.left + 20 + (box.width - from) - 30, box.y)
    await settle()
    const back = await barOf(ANGLE)
    assert(Math.abs(back - (box.width - 30)) < 0.6, `${back} of ${box.width}`)
    await page.mouse.up()
  })

  await step('dragging down over a number leaves it alone', async () => {
    const before = await code()
    const box = await centre(ANGLE)
    await page.mouse.move(box.x, box.y)
    await page.mouse.down()
    await page.mouse.move(box.x + 4, box.y + 60, { steps: 5 })
    await page.mouse.up()
    assert.equal(await code(), before)
    assert.equal(await page.locator('.number-input').count(), 0)
  })

  await step('a number typed far out can be dragged back from where it stands', async () => {
    await goto(hashOf(SKETCH.replace('rotate(0.4)', 'rotate(24.44)')))
    const box = await centre(ANGLE)
    assert(Math.abs((await barOf(ANGLE)) - box.width) < 0.6)
    await page.mouse.move(box.x, box.y)
    await page.mouse.down()
    await page.mouse.move(box.x - 40, box.y, { steps: 4 })
    await settle()
    assert(Math.abs((await barOf(ANGLE)) - (box.width - 40)) < 0.6)
    await page.mouse.up()
  })

  await step('a swipe moves the bar with the fingers, and scrolling past does not', async () => {
    await goto(hashOf(SKETCH))
    const before = await code()
    const from = await barOf(ANGLE)
    const box = await centre(ANGLE)
    await page.mouse.move(box.x, box.y)
    await page.mouse.wheel(0, 60)
    await page.waitForTimeout(500) // The end of that scroll.
    assert.equal(await code(), before)
    // Fingers to the right, on a trackpad that scrolls the way they go.
    for (let i = 0; i < 6; i++) await page.mouse.wheel(-6, 0)
    await settle()
    const went = (await barOf(ANGLE)) - from
    assert(Math.abs(went - 36) < 0.6, `the bar went ${went} for 36`)
    await page.waitForTimeout(500)
    await page.keyboard.press('ControlOrMeta+z')
    assert.equal(await code(), before, 'one undo takes back the whole swipe')
    // The trackpad goes on by itself after the fingers are gone, and the browser says so.
    await page.locator(ANGLE).first().evaluate(async (element) => {
      const send = async (deltaX: number, momentum: boolean) => {
        element.dispatchEvent(new WheelEvent('wheel', { deltaX, momentum, bubbles: true, cancelable: true } as WheelEventInit))
        await new Promise((done) => setTimeout(done, 16))
      }
      for (const by of [4, 8, 8]) await send(by, false)
      for (let by = 40; by > 1; by *= 0.9) await send(by, true)
    })
    await settle()
    const left = (await barOf(ANGLE)) - from
    assert(Math.abs(left + 20) < 0.6, `the bar went ${left} for -20`)
  })

  await step('hidden blocks leave only the picture, and saving still works', async () => {
    await page.getByRole('button', { name: 'Hide' }).click()
    assert.equal(await page.locator('[data-stacks]').isVisible(), false)
    await page.keyboard.press('ControlOrMeta+s')
    await page.locator('.message', { hasText: 'Saved as' }).waitFor()
    await page.keyboard.press('h')
    await page.locator('[data-stacks]').waitFor()
  })

  await step('surprise me makes a lively picture every time', async () => {
    // The same sketches on every run.
    await page.evaluate(() => {
      let seed = 0
      crypto.getRandomValues = (<T extends Uint32Array>(into: T): T => (into.fill(++seed), into)) as typeof crypto.getRandomValues
    })
    for (let i = 0; i < 8; i++) {
      const before = await code()
      await page.keyboard.press('r')
      await page.waitForFunction((old) => document.querySelector('.code pre')?.textContent?.replace(/\s/g, '') !== old.replace(/\s/g, ''), before)
      await settle()
      const { spread } = await levels(app)
      assert(spread > 0.1, `a flat picture, ${spread}: ${await code()}`)
      await page.screenshot({ path: `${OUT}surprise-${i}.png` })
    }
  })

  await step("Hydra's sketches load with their credit, and say when they cannot", async () => {
    const entry = (sketch_id: string, code: string) => ({ sketch_id, code: Buffer.from(encodeURIComponent(code)).toString('base64') })
    const made = [
      entry('one', '// Stripes\n// by Test Person\n// https://example.com/\n\nosc(20, 0.1, 1).rotate(1).out()\n'),
      entry('two', '//by Someone Else\n\nlet n = 4\nosc(n).out()\n'),
      entry('three', '// @handle\n\ns0.initCam()\nsrc(s0).out()\n'),
    ]
    let up = false
    await page.context().route('https://raw.githubusercontent.com/**', (route) => (up ? route.fulfill({ json: made }) : route.fulfill({ status: 503, body: '' })))
    const cards = page.locator('[data-hydra-sketches] .card')
    await page.getByRole('button', { name: 'Sketches' }).click()
    await page.getByText('did not load: GitHub answered 503').waitFor()
    up = true
    await page.getByRole('button', { name: 'Try again' }).click()
    await cards.nth(2).waitFor()
    await cards.nth(0).locator('img').waitFor()
    assert.deepEqual(await cards.nth(0).locator('span').allInnerTexts(), ['Stripes', 'by Test Person'])
    assert.match(await cards.nth(1).innerText(), /Not all of it has blocks/)
    assert.match(await cards.nth(2).innerText(), /Uses a camera[^]*@handle/)
    await cards.nth(0).getByRole('button').click()
    assert.match(await code(), /licensed with CC BY-NC-SA 4\.0[^]*by Test Person[^]*example\.com[^]*osc\(20, 0\.1, 1\)\s+\.rotate\(1\)/)
    const kept = await page.locator('[data-stacks] [data-block]').count()
    await page.getByRole('button', { name: 'Sketches' }).click()
    await cards.nth(1).getByRole('button').click()
    assert.match(await page.locator('.issues').innerText(), /let n/)
    assert.equal(await page.locator('[data-stacks] [data-block]').count(), kept)
    await page.getByRole('button', { name: 'Undo' }).click()
    // The browser reports the 503 by itself.
    complaints()
  })

  await step('every starter opens and draws', async () => {
    await page.getByRole('button', { name: 'Sketches' }).click()
    const count = await page.locator('[data-starters] .card-open').count()
    assert.equal(count, STARTERS.length)
    await page.screenshot({ path: `${OUT}sketches.png` })
    for (let i = 0; i < count; i++) {
      if (i > 0) await page.getByRole('button', { name: 'Sketches' }).click()
      await page.locator('[data-starters] .card-open').nth(i).click()
      await page.waitForTimeout(700)
      const { spread } = await levels(app)
      assert(spread > 0.1, `starter ${i} is flat, ${spread}`)
      assert.equal(await page.locator('.message.problem').count(), 0)
    }
  })
})

/** The whole picture behind the blocks. `spread` is taken for each colour alone: a rainbow can be equally bright all over. */
function levels({ page }: App): Promise<{ light: number; spread: number }> {
  return page.evaluate(
    () =>
      new Promise<{ light: number; spread: number }>((resolve) =>
        // After the app has drawn this frame.
        requestAnimationFrame(() => {
          const context = new OffscreenCanvas(160, 100).getContext('2d') as OffscreenCanvasRenderingContext2D
          context.drawImage(document.querySelector('#picture') as HTMLCanvasElement, 0, 0, 160, 100)
          const { data } = context.getImageData(0, 0, 160, 100)
          const n = data.length / 4
          const channels = [0, 1, 2].map((channel) => {
            let sum = 0
            let square = 0
            for (let i = channel; i < data.length; i += 4) {
              const v = (data[i] ?? 0) / 255
              sum += v
              square += v * v
            }
            return { light: sum / n, spread: Math.sqrt(Math.max(0, square / n - (sum / n) ** 2)) }
          })
          const average = (key: 'light' | 'spread') => channels.reduce((sum, c) => sum + c[key], 0) / 3
          resolve({ light: average('light'), spread: average('spread') })
        }),
      ),
  )
}

/** Looks at every frame for a while: the average brightness, and the most any frame differed from the first. */
function watchPicture(page: App['page'], milliseconds: number): Promise<{ light: number; most: number }> {
  return page.evaluate(
    (length) =>
      new Promise<{ light: number; most: number }>((resolve) => {
        const canvas = document.querySelector('#picture') as HTMLCanvasElement
        const context = new OffscreenCanvas(64, 36).getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D
        const look = () => {
          context.drawImage(canvas, 0, 0, 64, 36)
          return context.getImageData(0, 0, 64, 36).data
        }
        const mean = (of: (i: number) => number, data: Uint8ClampedArray) => data.reduce((sum, _, i) => (i % 4 === 3 ? sum : sum + of(i)), 0) / (64 * 36 * 3 * 255)
        let first: Uint8ClampedArray | null = null
        let light = 0
        let most = 0
        const start = performance.now()
        const frame = () => {
          const data = look()
          if (!first) {
            first = data
            light = mean((i) => data[i] ?? 0, data)
          }
          const before = first
          most = Math.max(most, mean((i) => Math.abs((data[i] ?? 0) - (before[i] ?? 0)), data))
          if (performance.now() - start < length) requestAnimationFrame(frame)
          else resolve({ light, most })
        }
        requestAnimationFrame(frame)
      }),
    milliseconds,
  )
}
