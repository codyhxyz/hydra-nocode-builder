// Runs sketches through hydra-synth's own generator without a screen, to compare what they compile to.
import type { HydraArg, HydraGenerators, HydraPass, HydraTexture } from 'hydra-synth'
import GeneratorFactory from '../node_modules/hydra-synth/src/generator-factory.js'
import type { FormulaEnv } from '../src/core/formula.ts'
import { OUTPUTS, SOURCES, type OutputId, type Program, type TextureId } from '../src/core/program.ts'
import { evaluate, hydraSteps } from '../src/core/values.ts'
import { buildChain, slotsOf } from '../src/render/build.ts'

const textures = Object.fromEntries([...OUTPUTS, ...SOURCES].map((id) => [id, { getTexture: () => id }])) as Record<TextureId, HydraTexture>

function makeGenerators(render: (passes: HydraPass[]) => void): HydraGenerators {
  return new GeneratorFactory({ defaultOutput: { precision: 'mediump', render }, defaultUniforms: {} }).generators
}

const generators = makeGenerators(() => {
  throw new Error('nothing should be sent to an output here')
})

const now = (time: number): FormulaEnv => ({ time, bpm: 30, width: 1280, height: 720, mouse: { x: 320, y: 90 }, fft: [0.1, 0.2, 0.3, 0.4] })
const TIMES = [0.5, 3.25, 17]

/** What a pass draws: its shader text and what its moving inputs are at a few moments. */
function summary(pass: HydraPass, at: (time: number) => void) {
  const readings = TIMES.map((time) => {
    at(time)
    return Object.fromEntries(
      Object.entries(pass.uniforms)
        .filter(([, value]) => typeof value === 'function')
        .map(([name, value]) => [name, (value as (context: null, props: object) => unknown)(null, { time, bpm: 30 })]),
    )
  })
  return { frag: pass.frag, readings }
}

/** The program built by this app's interpreter, with numbers passed the way the written code passes them. */
export function fromBlocks(program: Program): Partial<Record<OutputId, object>> {
  let env = now(0)
  const result: Partial<Record<OutputId, object>> = {}
  for (const out of OUTPUTS) {
    const chain = program.outputs[out]
    if (!chain) continue
    const slots = slotsOf(chain)
    const built = buildChain(chain, generators, (id) => textures[id], (i): HydraArg => {
      const value = slots[i]
      if (!value) throw new Error(`no slot ${i}`)
      if (value.kind === 'number') return value.value
      if (value.kind === 'steps') return hydraSteps(value)
      return () => evaluate(value, env)
    })
    const [pass] = built.glsl()
    if (pass) result[out] = summary(pass, (time) => (env = now(time)))
  }
  return result
}

/** The same program as text, run the way the Hydra editor runs it. */
export function fromCode(code: string): Partial<Record<OutputId, object>> {
  const passes: Partial<Record<OutputId, HydraPass>> = {}
  let env = now(0)
  const outputs = Object.fromEntries(
    OUTPUTS.map((out) => [out, { precision: 'mediump', getTexture: () => out, render: ([pass]: HydraPass[]) => (passes[out] = pass) }]),
  )
  const quiet = new Proxy({}, { get: () => () => undefined })
  const scope: Record<string, unknown> = {
    ...makeGenerators(([pass]) => (passes.o0 = pass)),
    ...outputs,
    ...Object.fromEntries(SOURCES.map((id) => [id, new Proxy(textures[id], { get: (t, key) => (key === 'getTexture' ? t.getTexture : typeof key === 'string' && key.startsWith('init') ? () => undefined : undefined) })])),
    render: () => undefined,
    quiet,
    a: { get fft() { return env.fft } },
    mouse: { get x() { return env.mouse.x }, get y() { return env.mouse.y } },
    width: env.width,
    height: env.height,
  }
  const clock = { get time() { return env.time }, get bpm() { return env.bpm } }
  let assigned = {}
  const world = new Proxy(scope, {
    has: (_, key) => key !== 'Math' && key !== 'undefined',
    get: (target, key) => (key === Symbol.unscopables ? undefined : key in clock ? clock[key as keyof typeof clock] : target[key as string]),
    set: (_, key, value) => ((assigned = { ...assigned, [key]: value }), true),
  })
  new Function('world', `with (world) { ${code}\n }`)(world)
  return Object.fromEntries(Object.entries(passes).map(([out, pass]) => [out, summary(pass, (time) => (env = now(time)))]))
}
