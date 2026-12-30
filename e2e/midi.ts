// A made-up Web MIDI for the page: controllers that are plugged in, played and pulled out by the test.
import type { Page } from 'playwright'

export type Answer = 'allow' | 'refuse' | 'missing'

interface Rig {
  asked: (MIDIOptions | undefined)[]
  answer: Answer
  plug(name: string): void
  unplug(name: string): void
  send(name: string, messages: number[][]): void
}
declare global {
  interface Window {
    rig: Rig
  }
}

/** Has to run before the page loads. */
export async function rigMidi(page: Page): Promise<void> {
  await page.addInitScript(() => {
    if (location.protocol === 'about:') return // The empty page between two sketches has no storage.
    const access = Object.assign(new EventTarget(), { inputs: new Map<string, object>(), outputs: new Map(), sysexEnabled: false })
    const makeInput = (name: string) =>
      Object.assign(new EventTarget(), {
        id: `${name} ${access.inputs.size} ${performance.now()}`,
        name,
        state: 'connected',
        connection: 'closed',
        onmidimessage: null as ((event: { data: Uint8Array; timeStamp: number }) => void) | null,
        async open() {
          this.connection = 'open'
          return this
        },
      })
    type Input = ReturnType<typeof makeInput>
    const named = (name: string) => [...access.inputs.values()].find((i) => (i as Input).name === name) as Input
    window.rig = {
      asked: [],
      answer: (localStorage.getItem('rig') ?? 'allow') as Answer,
      plug(name) {
        const input = makeInput(name)
        access.inputs.set(input.id, input)
        access.dispatchEvent(new Event('statechange'))
      },
      unplug(name) {
        const input = named(name)
        input.state = 'disconnected'
        access.inputs.delete(input.id)
        access.dispatchEvent(new Event('statechange'))
      },
      send(name, messages) {
        for (const bytes of messages) named(name).onmidimessage?.({ data: new Uint8Array(bytes), timeStamp: performance.now() })
      },
    }
    const ask =
      window.rig.answer === 'missing'
        ? undefined
        : async (options?: MIDIOptions) => {
            window.rig.asked.push(options)
            if (window.rig.answer === 'refuse') throw new DOMException('Permission denied', 'NotAllowedError')
            return access
          }
    Object.defineProperty(navigator, 'requestMIDIAccess', { value: ask, configurable: true })
  })
}
