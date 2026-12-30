// The big picture: hydra-synth drawing the current program.
import Hydra from 'hydra-synth'
import type { FormulaEnv } from '../core/formula.ts'
import { OUTPUTS, SOURCES, type OutputId, type Program, type TextureId, type Value } from '../core/program.ts'
import { buildChain, liveSlots, shapeOf, slotsOf } from './build.ts'

export const newHydra = (canvas: HTMLCanvasElement): Hydra =>
  new Hydra({ canvas, makeGlobal: false, autoLoop: false, detectAudio: false, enableStreamCapture: false })

const SILENCE = [0, 0, 0, 0]

export class Stage {
  readonly hydra: Hydra
  /** What moving numbers read. The pointer is measured across the picture, as Hydra measures it across its window. */
  readonly env: FormulaEnv
  private readonly shapes: Partial<Record<OutputId, string>> = {}
  private readonly values = Object.fromEntries(OUTPUTS.map((out) => [out, { current: [] as Value[] }])) as Record<OutputId, { current: Value[] }>
  private program: Program | null = null

  constructor(canvas: HTMLCanvasElement) {
    const hydra = newHydra(canvas)
    this.hydra = hydra
    this.env = {
      get time() {
        return hydra.synth.time
      },
      get bpm() {
        return hydra.synth.bpm
      },
      get fft() {
        return hydra.synth.a?.fft ?? SILENCE
      },
      width: canvas.width,
      height: canvas.height,
      mouse: { x: canvas.width / 2, y: canvas.height / 2 },
    }
  }

  private texture(id: TextureId) {
    const texture = this.hydra.o[OUTPUTS.indexOf(id as OutputId)] ?? this.hydra.s[SOURCES.indexOf(id as never)]
    if (!texture) throw new Error(`no texture ${id}`)
    return texture
  }

  /** Shows a program. Throws when the graphics card refuses its shader, and keeps the picture it had. */
  show(program: Program): void {
    if (program === this.program) return
    const { generators } = this.hydra.generator
    for (const [i, out] of OUTPUTS.entries()) {
      const output = this.hydra.o[i]
      const chain = program.outputs[out]
      const shape = chain ? shapeOf(chain) : undefined
      if (!output) throw new Error(`no output ${out}`)
      if (shape === this.shapes[out]) {
        if (chain) this.values[out].current = slotsOf(chain)
        continue
      }
      const values = { current: chain ? slotsOf(chain) : [] }
      const built = chain ? buildChain(chain, generators, (id) => this.texture(id), liveSlots(values, this.env)) : generators.solid?.(0, 0, 0, 0)
      if (!built) throw new Error('hydra-synth has no solid()')
      output.render(built.glsl())
      this.values[out] = values
      this.shapes[out] = shape
    }
    const { synth } = this.hydra
    synth.speed = program.speed
    synth.bpm = program.bpm
    synth.render(program.shown === 'all' ? undefined : this.hydra.o[OUTPUTS.indexOf(program.shown)])
    this.program = program
  }

  /** Draws an output that is not on screen into `into`. The next `tick` paints over the canvas again. */
  copyHidden(out: OutputId, into: CanvasRenderingContext2D): void {
    const output = this.hydra.o[OUTPUTS.indexOf(out)]
    if (!output) throw new Error(`no output ${out}`)
    this.hydra.renderFbo({ tex0: output.getCurrent(), resolution: [this.hydra.canvas.width, this.hydra.canvas.height] })
    this.copyShown(into)
  }

  copyShown(into: CanvasRenderingContext2D): void {
    into.drawImage(this.hydra.canvas, 0, 0, into.canvas.width, into.canvas.height)
  }

  tick(milliseconds: number): void {
    this.hydra.tick(milliseconds)
  }

  resize(width: number, height: number): void {
    if (this.hydra.canvas.width === width && this.hydra.canvas.height === height) return
    this.hydra.setResolution(width, height)
    this.env.width = width
    this.env.height = height
  }

  /** The pointer's place as a share of the picture. */
  point(x: number, y: number): void {
    this.env.mouse.x = x * this.env.width
    this.env.mouse.y = y * this.env.height
  }
}
