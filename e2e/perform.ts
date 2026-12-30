// Chooses sliders and pads, then plays them with a mouse, fingers, keys and a made-up controller.
// The sketch stands still, so every changed pixel comes from a control.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { differenceOf, hashOf, steps, withApp, type App } from './app.ts'
import { rigMidi, type Answer } from './midi.ts'

const OUT = new URL('./out/', import.meta.url).pathname
mkdirSync(OUT, { recursive: true })

const BARE = `speed = 0

osc(12, 0.1, 1.2)
  .rotate(0.4)
  .modulate(noise(3), 0.2)
  .out(o0)

noise(4)
  .out(o1)
`
const CHOSEN = `speed = 0

osc(12 /* slider 1 "melt": 2 to 42 */, 0.1, 1.2 /* slider 2: 0 to 3 */)
  .rotate(0.4)
  .modulate(noise(3), 0.2 /* slider 1 "melt": 0 to 1 */) /* pad 2 "wobble" */
  // .kaleid(5) /* pad 1 */
  .out(o0)

noise(4)
  .out(o1) /* pad 3 */
`
const DESK = 'Desk Eight'

const parts: Record<string, (app: App) => Promise<void>> = { choose, play, controller, trouble }
const wanted = process.argv.slice(2)
for (const name of wanted) assert(name in parts, `no part ${name}, only ${Object.keys(parts).join(', ')}`)
for (const [name, run] of Object.entries(parts)) {
  if (wanted.length && !wanted.includes(name)) continue
  console.log(name)
  await withApp(async (app) => {
    await rigMidi(app.page)
    await run(app)
  })
}

function helpers({ page }: App) {
  const settle = () => page.waitForTimeout(280)
  return {
    settle,
    /** The middle of the picture, between two sliders, where nothing of the interface is. */
    picture: async (): Promise<string> => {
      await settle()
      return (await page.screenshot({ clip: { x: 575, y: 90, width: 130, height: 500 } })).toString('base64')
    },
    /** The sketch as it is stored in the browser. */
    stored: async (): Promise<string> => {
      await page.waitForTimeout(550)
      return (await page.evaluate(() => localStorage.getItem('hydra-blocks.current'))) ?? ''
    },
    at: async (selector: string) => {
      const box = await page.locator(selector).first().boundingBox()
      assert(box, `${selector} is not on the page`)
      return { x: box.x + box.width / 2, y: box.y + box.height / 2, height: box.height }
    },
    level: async (slot: number) => Number(await page.locator(`[data-control="slider ${slot}"]`).getAttribute('aria-valuenow')),
    lit: async (slot: number) => (await page.locator(`[data-control="pad ${slot}"]`).getAttribute('aria-pressed')) === 'true',
    said: () => page.locator('.messages').innerText(),
    send: (...messages: number[][]) => page.evaluate(([name, m]) => window.rig.send(name as string, m as number[][]), [DESK, messages] as const),
    asked: () => page.evaluate(() => window.rig.asked),
    button: (name: string) => page.locator('.perform-bar').getByRole('button', { name, exact: true }),
  }
}

