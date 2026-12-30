// Serves the built app and opens it in one headless browser. Everything is closed again, whatever happens.
import assert from 'node:assert/strict'
import { chromium, type Page } from 'playwright'
import { preview } from 'vite'
import { shareLink } from '../src/core/links.ts'

export interface App {
  page: Page
  /** Console warnings and errors since the last call. */
  complaints: () => string[]
  goto: (hash?: string) => Promise<void>
}

/** Said about things that are not this app's: how the tests read pixels, and meyda, the library Hydra listens with. */
const NOISE = [/GPU stall due to ReadPixels/, /ScriptProcessorNode is deprecated/]

export async function withApp(run: (app: App) => Promise<void>, size = { width: 1280, height: 800 }, scale = 1): Promise<void> {
  const server = await preview({ preview: { port: 0, host: '127.0.0.1', open: false }, logLevel: 'error' })
  const base = server.resolvedUrls?.local[0]
  if (!base) throw new Error('the preview server has no address')
  // Metal through ANGLE: the real graphics card, without a window. The camera and microphone are
  // Chromium's made-up ones, allowed without asking, so a test never opens the real ones.
  const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--ignore-gpu-blocklist', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
  try {
    const context = await browser.newContext({ viewport: size, deviceScaleFactor: scale, permissions: ['clipboard-read', 'clipboard-write'], reducedMotion: 'reduce' })
    const page = await context.newPage()
    let heard: string[] = []
    page.on('console', (message) => {
      if (['warning', 'error'].includes(message.type()) && !NOISE.some((n) => n.test(message.text()))) heard.push(`${message.type()}: ${message.text()}`)
    })
    page.on('pageerror', (error) => heard.push(`uncaught: ${error.message}`))
    await run({
      page,
      complaints: () => heard.splice(0),
      goto: async (hash = '') => {
        await page.goto('about:blank')
        await page.goto(base + hash)
        await page.waitForSelector('[data-stacks] [data-block]')
      },
    })
    heard = []
  } finally {
    await browser.close()
    await server.close()
  }
}

/** The part of an address that opens a sketch. */
export const hashOf = (code: string): string => new URL(shareLink('http://x/', code)).hash

/** Runs named steps one after another. A console warning fails the step it came in. */
export function steps(complaints: App['complaints']) {
  let count = 0
  return async (name: string, run: () => Promise<void>): Promise<void> => {
    await run()
    assert.deepEqual(complaints(), [], `console during "${name}"`)
    console.log(`  ok ${++count} ${name}`)
  }
}

/** Share of pixels that differ visibly between two PNGs in base64, 0 to 1. */
export const differenceOf = (page: Page, a: string, b: string): Promise<number> =>
  page.evaluate(async ([one, two]) => {
    const pixels = async (png: string) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob())
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d') as OffscreenCanvasRenderingContext2D
      context.drawImage(bitmap, 0, 0)
      return context.getImageData(0, 0, bitmap.width, bitmap.height).data
    }
    const [p, q] = [await pixels(one as string), await pixels(two as string)]
    let changed = 0
    for (let i = 0; i < p.length; i += 4) if (Math.abs((p[i] ?? 0) - (q[i] ?? 0)) + Math.abs((p[i + 1] ?? 0) - (q[i + 1] ?? 0)) + Math.abs((p[i + 2] ?? 0) - (q[i + 2] ?? 0)) > 24) changed++
    return changed / (p.length / 4)
  }, [a, b])
