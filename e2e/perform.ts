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
/** Longer than a tap, and then some. */
const A_HOLD = 450
/** The longest a check waits. It is only ever reached when something is wrong, or the machine is very busy. */
const PATIENCE = 15_000

const parts: Record<string, (app: App) => Promise<void>> = { choose, play, controller, kinds, trouble }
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
  /** The middle of the picture, between two sliders, where nothing of the interface is. */
  const shot = async (): Promise<string> => (await page.screenshot({ clip: { x: 575, y: 90, width: 130, height: 500 } })).toString('base64')
  const stored = () => page.evaluate(() => localStorage.getItem('hydra-blocks.current') ?? '')
  /** Waits until something reads as it should. */
  const becomes = async <T>(what: string, read: () => Promise<T>, right: (value: T) => boolean): Promise<T> => {
    const until = Date.now() + PATIENCE
    for (;;) {
      const value = await read()
      if (right(value)) return value
      if (Date.now() > until) assert.fail(`${what}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
      await page.waitForTimeout(40)
    }
  }
  const level = async (slot: number) => Number(await page.locator(`[data-control="slider ${slot}"]`).getAttribute('aria-valuenow'))
  const lit = async (slot: number) => (await page.locator(`[data-control="pad ${slot}"]`).getAttribute('aria-pressed')) === 'true'
  const said = () => page.locator('.messages').innerText()
  return {
    becomes,
    shot,
    stored,
    storedAs: (wanted: RegExp | string) => becomes(`stored, wanted ${wanted}`, stored, (code) => (typeof wanted === 'string' ? code === wanted : wanted.test(code))),
    /** Two presses this close together are a tap, however busy the machine is. */
    tapKey: (key: string) => Promise.all([page.keyboard.down(key), page.keyboard.up(key)]),
    level,
    levelIs: (slot: number, wanted: number, give = 0.0006) => becomes(`slider ${slot}, wanted ${wanted}`, () => level(slot), (at) => Math.abs(at - wanted) <= give),
    lit,
    litIs: (slot: number, wanted: boolean) => becomes(`pad ${slot}, wanted ${wanted}`, () => lit(slot), (is) => is === wanted),
    says: (wanted: RegExp) => becomes(`message, wanted ${wanted}`, said, (text) => wanted.test(text)),
    /** Waits until the picture has changed by more than `share`, or is back as it was. */
    differs: (from: string, share: number) => becomes('change of the picture', async () => differenceOf(page, from, await shot()), (by) => by > share),
    isBack: (to: string) => becomes('picture back as it was, off by', async () => differenceOf(page, to, await shot()), (by) => by === 0),
    at: async (selector: string) => {
      const box = await page.locator(selector).first().boundingBox()
      assert(box, `${selector} is not on the page`)
      return { x: box.x + box.width / 2, y: box.y + box.height / 2, height: box.height }
    },
    send: (...messages: number[][]) => page.evaluate(([name, m]) => window.rig.send(name as string, m as number[][]), [DESK, messages] as const),
    asked: () => page.evaluate(() => window.rig.asked),
    button: (name: string) => page.locator('.perform-bar').getByRole('button', { name, exact: true }),
  }
}

async function choose(app: App): Promise<void> {
  const { page, goto, complaints } = app
  const { becomes, stored, storedAs } = helpers(app)
  const step = steps(complaints)
  const code = async () => (await page.locator('.code pre').innerText()).replace(/\n+/g, '\n').trim()
  const block = (name: string) => page.locator(`[data-stacks] [aria-label="${name}"][data-block]`).first()
  const menu = page.locator('.tag-menu')
  const shot = async () => (await page.screenshot({ clip: { x: 610, y: 300, width: 200, height: 320 } })).toString('base64')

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
    await becomes('the high end in the picture', async () => differenceOf(page, before, await shot()), (by) => by > 0.1)
    await page.keyboard.press('ArrowUp')
    await page.screenshot({ path: `${OUT}choose.png` })
    assert.match(await code(), /osc\(24 .*0\.41 \/\* slider 1 "melt": 0 to 0\.41/s)
    await page.keyboard.press('Escape')
    await menu.waitFor({ state: 'detached' })
    await becomes('the picture back at its numbers, off by', async () => differenceOf(page, before, await shot()), (by) => by === 0)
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
    const before = await code()
    await storedAs(/pad 2/)
    await page.reload()
    await page.waitForSelector('[data-stacks] [data-block]')
    assert.equal(await code(), before)
    assert.equal((await stored()).replace(/\n+/g, '\n').trim(), before)
    assert.equal(await page.locator('.stacks .tag.on').count(), 4)
  })

  await step('a link and a saved sketch carry the choices', async () => {
    const before = await code()
    await page.getByRole('button', { name: 'Copy link' }).click()
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await becomes('messages', () => page.locator('.messages').innerText(), (said) => said.includes('Saved'))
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
  const { stored, storedAs, at, level, levelIs, litIs, shot, differs, isBack, tapKey, asked } = helpers(app)
  const step = steps(complaints)
  await goto(hashOf(CHOSEN))
  await step('one key goes in, and nobody is asked about MIDI', async () => {
    await page.keyboard.press('p')
    await page.waitForSelector('.perform')
    assert.equal(await page.locator('[data-stacks]').count(), 0)
    assert.equal(await page.locator('[data-control]').count(), 5)
    await levelIs(1, 0.25)
    await page.screenshot({ path: `${OUT}perform.png` })
    assert.deepEqual(await asked(), [])
  })

  await step('a slider moves all its numbers, and does not jump to the finger', async () => {
    const before = await shot()
    const column = await at('[data-control="slider 1"]')
    await page.mouse.move(column.x + 60, 120)
    await page.mouse.down()
    await page.mouse.move(column.x + 60, 119)
    await levelIs(1, 0.257, 0.01)
    await page.mouse.move(column.x + 60, 20, { steps: 12 })
    await page.mouse.up()
    await levelIs(1, 1)
    await storedAs(/osc\(42 .*1 \/\* slider 1 "melt": 0 to 1/s)
    await differs(before, 0.2)
  })

  await step('a tap on a pad switches, by key or pointer', async () => {
    const before = await shot()
    await tapKey('1')
    await litIs(1, true)
    await differs(before, 0.1)
    await storedAs(/\n {2}\.kaleid\(5\) \/\* pad 1 \*\//)
    const pad = await at('[data-control="pad 1"]')
    await page.mouse.move(pad.x, pad.y)
    await Promise.all([page.mouse.down(), page.mouse.up()])
    await litIs(1, false)
    await isBack(before)
  })

  await step('a held pad goes back when it is let go', async () => {
    const before = await shot()
    await page.keyboard.down('2')
    await page.waitForTimeout(A_HOLD)
    await litIs(2, false)
    await differs(before, 0.1)
    await page.keyboard.up('2')
    await litIs(2, true)
    await isBack(before)
  })

  await step('a pad shows another output, and goes back', async () => {
    const before = await shot()
    await tapKey('3')
    await litIs(3, true)
    await differs(before, 0.3)
    await tapKey('3')
    await isBack(before)
  })

  await step('one undo takes back the whole performance', async () => {
    assert.notEqual(await stored(), CHOSEN)
    await page.keyboard.press('Meta+z')
    await storedAs(CHOSEN)
    await page.keyboard.press('Meta+z')
    await levelIs(1, 0.25)
  })

  await step('H leaves only the picture, and the pads still answer', async () => {
    await page.keyboard.press('h')
    await page.waitForSelector('.perform', { state: 'detached' })
    await tapKey('1')
    await storedAs(/\n {2}\.kaleid/)
    await tapKey('1')
    await storedAs(/\/\/ \.kaleid/)
    await page.keyboard.press('Escape')
    await page.waitForSelector('.perform')
    await page.keyboard.press('p')
    await page.waitForSelector('[data-stacks]')
  })

  await step('three fingers at once', async () => {
    await page.keyboard.press('p')
    await levelIs(1, 0.25)
    const one = await at('[data-control="slider 1"]')
    const two = await at('[data-control="slider 2"]')
    const pad = await at('[data-control="pad 1"]')
    const cdp = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: { x: number; y: number; id: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
    const fingers = (up: number) => [
      { x: one.x, y: 400 - up, id: 1 },
      { x: two.x, y: 400 + up, id: 2 },
    ]
    await touch('touchStart', fingers(0).slice(0, 1))
    await touch('touchStart', fingers(0))
    for (let up = 10; up <= 100; up += 10) await touch('touchMove', fingers(up))
    const all = [...fingers(100), { x: pad.x, y: pad.y, id: 3 }]
    await Promise.all([touch('touchStart', all), touch('touchEnd', [])])
    await litIs(1, true)
    assert((await level(1)) > 0.35 && (await level(2)) < 0.35, `${await level(1)} and ${await level(2)}`)
  })

  await step('tapping sets the tempo', async () => {
    await goto(hashOf('osc([5, 40, 12, 60], 0).rotate(1 /* slider 1: 0 to 2 */).out(o0)'))
    await page.keyboard.press('p')
    assert.match(await page.locator('[data-control="tap"]').innerText(), /Tap 30/)
    // Tapped inside the page, by its own clock, so a busy machine does not change the rhythm.
    const tapped = await page.evaluate(async () => {
      const times: number[] = []
      for (let i = 0; i < 5; i++) {
        times.push(performance.now())
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 't', code: 'KeyT' }))
        await new Promise((resolve) => setTimeout(resolve, 500))
      }
      return (60000 * 4) / ((times[4] ?? 0) - (times[0] ?? 0))
    })
    const bpm = Number(/bpm = ([\d.]+)/.exec(await storedAs(/bpm = /))?.[1])
    assert(Math.abs(bpm - tapped) < 0.5, `${bpm} for ${tapped}`)
  })
}

async function controller(app: App): Promise<void> {
  const { page, goto, complaints } = app
  const { becomes, stored, storedAs, level, levelIs, litIs, send, asked, button, says } = helpers(app)
  const step = steps(complaints)
  const knobIs = (place: 'column' | 'pad-place', slot: number, wanted: string) => becomes(`${place} ${slot}`, () => page.locator(`.${place}:nth-child(${slot}) .learn-knob`).innerText(), (text) => text === wanted)
  await goto(hashOf(CHOSEN))
  await page.keyboard.press('p')
  await step('a click on MIDI asks, without system messages', async () => {
    await button('MIDI').click()
    await page.waitForSelector('.learning')
    assert.deepEqual(await asked(), [{ sysex: false }])
    assert.match(await page.locator('.perform-bar').innerText(), /No MIDI device connected/)
    await page.evaluate((name) => window.rig.plug(name), DESK)
    await knobIs('column', 1, 'Turn a knob')
    await knobIs('pad-place', 1, 'Hit a pad')
    assert.match(await page.locator('.perform-bar').innerText(), /Desk Eight/)
  })

  await step('knobs and pads are learned in the order they are touched', async () => {
    await send([0xb0, 21, 100], [0xb0, 21, 101])
    await send([0xb0, 22, 60], [0xb0, 22, 61])
    await send([0x90, 36, 90], [0x80, 36, 0])
    await send([0xb0, 50, 127], [0xb0, 50, 0]) // A button that sends a control change is a pad.
    await send([0xf8], [0xfe], [0xd0, 64]) // Clock, active sensing and pressure are nobody's knob.
    await knobIs('column', 1, 'CC 21')
    await knobIs('column', 2, 'CC 22')
    await knobIs('column', 3, 'Turn a knob')
    await knobIs('pad-place', 1, 'Note 36')
    await knobIs('pad-place', 2, 'CC 50')
    await page.screenshot({ path: `${OUT}learn.png` })
    // The hit that taught a pad did not also play it.
    await litIs(1, false)
    await litIs(2, true)
  })

  await step('a picked control takes what is moved, and lets go of what it had', async () => {
    await page.getByRole('button', { name: 'Learn pad 3' }).click()
    await send([0x99, 40, 20], [0x99, 40, 0])
    await knobIs('pad-place', 3, 'Note 40 ch 10')
    await page.getByRole('button', { name: 'Learn slider 2' }).click()
    await send([0xb0, 23, 5])
    await knobIs('column', 2, 'CC 23')
    await page.getByRole('button', { name: 'Forget slider 2' }).click()
    await knobIs('column', 2, 'Turn a knob')
    await send([0xb0, 22, 30])
    await knobIs('column', 2, 'CC 22')
    await page.keyboard.press('Escape')
    await page.waitForSelector('.learning', { state: 'detached' })
    assert.equal(await page.locator('.perform').count(), 1)
  })

  await step('a knob that stands elsewhere moves the slider without a jump, and meets it at the end', async () => {
    // The slider stands near 0.28, the knob at 101 of 127.
    const before = await level(1)
    assert(before > 0.25 && before < 0.35, `${before}`)
    await send([0xb0, 21, 102])
    await becomes('a small step', () => level(1), (now) => now > before && now < before + 0.04)
    await send([0xb0, 21, 60])
    await becomes('a step down', () => level(1), (now) => now < before - 0.05 && now > 0.1)
    await send([0xb0, 21, 0])
    await levelIs(1, 0)
    await send([0xb0, 21, 64])
    await levelIs(1, 64 / 127)
    await storedAs(/osc\(22\.16 /)
  })

  await step('a note switches on a tap and goes back after a hold, and so does a button', async () => {
    await send([0x90, 36, 90], [0x80, 36, 0])
    await litIs(1, true)
    await send([0x90, 36, 90])
    await page.waitForTimeout(A_HOLD)
    await litIs(1, false)
    await send([0x90, 36, 0]) // Some devices end a note this way.
    await litIs(1, true)
    await send([0xb0, 50, 127])
    await page.waitForTimeout(A_HOLD)
    await litIs(2, false)
    await send([0xb0, 50, 0])
    await litIs(2, true)
  })

  await step('4000 messages in two seconds cost one undo step and a few writes', async () => {
    await page.keyboard.press('p')
    await page.waitForSelector('[data-stacks]')
    await page.keyboard.press('p')
    await page.waitForSelector('.perform')
    const before = await storedAs(/osc\(22\.16 .*\n {2}\.modulate.*\n {2}\.kaleid/s)
    const cost = await page.evaluate(async (name) => {
      const count = { writes: 0, compiles: 0 }
      const real = { setItem: Storage.prototype.setItem, compile: WebGLRenderingContext.prototype.compileShader }
      Storage.prototype.setItem = function (...args) {
        count.writes++
        return real.setItem.apply(this, args)
      }
      WebGLRenderingContext.prototype.compileShader = function (shader) {
        count.compiles++
        return real.compile.call(this, shader)
      }
      const gaps: number[] = []
      let last = 0
      let on = true
      const watch = (at: number) => {
        if (last) gaps.push(at - last)
        last = at
        if (on) requestAnimationFrame(watch)
      }
      requestAnimationFrame(watch)
      const begin = performance.now()
      let sent = 0
      let spent = 0
      while (sent < 4000) {
        const due = Math.min(4000, Math.floor((performance.now() - begin) * 2))
        const from = performance.now()
        // Two knobs at once.
        for (; sent < due; sent++) window.rig.send(name, [[0xb0, 21 + (sent % 2), Math.round(63.5 + 63.5 * Math.sin(sent / 90))]])
        spent += performance.now() - from
        await new Promise((resolve) => setTimeout(resolve, 1))
      }
      window.rig.send(name, [[0xb0, 21, 126], [0xb0, 21, 127], [0xb0, 22, 1], [0xb0, 22, 0]])
      await new Promise((resolve) => setTimeout(resolve, 700))
      on = false
      Storage.prototype.setItem = real.setItem
      WebGLRenderingContext.prototype.compileShader = real.compile
      return { ...count, spent, gap: Math.max(...gaps) }
    }, DESK)
    console.log(`       ${cost.spent.toFixed(0)} ms of work, longest frame ${cost.gap.toFixed(0)} ms, ${cost.writes} write(s) to storage, ${cost.compiles} shaders for the pads meanwhile`)
    assert(cost.writes <= 12, JSON.stringify(cost))
    await levelIs(1, 1)
    await levelIs(2, 0)
    await storedAs(/osc\(42 .*, 0 \/\* slider 2/)
    await page.keyboard.press('Meta+z')
    await storedAs(before)
  })

  await step('a pad hit compiles nothing', async () => {
    const hits = await page.evaluate(async (name) => {
      let compiled = 0
      const real = WebGLRenderingContext.prototype.compileShader
      WebGLRenderingContext.prototype.compileShader = function (shader) {
        compiled++
        return real.call(this, shader)
      }
      const rest = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
      // The shaders for the next hits are made ready in the background. Wait until that is quiet.
      for (let quiet = -1; quiet !== compiled; await rest(1500)) quiet = compiled
      const ready = compiled
      const took: number[] = []
      for (const messages of [[[0x90, 36, 90], [0x80, 36, 0]], [[0xb0, 50, 127], [0xb0, 50, 0]], [[0x90, 36, 90], [0x80, 36, 0]], [[0xb0, 50, 127], [0xb0, 50, 0]]]) {
        const from = performance.now()
        window.rig.send(name, messages)
        took.push(performance.now() - from)
        await rest(120)
      }
      WebGLRenderingContext.prototype.compileShader = real
      return { compiled: compiled - ready, slowest: Math.max(...took) }
    }, DESK)
    console.log(`       slowest hit ${hits.slowest.toFixed(1)} ms`)
    assert.equal(hits.compiled, 0)
  })

  await step('a controller that is pulled out lets go of its pads, and works again when it is back', async () => {
    await litIs(1, true)
    await send([0x90, 36, 90])
    await page.waitForTimeout(A_HOLD)
    await litIs(1, false)
    await page.evaluate((name) => window.rig.unplug(name), DESK)
    await says(/Desk Eight unplugged/)
    await litIs(1, true)
    await page.evaluate((name) => window.rig.plug(name), DESK)
    await says(/Desk Eight connected/)
    await send([0x90, 36, 90], [0x80, 36, 0])
    await litIs(1, false)
  })

  await step('the same knobs work on the next sketch, which holds none of this', async () => {
    assert.doesNotMatch(await stored(), /CC|Desk|midi/i)
    await goto(hashOf('speed = 0\nnoise(3 /* slider 1: 1 to 5 */).kaleid(4) /* pad 1 */.out(o0)'))
    assert.deepEqual(await asked(), [], 'opening a link asked for MIDI')
    await page.evaluate((name) => window.rig.plug(name), DESK)
    await page.keyboard.press('p')
    await becomes('MIDI asked for', asked, (calls) => calls.length === 1)
    await page.waitForFunction(() => document.querySelector('.perform-bar button:not(:disabled)'))
    await send([0xb0, 21, 10], [0x90, 36, 90], [0x80, 36, 0])
    await litIs(1, false)
    // Two frames, so that the knob was seen where it stands before it moves on.
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await send([0xb0, 21, 127])
    await levelIs(1, 1)
  })

  await step('knobs also work beside the blocks, where each turn is its own undo step', async () => {
    await page.keyboard.press('p')
    await page.waitForSelector('[data-stacks]')
    await send([0xb0, 21, 0])
    await storedAs(/noise\(1 /)
    await page.waitForTimeout(1100) // The pause between two turns.
    await send([0xb0, 21, 127])
    await storedAs(/noise\(5 /)
    await page.keyboard.press('Meta+z')
    await storedAs(/noise\(1 /)
    await page.keyboard.press('Meta+z')
    await storedAs(/noise\(5 /)
  })
}

/** Controllers speak in different ways. Nobody should have to know which way theirs does. */
async function kinds(app: App): Promise<void> {
  const { page, goto, complaints } = app
  const { becomes, level, levelIs, lit, litIs, storedAs, button } = helpers(app)
  const step = steps(complaints)
  const knobIs = (place: 'column' | 'pad-place', slot: number, wanted: string) => becomes(`${place} ${slot}`, () => page.locator(`.${place}:nth-child(${slot}) .learn-knob`).innerText(), (text) => text === wanted)
  /** One message every 15 ms, about as fast as a hand turns. */
  const turn = (name: string, ...messages: number[][]) =>
    page.evaluate(
      async ([name, messages]) => {
        for (const message of messages) {
          window.rig.send(name, [message])
          await new Promise((done) => setTimeout(done, 15))
        }
      },
      [name, messages] as const,
    )
  const times = (count: number, message: number[]) => Array<number[]>(count).fill(message)
  const setUp = async (name: string) => {
    await goto()
    await page.evaluate(() => localStorage.removeItem('hydra-blocks.midi'))
    await goto(hashOf(CHOSEN))
    await page.keyboard.press('p')
    await button('MIDI').click()
    await page.waitForSelector('.learning')
    await page.evaluate((name) => window.rig.plug(name), name)
    await knobIs('column', 1, 'Turn a knob')
  }

  await step('endless knobs turn a slider both ways, also after a reload', async () => {
    await setUp('Endless')
    await turn('Endless', ...times(6, [0xb0, 16, 1]))
    await knobIs('column', 1, 'CC 16')
    await turn('Endless', ...times(6, [0xb0, 17, 127])) // Turned left first.
    await knobIs('column', 2, 'CC 17')
    await button('MIDI').click()
    const before = await level(1)
    await turn('Endless', ...times(20, [0xb0, 16, 1]))
    await levelIs(1, before + 0.2, 0.002)
    await turn('Endless', ...times(30, [0xb0, 16, 127]))
    await levelIs(1, before - 0.1, 0.002)
    await turn('Endless', ...times(12, [0xb0, 16, 120])) // Fast, and past the end.
    await levelIs(1, 0)
    await turn('Endless', [0xb0, 16, 1])
    await levelIs(1, 0.01, 0.002)
    await page.reload()
    await page.waitForSelector('[data-stacks] [data-block]')
    await page.evaluate(() => window.rig.plug('Endless'))
    await page.keyboard.press('p')
    await becomes('the controller', () => page.evaluate(() => window.rig.asked.length), (asked) => asked === 1)
    const again = await level(1)
    await turn('Endless', ...times(5, [0xb0, 16, 1]))
    await levelIs(1, again + 0.05, 0.002)
  })

  await step('the faders of a mixing controller are sliders, and the touch of a hand is no pad', async () => {
    await setUp('Mixer')
    await turn('Mixer', [0x90, 104, 127], [0xe0, 0, 60], [0xe0, 64, 60], [0x90, 104, 0])
    await turn('Mixer', [0x90, 105, 127], [0xe1, 0, 30], [0xe1, 64, 30], [0x90, 105, 0])
    await knobIs('column', 1, 'Bend')
    await knobIs('column', 2, 'Bend ch 2')
    await turn('Mixer', [0x90, 104, 127], [0xe0, 0, 61], [0x90, 104, 0])
    await knobIs('pad-place', 1, 'Hit a pad')
    await button('MIDI').click()
    await turn('Mixer', [0xe0, 127, 127])
    await levelIs(1, 1)
    await turn('Mixer', [0xe0, 1, 64])
    await levelIs(1, 8193 / 16383, 0.0002)
  })

  await step('a fine knob takes one place, and stands between the steps of a plain one', async () => {
    await setUp('Fine')
    const at = (value: number) => page.evaluate(([msb, lsb]) => window.rig.send('Fine', [[0xb0, 7, msb], [0xb0, 39, lsb]]), [value >> 7, value & 127] as const)
    for (let value = 8000; value < 8040; value += 5) await at(value)
    await knobIs('column', 1, 'CC 7')
    await knobIs('column', 2, 'Turn a knob')
    await button('MIDI').click()
    await at(16383)
    await levelIs(1, 1)
    await at(8250)
    await storedAs(/osc\(22\.14 /) // The plain steps beside it are 21.84 and 22.16.
  })

  await step('a button that never says it was let go switches every time', async () => {
    await setUp('Pedal')
    await page.getByRole('button', { name: 'Learn pad 1' }).click()
    await page.evaluate(() => window.rig.send('Pedal', [[0xb0, 80, 127]]))
    await knobIs('pad-place', 1, 'CC 80')
    await button('MIDI').click()
    for (let i = 0; i < 3; i++) {
      const before = await lit(1)
      await page.waitForTimeout(A_HOLD)
      await page.evaluate(() => window.rig.send('Pedal', [[0xb0, 80, 127]]))
      await litIs(1, !before)
    }
  })
}

async function trouble(app: App): Promise<void> {
  const { page, goto, complaints } = app
  const { button, says, asked, at, becomes, level } = helpers(app)
  const step = steps(complaints)
  const answering = async (answer: Answer) => {
    await goto(hashOf(CHOSEN))
    await page.evaluate((a) => localStorage.setItem('rig', a), answer)
    await goto(hashOf(CHOSEN))
    await page.keyboard.press('p')
    await button('MIDI').click()
  }
  await step('a refusal is said, and can be asked again', async () => {
    await answering('refuse')
    await says(/MIDI is not allowed for this page/)
    assert.equal(await page.locator('.learning').count(), 0)
    await page.evaluate(() => (window.rig.answer = 'allow'))
    await button('MIDI').click()
    await page.waitForSelector('.learning')
    assert.equal((await asked()).length, 2)
  })
  await step('a browser without MIDI says so, and the screen still plays', async () => {
    await answering('missing')
    await says(/This browser has no MIDI/)
    const column = await at('[data-control="slider 2"]')
    await page.mouse.move(column.x, 300)
    await page.mouse.down()
    await page.mouse.move(column.x, 200, { steps: 4 })
    await page.mouse.up()
    await becomes('slider 2', () => level(2), (now) => now > 0.45)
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
    await says(/Old Desk not connected/)
  })
  await step('a slider whose block is off says so, and so does one on a formula', async () => {
    await goto(hashOf('speed = 0\nosc(12)\n  // .rotate(1 /* slider 1: 0 to 3 */)\n  .kaleid(() => time + mouse.x * 0 + 4 /* slider 2: 0 to 3 */)\n  .out(o0)'))
    await page.keyboard.press('p')
    assert.match(await page.locator('[data-control="slider 1"]').innerText(), /off/)
    assert.match(await page.locator('[data-control="slider 2"]').innerText(), /formula/)
  })
}
