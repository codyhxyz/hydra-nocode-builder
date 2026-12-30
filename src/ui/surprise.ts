import { seeded, surpriseProgram } from '../core/surprise.ts'
import type { Program } from '../core/program.ts'
import { measure, score } from '../render/judge.ts'
import { stage, thumbs } from './engine.ts'
import { change, newGesture, setState } from './store.ts'

const TRIES = 14
const GOOD = 0.85
let looking = false

/** Tries sketches out of sight, one per frame, and shows the first good one. */
export function surprise(): void {
  if (looking) return
  looking = true
  const random = seeded(crypto.getRandomValues(new Uint32Array(1))[0] ?? 0)
  let best: { program: Program; score: number } | null = null
  let tries = 0
  const next = () => {
    const program = surpriseProgram(random)
    const found = score(measure(thumbs.hydra, program, stage.env.time))
    if (!best || found > best.score) best = { program, score: found }
    if (best.score < GOOD && ++tries < TRIES) return void requestAnimationFrame(next)
    looking = false
    newGesture()
    change(best.program, { patch: { selected: null, slot: null, editing: null } })
  }
  setState({ dialog: null })
  next()
}
