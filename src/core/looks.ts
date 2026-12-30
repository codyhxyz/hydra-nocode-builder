// What hydra-synth's definitions do not say: how far a number usefully goes, plainer names for
// settings, and what a fresh block starts with. Keys are checked against the catalogue on load,
// so a renamed function cannot leave a stale entry behind.
import { isClock, type Clock, type NumberPlace } from './board.ts'
import { CATALOGUE, defOf } from './catalogue.ts'
import { chainFrom, copyChain, find } from './edit.ts'
import { makeBlock, num, type Block, type Chain, type Pad, type Program, type Slider, type TextureId } from './program.ts'

export interface Range {
  min: number
  max: number
  step: number
}

const range = (min: number, max: number, step: number): Range => ({ min, max, step })
const SHARE = range(0, 1, 0.01)
const SIGNED = range(-1, 1, 0.01)
const COUNT = range(1, 20, 1)
const TURN = range(-3.14, 3.14, 0.01)

/**
 * The span a number is dragged over, not a limit: any number can be typed. The low ends stay clear
 * of values that leave nothing to see, such as an osc frequency or a scale of 0.
 */
const RANGES: Record<string, Range> = {
  'noise.scale': range(0.2, 40, 0.1),
  'noise.offset': range(0, 2, 0.01),
  'voronoi.scale': range(0.5, 40, 0.1),
  'voronoi.speed': range(0, 3, 0.01),
  'voronoi.blending': range(0, 3, 0.01),
  'osc.frequency': range(1, 120, 0.5),
  'osc.sync': range(-1, 1, 0.01),
  'osc.offset': range(0, 6.28, 0.01),
  'shape.sides': range(2, 20, 1),
  'shape.radius': range(0.05, 1.5, 0.01),
  'shape.smoothing': SHARE,
  'gradient.speed': range(0, 4, 0.01),
  'solid.r': SHARE,
  'solid.g': SHARE,
  'solid.b': SHARE,
  'solid.a': SHARE,
  'rotate.angle': TURN,
  'rotate.speed': SIGNED,
  'scale.amount': range(0.05, 5, 0.01),
  'scale.xMult': range(0.05, 5, 0.01),
  'scale.yMult': range(0.05, 5, 0.01),
  'scale.offsetX': SHARE,
  'scale.offsetY': SHARE,
  'pixelate.pixelX': range(1, 200, 1),
  'pixelate.pixelY': range(1, 200, 1),
  'posterize.bins': range(1, 16, 1),
  'posterize.gamma': range(0.1, 3, 0.01),
  'shift.r': SIGNED,
  'shift.g': SIGNED,
  'shift.b': SIGNED,
  'shift.a': SIGNED,
  'repeat.repeatX': COUNT,
  'repeat.repeatY': COUNT,
  'repeat.offsetX': SHARE,
  'repeat.offsetY': SHARE,
  'modulateRepeat.repeatX': COUNT,
  'modulateRepeat.repeatY': COUNT,
  'modulateRepeat.offsetX': SHARE,
  'modulateRepeat.offsetY': SHARE,
  'repeatX.reps': COUNT,
  'repeatX.offset': SHARE,
  'modulateRepeatX.reps': COUNT,
  'modulateRepeatX.offset': SHARE,
  'repeatY.reps': COUNT,
  'repeatY.offset': SHARE,
  'modulateRepeatY.reps': COUNT,
  'modulateRepeatY.offset': SHARE,
  'kaleid.nSides': range(1, 24, 1),
  'modulateKaleid.nSides': range(1, 24, 1),
  'scroll.scrollX': SIGNED,
  'scroll.scrollY': SIGNED,
  'scroll.speedX': SIGNED,
  'scroll.speedY': SIGNED,
  'scrollX.scrollX': SIGNED,
  'scrollX.speed': SIGNED,
  'modulateScrollX.scrollX': SIGNED,
  'modulateScrollX.speed': SIGNED,
  'scrollY.scrollY': SIGNED,
  'scrollY.speed': SIGNED,
  'modulateScrollY.scrollY': SIGNED,
  'modulateScrollY.speed': SIGNED,
  'add.amount': SHARE,
  'sub.amount': SHARE,
  'blend.amount': SHARE,
  'mult.amount': SHARE,
  'modulate.amount': SIGNED,
  'modulateScale.multiple': range(-3, 3, 0.01),
  'modulateScale.offset': range(0, 3, 0.01),
  'modulatePixelate.multiple': range(0, 200, 1),
  'modulatePixelate.offset': range(1, 100, 1),
  'modulateRotate.multiple': TURN,
  'modulateRotate.offset': TURN,
  'modulateHue.amount': range(0, 200, 1),
  'invert.amount': SHARE,
  'contrast.amount': range(0, 4, 0.01),
  'brightness.amount': SIGNED,
  'luma.threshold': SHARE,
  'luma.tolerance': SHARE,
  'thresh.threshold': SHARE,
  'thresh.tolerance': SHARE,
  'color.r': range(-2, 2, 0.01),
  'color.g': range(-2, 2, 0.01),
  'color.b': range(-2, 2, 0.01),
  'color.a': SHARE,
  'saturate.amount': range(0, 5, 0.01),
  'hue.hue': SHARE,
  'colorama.amount': range(0, 1, 0.005),
  'r.scale': range(0, 3, 0.01),
  'r.offset': SIGNED,
  'g.scale': range(0, 3, 0.01),
  'g.offset': SIGNED,
  'b.scale': range(0, 3, 0.01),
  'b.offset': SIGNED,
  'a.scale': range(0, 3, 0.01),
  'a.offset': SIGNED,
}

