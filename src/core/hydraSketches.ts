// The sketches hydra.ojack.xyz opens with. They belong to the artists named in them and are under
// CC BY-NC-SA 4.0, so none is kept here: they are read from Hydra's repository when asked for.
import { decodeSketch } from './links.ts'
import { parseCode } from './parse.ts'
import type { Program } from './program.ts'

export const HYDRA_SKETCHES = 'https://raw.githubusercontent.com/hydra-synth/hydra/main/src/stores/examples.json'
export const HYDRA_SKETCH_LICENSE = 'https://creativecommons.org/licenses/by-nc-sa/4.0/'
/** The line Hydra itself puts on top of these sketches (hydra-synth/hydra, src/stores/gallery.js). */
const LICENSE_LINE = `// licensed with CC BY-NC-SA 4.0 ${HYDRA_SKETCH_LICENSE}`

export interface HydraSketch {
  id: string
  /** With its licence on top. */
  code: string
  /** What the artist wrote above the code: a title, a name, or both. */
  credit: string[]
  program: Program | null
  /** Whether the blocks draw what Hydra draws. */
  whole: boolean
}

const LINK = /https?:|www\.|\.(com|io|online|net|xyz)\b|^(twitter|instagram|ig)\b|^@/i

/** The comment at the top, up to its first gap. Addresses and handles are left to the code, unless there is nothing else. */
export function creditOf(code: string): string[] {
  const lines: string[] = []
  for (const line of code.trimStart().split('\n')) {
    const text = /^\s*\/\/(.*)$/.exec(line)?.[1]?.trim()
    if (!text) break
    lines.push(text)
  }
  const named = lines.filter((line) => !LINK.test(line))
  return (named.length ? named : lines).slice(0, 3)
}

export function readHydraSketches(json: unknown): HydraSketch[] {
  if (!Array.isArray(json)) throw new Error('Hydra keeps its sketches in another form now')
  return json.map((entry: { sketch_id?: unknown; code?: unknown }) => {
    if (typeof entry.sketch_id !== 'string' || typeof entry.code !== 'string') throw new Error('Hydra keeps its sketches in another form now')
    const written = decodeSketch(entry.code).trim()
    const { program, issues } = parseCode(written)
    const code = written.includes(LICENSE_LINE) ? written : `${LICENSE_LINE}\n${written}`
    return { id: entry.sketch_id, code, credit: creditOf(written), program, whole: program !== null && !issues.some((i) => i.changesPicture) }
  })
}
