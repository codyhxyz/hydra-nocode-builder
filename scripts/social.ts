// Draws the pictures that link previews show, a sketch with the name on blocks: one for GitHub, one for the site.
import { hashOf, withApp } from '../e2e/app.ts'

const SKETCH = `speed = 0

osc(11.5, 0, 1.3)
  .modulate(noise(2.2), 0.4)
  .posterize(4, 1)
  .kaleid(8)
  .contrast(1.9)
  .out(o0)
`

const PICTURES = [
  { file: '../docs/social.png', width: 1280, height: 640 },
  { file: '../public/og.png', width: 1200, height: 630 },
]

for (const { file, width, height } of PICTURES) await withApp(
  async ({ page, goto }) => {
    await goto(hashOf(SKETCH))
    await page.getByRole('button', { name: 'Hide' }).click()
    // The hint on how to get them back goes by itself.
    await page.locator('.message').waitFor({ state: 'detached' })
    await page.evaluate(() => {
      document.body.insertAdjacentHTML(
        'beforeend',
        `<style>
          #social { position: fixed; inset: 0; z-index: 99; display: grid; align-content: center; justify-items: start; padding-left: 88px; margin: 0; }
          #social div { border: 5px solid #000; border-radius: 22px; color: #000; padding: 20px 44px 26px 36px; font-variation-settings: 'CASL' 1; }
          #social .name { background: var(--source); font-size: 118px; font-weight: 800; line-height: 1; letter-spacing: -0.02em; }
          #social .line { background: var(--geometry); font-size: 44px; font-weight: 700; line-height: 1.2; margin-top: -5px; }
          #social .live { background: var(--color); }
        </style>
        <div id="social"><div class="name">Hydra blocks</div><div class="line">Snap together a modular video synth</div><div class="line live">Play it live</div></div>`,
      )
    })
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(500)
    await page.screenshot({ path: new URL(file, import.meta.url).pathname })
  },
  { width, height },
)