/** Settings whose Hydra name does not say what they do. */
const LABELS: Record<string, string> = {
  'osc.sync': 'speed',
  'osc.offset': 'color',
  'noise.offset': 'speed',
  'shape.radius': 'size',
  'shape.smoothing': 'blur',
  'kaleid.nSides': 'sides',
  'modulateKaleid.nSides': 'sides',
  'scale.xMult': 'width',
  'scale.yMult': 'height',
  'scale.offsetX': 'center x',
  'scale.offsetY': 'center y',
  'pixelate.pixelX': 'across',
  'pixelate.pixelY': 'down',
  'posterize.bins': 'colors',
  'repeat.repeatX': 'across',
  'repeat.repeatY': 'down',
  'repeat.offsetX': 'shift x',
  'repeat.offsetY': 'shift y',
  'modulateRepeat.repeatX': 'across',
  'modulateRepeat.repeatY': 'down',
  'modulateRepeat.offsetX': 'shift x',
  'modulateRepeat.offsetY': 'shift y',
  'repeatX.reps': 'across',
  'repeatX.offset': 'shift',
  'modulateRepeatX.reps': 'across',
  'modulateRepeatX.offset': 'shift',
  'repeatY.reps': 'down',
  'repeatY.offset': 'shift',
  'modulateRepeatY.reps': 'down',
  'modulateRepeatY.offset': 'shift',
  'scroll.scrollX': 'x',
  'scroll.scrollY': 'y',
  'scroll.speedX': 'speed x',
  'scroll.speedY': 'speed y',
  'scrollX.scrollX': 'x',
  'modulateScrollX.scrollX': 'amount',
  'scrollY.scrollY': 'y',
  'modulateScrollY.scrollY': 'amount',
  'modulateScale.multiple': 'amount',
  'modulateScale.offset': 'start',
  'modulatePixelate.multiple': 'amount',
  'modulatePixelate.offset': 'start',
  'modulateRotate.multiple': 'amount',
  'modulateRotate.offset': 'start',
  'thresh.threshold': 'cut',
  'thresh.tolerance': 'blur',
  'luma.threshold': 'cut',
  'luma.tolerance': 'blur',
  'hue.hue': 'turn',
}

const CHANNELS: Record<string, string> = { r: 'red', g: 'green', b: 'blue', a: 'alpha' }

/** Numbers for a fresh block where Hydra's own default is invisible, black or grey. */
const FRESH: Record<string, number[]> = {
  osc: [10, 0.1, 1.2],
  noise: [4, 0.2],
  gradient: [0.5],
  solid: [0.95, 0.2, 0.35],
  shape: [4, 0.4, 0.02],
  rotate: [0.6],
  scroll: [0.2, 0.2],
  scrollX: [0.25],
  scrollY: [0.25],
  modulate: [0.25],
  modulateHue: [60],
  modulatePixelate: [40, 8],
  colorama: [0.35],
  shift: [0.3],
  color: [1, 0.35, 0.75],
  brightness: [0.25],
  hue: [0.35],
}

/** What a fresh blend or modulate block holds. */
const MOUTHS: Record<string, string> = {
  add: 'osc(8, 0.1, 1.4)',
  sub: 'osc(8, 0.1, 1.4)',
  mult: 'osc(8, 0.1, 1.4)',
  blend: 'osc(8, 0.1, 1.4)',
  diff: 'osc(8, 0.1, 1.4)',
  layer: 'shape(5, 0.45, 0.01).color(1, 0.8, 0.2).luma(0.2)',
  mask: 'shape(4, 0.55, 0.2)',
  modulate: 'noise(3, 0.2)',
  modulateRepeat: 'osc(6, 0.1)',
  modulateRepeatX: 'osc(6, 0.1)',
  modulateRepeatY: 'osc(6, 0.1)',
  modulateKaleid: 'osc(6, 0.1)',
  modulateScrollX: 'osc(6, 0.1)',
  modulateScrollY: 'osc(6, 0.1)',
  modulateScale: 'osc(6, 0.1)',
  modulatePixelate: 'noise(3, 0.2)',
  modulateRotate: 'osc(4, 0.1)',
  // Bends by the difference between colour channels, so a grey picture in here does nothing.
  modulateHue: 'osc(6, 0.1, 1.4)',
}