async function choose(app: App): Promise<void> {
  const { page, goto, complaints } = app
  const { stored, settle } = helpers(app)
  const step = steps(complaints)
  const code = async () => (await page.locator('.code pre').innerText()).replace(/\n+/g, '\n').trim()
  const block = (name: string) => page.locator(`[data-stacks] [aria-label="${name}"][data-block]`).first()
  const menu = page.locator('.tag-menu')
  const shot = async () => (await page.screenshot({ clip: { x: 540, y: 300, width: 240, height: 320 } })).toString('base64')

  await goto(hashOf(BARE))
  await step('one click puts a number on a slider', async () => {
    await block('osc').locator('.slot').first().hover()
    await page.getByRole('button', { name: 'Put on a slider' }).first().click()
    assert.match(await code(), /osc\(12 \/\* slider 1: 1 to 24 \*\/, 0\.1, 1\.2\)/)
    await menu.getByLabel('Name').fill('melt')
    assert.match(await code(), /slider 1 "melt": 1 to 24/)
    await page.keyboard.press('Enter')
    await menu.waitFor({ state: 'detached' })
    assert.equal(await block('osc').locator('.tag.on').innerText(), '1')
  })

  await step('a second number joins it, with ends of its own', async () => {
    const amount = block('modulate').locator('> .block-body .slot')
    await amount.hover()
    await amount.getByRole('button', { name: 'Put on a slider' }).click()
    assert.match(await code(), /0\.2 \/\* slider 2: 0 to 0\.4 \*\//)
    await menu.getByRole('group', { name: 'Slider' }).getByRole('button', { name: '1', exact: true }).click()
    assert.match(await code(), /0\.2 \/\* slider 1 "melt": 0 to 0\.4 \*\//)
    assert.equal(await menu.getByLabel('Name').inputValue(), 'melt')
  })

  await step('an end is set by looking at it', async () => {
    const before = await shot()
    await menu.getByRole('spinbutton', { name: 'high' }).focus()
    await settle()
    const high = await shot()
    assert((await differenceOf(page, before, high)) > 0.1, 'the picture does not show the high end')
    await page.keyboard.press('ArrowUp')
    await page.screenshot({ path: `${OUT}choose.png` })
    assert.match(await code(), /osc\(24 .*0\.41 \/\* slider 1 "melt": 0 to 0\.41/s)
    await page.keyboard.press('Escape')
    await menu.waitFor({ state: 'detached' })
    await settle()
    assert.equal(await differenceOf(page, before, await shot()), 0, 'the numbers were left at the end')
  })

  await step('a light and an output go on pads', async () => {
    await block('rotate').hover()
    await block('rotate').getByRole('button', { name: 'Put on a pad' }).click()
    await page.keyboard.press('Escape')
    const base = page.locator('.base', { hasText: 'o1' })
    await base.hover()
    await base.getByRole('button', { name: 'Put on a pad' }).click()
    await page.keyboard.press('Escape')
    const text = await code()
    assert.match(text, /\.rotate\(0\.4\) \/\* pad 1 \*\//)
    assert.match(text, /\.out\(o1\) \/\* pad 2 \*\//)
  })

  await step('undo takes back one choice at a time, and a reload keeps the rest', async () => {
    await page.keyboard.press('Meta+z')
    assert.doesNotMatch(await code(), /pad 2/)
    await page.keyboard.press('Meta+Shift+z')
    const before = await stored()
    await page.reload()
    await page.waitForSelector('[data-stacks] [data-block]')
    assert.equal((await code()).replace(/\n/g, ''), before.replace(/\n/g, ''))
    assert.equal(await page.locator('.stacks .tag.on').count(), 4)
  })

  await step('a link and a saved sketch carry the choices', async () => {
    const before = await code()
    await page.getByRole('button', { name: 'Copy link' }).click()
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    const link = await page.evaluate(() => navigator.clipboard.readText())
    await goto(hashOf(BARE))
    assert.equal(await page.locator('.stacks .tag.on').count(), 0)
    await goto(new URL(link).hash)
    assert.equal(await code(), before)
    await goto(hashOf(BARE))
    await page.getByRole('button', { name: 'Sketches' }).click()
    await page.locator('.card-open').first().click()
    assert.equal(await code(), before)
  })

  await step('what is taken off is gone, and a removed block takes its choices along', async () => {
    await block('rotate').getByRole('button', { name: /^Pad 1/ }).click()
    await menu.getByRole('button', { name: 'Take off' }).click()
    assert.doesNotMatch(await code(), /pad 1/)
    await page.keyboard.press('Escape')
    await block('modulate').locator('> .block-body .block-name').click()
    await page.keyboard.press('Delete')
    assert.match(await code(), /osc\(12 \/\* slider 1 "melt": 1 to 24 \*\//)
    await page.keyboard.press('Meta+z')
    assert.match(await code(), /0\.2 \/\* slider 1 "melt": 0 to 0\.41 \*\//)
  })

  await step('a slider on a wave says what it can do, on a formula what it cannot', async () => {
    await goto(hashOf('speed = 0\nosc(12, 0.1, 1.2 /* slider 1: 0 to 3 */).rotate(() => time * mouse.x /* slider 2: 0 to 1 */).out(o0)'))
    assert.equal(await page.locator('.tag.stuck').innerText(), '2')
    await page.locator('.tag.stuck').click()
    assert.match(await menu.innerText(), /A formula has no number to move/)
  })
  await step('with nothing chosen, performing says so and leads to the marks', async () => {
    await goto(hashOf(BARE))
    await page.getByRole('button', { name: 'Perform' }).click()
    assert.match(await page.locator('.perform').innerText(), /No sliders or pads yet/)
    await page.getByRole('button', { name: 'Choose' }).click()
    assert.equal(await page.locator('.choosing .tag').first().evaluate((e) => getComputedStyle(e).opacity), '1')
    await page.screenshot({ path: `${OUT}choosing.png` })
  })
}

async function play(app: App): Promise<void> {
  const { page, goto, complaints } = app
  const { stored, at, level, lit, picture, asked } = helpers(app)
  const step = steps(complaints)
  await goto(hashOf(CHOSEN))
  await step('one key goes in, and nobody is asked about MIDI', async () => {
    await page.keyboard.press('p')
    await page.waitForSelector('.perform')
    assert.equal(await page.locator('[data-stacks]').count(), 0)
    assert.equal(await page.locator('[data-control]').count(), 5)
    await page.screenshot({ path: `${OUT}perform.png` })
    assert.deepEqual(await asked(), [])
  })

  await step('a slider moves all its numbers, and does not jump to the finger', async () => {
    const before = await picture()
    const column = await at('[data-control="slider 1"]')
    assert.equal(await level(1), 0.25)
    await page.mouse.move(column.x + 60, 120)
    await page.mouse.down()
    await page.mouse.move(column.x + 60, 121)
    assert((await level(1)) > 0.24, 'it jumped')
    await page.mouse.move(column.x + 60, 20, { steps: 12 })
    await page.waitForTimeout(80)
    assert.equal(await level(1), 1)
    await page.mouse.up()
    const text = await stored()
    assert.match(text, /osc\(42 .*1 \/\* slider 1 "melt": 0 to 1/s)
    assert((await differenceOf(page, before, await picture())) > 0.2)
  })

  await step('a tap on a pad switches, by key or pointer', async () => {
    const before = await picture()
    await page.keyboard.press('1')
    assert.equal(await lit(1), true)
    assert((await differenceOf(page, before, await picture())) > 0.1)
    assert.match(await stored(), /\n {2}\.kaleid\(5\) \/\* pad 1 \*\//)
    const pad = await at('[data-control="pad 1"]')
    await page.mouse.click(pad.x, pad.y)
    assert.equal(await lit(1), false)
    assert.equal(await differenceOf(page, before, await picture()), 0)
  })

  await step('a held pad goes back when it is let go', async () => {
    const before = await picture()
    await page.keyboard.down('2')
    await page.waitForTimeout(450)
    assert.equal(await lit(2), false)
    assert((await differenceOf(page, before, await picture())) > 0.1)
    await page.keyboard.up('2')
    await page.waitForTimeout(50)
    assert.equal(await lit(2), true)
    assert.equal(await differenceOf(page, before, await picture()), 0)
  })

  await step('a pad shows another output, and goes back', async () => {
    const before = await picture()
    await page.keyboard.press('3')
    assert.equal(await lit(3), true)
    assert((await differenceOf(page, before, await picture())) > 0.3)
    await page.keyboard.press('3')
    assert.equal(await differenceOf(page, before, await picture()), 0)
  })

  await step('one undo takes back the whole performance', async () => {
    assert.notEqual(await stored(), CHOSEN)
    await page.keyboard.press('Meta+z')
    assert.equal(await stored(), CHOSEN)
    await page.keyboard.press('Meta+z')
    assert.equal(await stored(), CHOSEN)
  })

  await step('H leaves only the picture, and the pads still answer', async () => {
    const before = await stored()
    await page.keyboard.press('h')
    assert.equal(await page.locator('.perform').count(), 0)
    await page.keyboard.press('1')
    assert.notEqual(await stored(), before)
    await page.keyboard.press('1')
    await page.keyboard.press('Escape')
    await page.waitForSelector('.perform')
    await page.keyboard.press('p')
    await page.waitForSelector('[data-stacks]')
  })

  await step('three fingers at once', async () => {
    await page.keyboard.press('p')
    const one = await at('[data-control="slider 1"]')
    const two = await at('[data-control="slider 2"]')
    const pad = await at('[data-control="pad 1"]')
    const cdp = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: { x: number; y: number; id: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
    const [a, b] = [await level(1), await level(2)]
    const fingers = (up: number) => [
      { x: one.x, y: 400 - up, id: 1 },
      { x: two.x, y: 400 + up, id: 2 },
    ]
    await touch('touchStart', fingers(0).slice(0, 1))
    await touch('touchStart', fingers(0))
    for (let up = 10; up <= 100; up += 10) await touch('touchMove', fingers(up))
    await touch('touchStart', [...fingers(100), { x: pad.x, y: pad.y, id: 3 }])
    await page.waitForTimeout(60)
    assert.equal(await lit(1), true)
    await touch('touchEnd', [])
    await page.waitForTimeout(60)
    assert((await level(1)) > a + 0.1 && (await level(2)) < b - 0.05, `${a} to ${await level(1)}, ${b} to ${await level(2)}`)
    assert.equal(await lit(1), true)
  })

  await step('tapping sets the tempo and puts the beat under the finger', async () => {
    await goto(hashOf('osc([5, 40, 12, 60], 0).rotate(1 /* slider 1: 0 to 2 */).out(o0)'))
    await page.keyboard.press('p')
    assert.match(await page.locator('[data-control="tap"]').innerText(), /Tap 30/)
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('t')
      await page.waitForTimeout(500)
    }
    const bpm = Number(/bpm = ([\d.]+)/.exec(await stored())?.[1])
    assert(bpm > 105 && bpm < 122, `${bpm}`)
  })
}

async function controller(app: App): Promise<void> {
  const { page, goto, complaints } = app
  const { stored, level, lit, send, asked, button, said, settle } = helpers(app)
  const step = steps(complaints)
  const knob = (slot: number) => page.locator(`.column:nth-child(${slot}) .learn-knob`).innerText()
  const padKnob = (slot: number) => page.locator(`.pad-place:nth-child(${slot}) .learn-knob`).innerText()
  await goto(hashOf(CHOSEN))
  await page.keyboard.press('p')
  await step('a click on MIDI asks, without system messages', async () => {
    await button('MIDI').click()
    await page.waitForSelector('.learning')
    assert.deepEqual(await asked(), [{ sysex: false }])
    assert.match(await page.locator('.perform-bar').innerText(), /No MIDI device connected/)
    await page.evaluate((name) => window.rig.plug(name), DESK)
    await settle()
    assert.match(await page.locator('.perform-bar').innerText(), /Desk Eight/)
    assert.equal(await knob(1), 'Turn a knob')
    assert.equal(await padKnob(1), 'Hit a pad')
  })

  await step('knobs and pads are learned in the order they are touched', async () => {
    await send([0xb0, 21, 100], [0xb0, 21, 101])
    await send([0xb0, 22, 60], [0xb0, 22, 61])
    await send([0x90, 36, 90], [0x80, 36, 0])
    await send([0xb0, 50, 127], [0xb0, 50, 0]) // A button that sends a control change is a pad.
    await send([0xf8], [0xfe], [0xe0, 0, 64]) // Clock, active sensing and pitch bend are nobody's knob.
    await settle()
    assert.deepEqual([await knob(1), await knob(2), await knob(3), await padKnob(1), await padKnob(2)], ['CC 21', 'CC 22', 'Turn a knob', 'Note 36', 'CC 50'])
    await page.screenshot({ path: `${OUT}learn.png` })
    assert.deepEqual([await lit(1), await lit(2)], [false, true], 'the hit that taught a pad also played it')
  })

  await step('a picked control takes what is moved, and lets go of what it had', async () => {
    await page.getByRole('button', { name: 'Learn pad 3' }).click()
    await send([0x99, 40, 20], [0x99, 40, 0])
    await page.getByRole('button', { name: 'Learn slider 2' }).click()
    await send([0xb0, 23, 5])
    await settle()
    assert.deepEqual([await padKnob(3), await knob(2)], ['Note 40 ch 10', 'CC 23'])
    await page.getByRole('button', { name: 'Forget slider 2' }).click()
    assert.equal(await knob(2), 'Turn a knob')
    await send([0xb0, 22, 30])
    await settle()
    assert.equal(await knob(2), 'CC 22')
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('.learning').count(), 0)
    assert.equal(await page.locator('.perform').count(), 1)
  })

  await step('a knob that stands elsewhere moves the slider without a jump, and meets it at the end', async () => {
    // The slider stands near 0.28, the knob at 101 of 127.
    const before = await level(1)
    assert(before < 0.35, `${before}`)
    await send([0xb0, 21, 102])
    await page.waitForTimeout(60)
    assert(Math.abs((await level(1)) - before) < 0.04, `${before} to ${await level(1)}`)
    await send([0xb0, 21, 60])
    await page.waitForTimeout(60)
    const middle = await level(1)
    assert(middle < before && middle > 0.1, `${middle}`)
    await send([0xb0, 21, 0])
    await page.waitForTimeout(60)
    assert.equal(await level(1), 0)
    await send([0xb0, 21, 64])
    await page.waitForTimeout(60)
    assert(Math.abs((await level(1)) - 64 / 127) < 0.01, `${await level(1)}`)
    assert.match(await stored(), /osc\(22\.16/)
  })

  await step('a note switches on a tap and goes back after a hold, and so does a button', async () => {
    await send([0x90, 36, 90], [0x80, 36, 0])
    await page.waitForTimeout(30)
    assert.equal(await lit(1), true)
    await send([0x90, 36, 90])
    await page.waitForTimeout(400)
    assert.equal(await lit(1), false)
    await send([0x90, 36, 0]) // Some devices end a note this way.
    await page.waitForTimeout(30)
    assert.equal(await lit(1), true)
    await send([0xb0, 50, 127])
    await page.waitForTimeout(400)
    assert.equal(await lit(2), false)
    await send([0xb0, 50, 0])
    await page.waitForTimeout(30)
    assert.equal(await lit(2), true)
  })

  await step('a burst of 4000 messages costs one undo step and a handful of writes', async () => {
    await page.keyboard.press('p')
    await page.keyboard.press('p')
    const before = await stored()
    const cost = await page.evaluate(async (name) => {
      let writes = 0
      let links = 0
      const real = { setItem: Storage.prototype.setItem, link: WebGLRenderingContext.prototype.linkProgram }
      Storage.prototype.setItem = function (...args) {
        writes++
        return real.setItem.apply(this, args)
      }
      WebGLRenderingContext.prototype.linkProgram = function (program) {
        links++
        return real.link.call(this, program)
      }
      const code: number[] = []
      const gaps: number[] = []
      let last = 0
      let on = true
      const watch = (at: number) => {
        if (last) gaps.push(at - last)
        last = at
        if (on) requestAnimationFrame(watch)
      }
      requestAnimationFrame(watch)
      // Two knobs at once, 2000 messages a second for two seconds.
      const begin = performance.now()
      let sent = 0
      while (sent < 4000) {
        const due = Math.min(4000, Math.floor((performance.now() - begin) * 2))
        const from = performance.now()
        while (sent < due) {
          const sweep = Math.round(63.5 + 63.5 * Math.sin(sent / 90))
          window.rig.send(name, [[0xb0, 21 + (sent % 2), sweep]])
          sent++
        }
        code.push(performance.now() - from)
        await new Promise((resolve) => setTimeout(resolve, 1))
      }
      const during = writes
      window.rig.send(name, [[0xb0, 21, 126], [0xb0, 21, 127], [0xb0, 22, 1], [0xb0, 22, 0]])
      await new Promise((resolve) => setTimeout(resolve, 700))
      on = false
      Storage.prototype.setItem = real.setItem
      WebGLRenderingContext.prototype.linkProgram = real.link
      return { during, writes, links, spent: code.reduce((a, b) => a + b, 0), gap: Math.max(...gaps) }
    }, DESK)
    console.log(`       ${cost.spent.toFixed(0)} ms of work for 4000 messages, longest frame ${cost.gap.toFixed(0)} ms, ${cost.writes} write to storage`)
    assert(cost.during <= 1 && cost.writes <= 2, JSON.stringify(cost))
    assert.equal(cost.links, 0)
    assert(cost.spent < 200 && cost.gap < 60, JSON.stringify(cost))
    assert.deepEqual([await level(1), await level(2)], [1, 0])
    assert.match(await stored(), /osc\(42 .*, 0 \/\* slider 2/)
    await page.keyboard.press('Meta+z')
    assert.equal(await stored(), before)
  })

  await step('a pad hit compiles nothing', async () => {
    await page.waitForTimeout(2500)
    const hits = await page.evaluate(async (name) => {
      let compiled = 0
      const real = WebGLRenderingContext.prototype.compileShader
      WebGLRenderingContext.prototype.compileShader = function (shader) {
        compiled++
        return real.call(this, shader)
      }
      const took: number[] = []
      for (const note of [0x90, 0xb0, 0x90, 0xb0]) {
        const messages = note === 0x90 ? [[0x90, 36, 90], [0x80, 36, 0]] : [[0xb0, 50, 127], [0xb0, 50, 0]]
        const from = performance.now()
        window.rig.send(name, messages)
        took.push(performance.now() - from)
        await new Promise((resolve) => setTimeout(resolve, 120))
      }
      WebGLRenderingContext.prototype.compileShader = real
      return { compiled, slowest: Math.max(...took) }
    }, DESK)
    console.log(`       slowest hit ${hits.slowest.toFixed(1)} ms`)
    assert.equal(hits.compiled, 0)
  })

  await step('a controller that is pulled out lets go of its pads, and works again when it is back', async () => {
    assert.equal(await lit(1), true)
    await send([0x90, 36, 90])
    await page.waitForTimeout(400)
    assert.equal(await lit(1), false)
    await page.evaluate((name) => window.rig.unplug(name), DESK)
    await page.waitForTimeout(60)
    assert.equal(await lit(1), true)
    assert.match(await said(), /Desk Eight unplugged/)
    await page.evaluate((name) => window.rig.plug(name), DESK)
    await page.waitForTimeout(60)
    assert.match(await said(), /Desk Eight connected/)
    await send([0x90, 36, 90], [0x80, 36, 0])
    await page.waitForTimeout(30)
    assert.equal(await lit(1), false)
  })

  await step('the same knobs work on the next sketch, which holds none of this', async () => {
    assert.doesNotMatch(await stored(), /CC|Desk|midi/i)
    await goto(hashOf('speed = 0\nnoise(3 /* slider 1: 1 to 5 */).kaleid(4) /* pad 1 */.out(o0)'))
    assert.deepEqual(await asked(), [], 'opening a link asked for MIDI')
    await page.evaluate((name) => window.rig.plug(name), DESK)
    await page.keyboard.press('p')
    await page.waitForTimeout(100)
    assert.equal((await asked()).length, 1)
    await send([0xb0, 21, 10], [0x90, 36, 90], [0x80, 36, 0])
    await page.waitForTimeout(50)
    await send([0xb0, 21, 127])
    await page.waitForTimeout(50)
    assert.deepEqual([await level(1), await lit(1)], [1, false])
  })

  await step('knobs also work beside the blocks, where each turn is its own undo step', async () => {
    await page.keyboard.press('p')
    await page.waitForSelector('[data-stacks]')
    await send([0xb0, 21, 0])
    await page.waitForTimeout(300)
    assert.match(await stored(), /noise\(1 /)
    await page.waitForTimeout(600)
    await send([0xb0, 21, 64])
    await page.waitForTimeout(300)
    await page.keyboard.press('Meta+z')
    assert.match(await stored(), /noise\(1 /)
    await page.keyboard.press('Meta+z')
    assert.match(await stored(), /noise\(5 /)
  })
}

async function trouble(app: App): Promise<void> {
  const { page, goto, complaints } = app
  const { button, said, asked, at, level } = helpers(app)
  const step = steps(complaints)
  const answering = async (answer: Answer) => {
    await goto(hashOf(CHOSEN))
    await page.evaluate((a) => localStorage.setItem('rig', a), answer)
    await goto(hashOf(CHOSEN))
    await page.keyboard.press('p')
    await button('MIDI').click()
    await page.waitForTimeout(150)
  }
  await step('a refusal is said, and can be asked again', async () => {
    await answering('refuse')
    assert.match(await said(), /MIDI is not allowed for this page/)
    assert.equal(await page.locator('.learning').count(), 0)
    await page.evaluate(() => (window.rig.answer = 'allow'))
    await button('MIDI').click()
    await page.waitForSelector('.learning')
    assert.equal((await asked()).length, 2)
  })
  await step('a browser without MIDI says so, and the screen still plays', async () => {
    await answering('missing')
    assert.match(await said(), /This browser has no MIDI/)
    const column = await at('[data-control="slider 2"]')
    await page.mouse.move(column.x, 300)
    await page.mouse.down()
    await page.mouse.move(column.x, 200, { steps: 4 })
    await page.mouse.up()
    await page.waitForTimeout(60)
    assert((await level(2)) > 0.45)
  })
  await step('a controller that is known but not there is named', async () => {
    await goto(hashOf(CHOSEN))
    await page.evaluate(() => {
      localStorage.setItem('rig', 'allow')
      localStorage.setItem('hydra-blocks.midi', JSON.stringify([{ device: 'Old Desk', kind: 'cc', channel: 1, number: 1, control: 'slider 1' }]))
    })
    await goto(hashOf(CHOSEN))
    assert.deepEqual(await asked(), [])
    await page.keyboard.press('p')
    await page.waitForTimeout(150)
    assert.match(await said(), /Old Desk not connected/)
  })
  await step('a slider whose block is off says so, and so does one on a formula', async () => {
    await goto(hashOf('speed = 0\nosc(12)\n  // .rotate(1 /* slider 1: 0 to 3 */)\n  .kaleid(() => time + mouse.x * 0 + 4 /* slider 2: 0 to 3 */)\n  .out(o0)'))
    await page.keyboard.press('p')
    assert.match(await page.locator('[data-control="slider 1"]').innerText(), /off/)
    assert.match(await page.locator('[data-control="slider 2"]').innerText(), /formula/)
  })
}
