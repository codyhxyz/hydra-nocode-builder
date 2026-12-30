// Takes the pictures shown for the starter sketches. Run after changing one: npm run starters
import { shareLink } from '../src/core/links.ts'
import { STARTERS } from '../src/core/starters.ts'
import { withApp } from '../e2e/app.ts'

const only = process.argv.slice(2)
await withApp(
  async ({ page, goto, complaints }) => {
    for (const { id, code } of STARTERS) {
      if (only.length && !only.includes(id)) continue
      await goto(new URL(shareLink('http://x/', code)).hash)
      await page.keyboard.press('h')
      await page.waitForTimeout(4600) // Long enough for feedback to build up and the notice to go.
      await page.screenshot({ path: new URL(`../public/starters/${id}.jpg`, import.meta.url).pathname, type: 'jpeg', quality: 82 })
      const heard = complaints()
      if (heard.length) throw new Error(`${id}: ${heard.join('\n')}`)
      console.log(id)
    }
  },
  { width: 480, height: 270 },
)