/** Everyday words that find a block. */
export const WORDS: Record<string, string> = {
  osc: 'stripes lines waves bars oscillator',
  noise: 'clouds smoke random blobs',
  voronoi: 'cells cracks stones glass',
  shape: 'circle triangle square polygon',
  gradient: 'rainbow fade colors',
  solid: 'plain flat single color fill',
  src: 'feedback output camera image video screen',
  rotate: 'spin turn angle',
  scale: 'zoom size bigger smaller',
  pixelate: 'blocks mosaic low resolution',
  repeat: 'tile grid copies',
  repeatX: 'tile columns copies',
  repeatY: 'tile rows copies',
  kaleid: 'mirror kaleidoscope symmetry mandala flower',
  scroll: 'move slide pan',
  scrollX: 'move slide sideways',
  scrollY: 'move slide up down',
  posterize: 'fewer colors poster steps',
  shift: 'color offset',
  invert: 'negative opposite',
  contrast: 'punch strong',
  brightness: 'light dark',
  luma: 'cut out transparent dark key',
  thresh: 'black and white threshold',
  color: 'tint red green blue',
  saturate: 'vivid gray grey black and white',
  hue: 'recolor tint turn',
  colorama: 'rainbow psychedelic colors',
  add: 'lighten plus glow',
  sub: 'subtract minus darken',
  layer: 'on top overlay',
  blend: 'mix fade crossfade',
  mult: 'multiply darken',
  diff: 'difference negative',
  mask: 'cut out window stencil',
  modulate: 'warp distort bend melt liquid',
  modulateRepeat: 'warp tile',
  modulateRepeatX: 'warp columns',
  modulateRepeatY: 'warp rows',
  modulateKaleid: 'warp mirror',
  modulateScrollX: 'warp slide sideways',
  modulateScrollY: 'warp slide up down',
  modulateScale: 'warp zoom',
  modulatePixelate: 'warp mosaic',
  modulateRotate: 'warp spin twist swirl',
  modulateHue: 'warp by color smear',
  r: 'red channel',
  g: 'green channel',
  b: 'blue channel',
  a: 'alpha channel',
}

for (const [table, entries] of Object.entries({ RANGES, LABELS }))
  for (const key of Object.keys(entries)) {
    const [fn = '', param] = key.split('.')
    if (!defOf(fn).params.some((p) => p.name === param)) throw new Error(`${table} names ${key}, which hydra-synth does not have`)
  }
for (const def of CATALOGUE.values()) for (const param of def.params) if (!RANGES[`${def.name}.${param.name}`]) throw new Error(`RANGES is missing ${def.name}.${param.name}`)
for (const name of [...Object.keys(FRESH), ...Object.keys(WORDS)]) defOf(name)

export function rangeOf(fn: string, param: string): Range {
  const found = RANGES[`${fn}.${param}`]
  if (!found) throw new Error(`no range for ${fn}.${param}`)
  return found
}

/** A setting's name in the interface. Hydra's own name stands when it is plain enough. */
export const labelOf = (fn: string, param: string): string => LABELS[`${fn}.${param}`] ?? CHANNELS[param] ?? param

const mouths = new Map(Object.entries(MOUTHS).map(([fn, code]) => [defOf(fn).name, chainFrom(code)]))

/** A block as it comes out of the palette. Its preview there uses exactly these numbers. */
export function freshBlock(fn: string, texture?: TextureId): Block {
  const def = defOf(fn)
  const numbers = FRESH[fn] ?? []
  let input: Chain | null = null
  if (def.takesChain) {
    const mouth = mouths.get(fn)
    if (!mouth) throw new Error(`MOUTHS is missing ${fn}`)
    input = copyChain(mouth)
  }
  return makeBlock(fn, { args: def.params.map((param, i) => num(numbers[i] ?? param.default)), input, ...(texture ? { texture } : {}) })
}

/** The sketch's own numbers. */
export const CLOCK_RANGE: Record<Clock, Range> = { speed: { min: 0, max: 4, step: 0.01 }, bpm: { min: 10, max: 200, step: 1 } }

// What sliders and pads are called when nobody named them

function blockOf(program: Program, id: string): Block {
  const at = find(program, id)
  if (!at) throw new Error(`no block ${id}`)
  return at.block
}

/** The range and name of a number, wherever it is. */
export function lookAt(program: Program, { block, index }: NumberPlace): { range: Range; label: string } {
  if (isClock(block)) return { range: CLOCK_RANGE[block], label: block }
  const { fn } = blockOf(program, block)
  const param = defOf(fn).params[index]
  if (!param) throw new Error(`${fn} has no slot ${index}`)
  return { range: rangeOf(fn, param.name), label: `${fn} ${labelOf(fn, param.name)}` }
}

const several = (first: string, count: number): string => (count > 1 ? `${first} +${count - 1}` : first)
export function sliderName(program: Program, { name, moves }: Slider): string {
  const [first] = moves
  return name || (first ? several(lookAt(program, first).label, moves.length) : '')
}
export function padName(program: Program, { name, flips }: Pad): string {
  const [first] = flips
  return name || (first ? several('show' in first ? first.show : blockOf(program, first.block).fn, flips.length) : '')
}
