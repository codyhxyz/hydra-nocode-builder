// Serves the built app and opens it in one headless browser. Everything is closed again, whatever happens.
import { chromium, type Page } from 'playwright'
import { preview } from 'vite'

export interface App {
  page: Page
  /** Console warnings and errors since the last call. */
  complaints: () => string[]
  goto: (hash?: string) => Promise<void>
}

/** Said about things that are not this app's: how the tests read pixels, and meyda, the library Hydra listens with. */
const NOISE = [/GPU stall due to ReadPixels/, /ScriptProcessorNode is deprecated/]

export async function withApp(run: (app: App) => Promise<void>, size = { width: 1280, height: 800 }): Promise<void> {
  const server = await preview({ preview: { port: 0, host: '127.0.0.1', open: false }, logLevel: 'error' })
  const base = server.resolvedUrls?.local[0]
  if (!base) throw new Error('the preview server has no address')
  // Metal through ANGLE: the real graphics card, without a window. The camera and microphone are
  // Chromium's made-up ones, allowed without asking, so a test never opens the real ones.
  const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--ignore-gpu-blocklist', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
  try {
    const context = await browser.newContext({ viewport: size, permissions: ['clipboard-read', 'clipboard-write'], reducedMotion: 'reduce' })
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
