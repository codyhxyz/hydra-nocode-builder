// The stacks: chains of blocks, one for each output in use.
import { useMemo, useRef, useState, type PointerEvent } from 'react'
import { defOf } from '../core/catalogue.ts'
import { copyBlock, copyChain, freeOutput, updateBlock } from '../core/edit.ts'
import { isLive, OUTPUTS, SOURCES, isSource, type Block, type Chain, type OutputId, type SourceId, type SourceInit, type TextureId } from '../core/program.ts'
import { asksFirst } from '../render/media.ts'
import { addStack, mixInto, removeBlock, setSource, show, toggleBlock, uses } from './actions.ts'
import { press } from './drag.ts'
import { media } from './engine.ts'
import { NumberField } from './NumberField.tsx'
import { Outline } from './Outline.tsx'
import { Slot } from './Slot.tsx'
import { afterEdit, change, getState, newGesture, setState, useStore } from './store.ts'
import { PadTag } from './Tag.tsx'
import { Thumb } from './Thumb.tsx'

export function Stacks() {
  const program = useStore((s) => s.program)
  const free = freeOutput(program)
  const carriesChain = useStore((s) => s.drag?.payload.kind === 'chain')
  const aimed = useStore((s) => s.drag?.target?.kind === 'output')
  const choosing = useStore((s) => s.choosing)
  const several = Object.keys(program.outputs).length > 1
  return (
    <section className={`stacks${choosing ? ' choosing' : ''}`} data-stacks aria-label="Blocks">
      {OUTPUTS.map((out) => {
        const chain = program.outputs[out]
        return (
          chain && (
            <div className="output-stack" key={out}>
              <Stack chain={chain} output={out} />
              <Base output={out} alone={!several} />
            </div>
          )
        )
      })}
      <div className="stack-keys">
        {free && (
          <button type="button" className={`new-stack${carriesChain ? ' waiting' : ''}${aimed ? ' aimed' : ''}`} data-new-stack={free} onClick={() => addStack(free)}>
            + {free}
          </button>
        )}
        {several && (
          <button type="button" className="show-key" aria-pressed={program.shown === 'all'} onClick={() => show('all')}>
            {program.shown === 'all' ? 'Showing all' : 'Show all'}
          </button>
        )}
      </div>
    </section>
  )
}

export function Stack({ chain, output, still = false }: { chain: Chain; output: OutputId; still?: boolean }) {
  const aimed = useStore((s) => s.drag?.target?.kind === 'source' && s.drag.target.chain === chain.id)
  return (
    <div className="stack" data-stack={still ? undefined : chain.id}>
      <BlockView block={chain.source} chain={chain} index={0} output={output} still={still} swapped={aimed && !still} />
      {chain.transforms.map((block, i) => (
        <BlockView key={block.id} block={block} chain={chain} index={i + 1} output={output} still={still} />
      ))}
    </div>
  )
}

function Base({ output, alone }: { output: OutputId; alone: boolean }) {
  const shown = useStore((s) => s.program.shown)
  const hovered = useStore((s) => s.hovered === output)
  const mixable = useStore(({ program: { outputs } }) => output !== 'o0' && outputs.o0 !== undefined && !uses(outputs.o0, output))
  return (
    <div className={`block base${hovered ? ' hovered' : ''}`} onPointerEnter={() => setState({ hovered: output })} onPointerLeave={() => setState({ hovered: null })}>
      <Outline form="base" />
      <span className="block-name">{output}</span>
      {!alone && <PadTag show={output} />}
      {(!alone || shown !== output) && (
        <button type="button" className="show-key" aria-pressed={shown === output} onClick={() => show(output)}>
          {shown === output ? 'Showing' : `Show ${output}`}
        </button>
      )}
      {mixable && (
        <button type="button" className="show-key" onClick={() => mixInto('o0', output)}>
          Mix into o0
        </button>
      )}
    </div>
  )
}

interface BlockProps {
  block: Block
  chain: Chain
  index: number
  output: OutputId
  /** A copy that is only looked at, such as the one under the pointer during a drag. */
  still?: boolean
  swapped?: boolean
}

export function BlockView({ block, chain, index, output, still = false, swapped = false }: BlockProps) {
  const def = defOf(block.fn)
  const mouth = useRef<HTMLDivElement>(null)
  const selected = useStore((s) => s.selected === block.id)
  const hovered = useStore((s) => s.hovered === block.id)
  const leaving = useStore((s) => {
    const { drag } = s
    if (!drag?.from) return false
    return drag.from === block.id || (drag.payload.kind === 'transforms' && drag.payload.blocks.some((b) => b.id === block.id))
  })
  const landing = useStore((s) => s.drag?.target?.kind === 'gap' && s.drag.target.chain === chain.id && s.drag.target.after === block.id)
  // The picture as it is after this block, which is what its thumb shows.
  const upToHere = useMemo<Chain>(() => ({ id: chain.id, source: chain.source, transforms: chain.transforms.slice(0, index) }), [chain, index])

  const pick = (event: PointerEvent<HTMLDivElement>) => {
    if (still) return
    event.stopPropagation()
    setState({ selected: block.id })
    const box = event.currentTarget.getBoundingClientRect()
    const offset = { x: event.clientX - box.left, y: event.clientY - box.top }
    const { altKey, shiftKey } = event
    press(event, () => {
      if (index === 0) return { payload: { kind: 'chain', chain: altKey ? copyChain(chain) : chain }, from: altKey ? null : block.id, offset }
      const run = shiftKey ? chain.transforms.slice(index - 1) : [block]
      return { payload: { kind: 'transforms', blocks: altKey ? run.map(copyBlock) : run }, from: altKey ? null : block.id, offset }
    })
  }

  const form = def.kind === 'source' ? 'source' : def.takesChain ? 'holder' : 'transform'
  const className = ['block', form, isLive(block) ? '' : 'off', still ? '' : selected ? 'selected' : '', hovered ? 'hovered' : '', leaving && !still ? 'leaving' : '', swapped ? 'swapped' : ''].filter(Boolean).join(' ')
  return (
    <div
      className={className}
      data-kind={def.kind}
      data-block={still ? undefined : block.id}
      data-chain={still ? undefined : chain.id}
      role="group"
      aria-label={block.fn}
      tabIndex={still ? -1 : 0}
      onPointerDown={pick}
      onPointerOver={(event) => {
        event.stopPropagation()
        if (!still && getState().hovered !== block.id) setState({ hovered: block.id })
      }}
      onPointerLeave={() => !still && setState({ hovered: null })}
      onFocus={(event) => {
        event.stopPropagation()
        if (!still && getState().selected !== block.id) setState({ selected: block.id })
      }}
    >
      <Outline form={form} {...(def.takesChain ? { mouth } : {})} />
      <div className="block-body">
        <div className="block-head">
          {index > 0 && (
            <button type="button" className="light" aria-label={`${block.fn} on`} aria-pressed={block.on} onPointerDown={(e) => e.stopPropagation()} onClick={() => toggleBlock(block.id)} />
          )}
          <span className="block-name">{block.fn}</span>
          {def.takesTexture && <TexturePick block={block} />}
          {index > 0 && !still && <PadTag block={block.id} />}
        </div>
        <div className={`slots${block.args.length === 1 && block.args[0]?.kind === 'number' ? ' single' : ''}`}>
          {block.args.map((_, i) => (
            <Slot key={i} block={block} index={i} still={still} />
          ))}
        </div>
        {block.texture && isSource(block.texture) && <SourceSetup id={block.texture} />}
      </div>
      <Thumb chain={upToHere} output={output} />
      <button type="button" className="remove" aria-label={`Remove ${block.fn}`} onPointerDown={(e) => e.stopPropagation()} onClick={() => removeBlock(block.id)}>
        ×
      </button>
      {def.takesChain && (
        <div className="mouth" ref={mouth}>
          {block.input ? <Stack chain={block.input} output={output} still={still} /> : <EmptyMouth block={block} />}
        </div>
      )}
      {landing && !still && <span className="landing" />}
    </div>
  )
}

function EmptyMouth({ block }: { block: Block }) {
  const aimed = useStore((s) => s.drag?.target?.kind === 'mouth' && s.drag.target.block === block.id)
  return (
    <div className={`empty-mouth${aimed ? ' aimed' : ''}`} data-mouth={block.id}>
      Needs a source
    </div>
  )
}

const KIND_NAMES: Record<SourceInit['kind'], string> = { camera: 'camera', screen: 'screen', image: 'image', video: 'video' }

function TexturePick({ block }: { block: Block }) {
  const sources = useStore((s) => s.program.sources)
  const outputs = useStore((s) => s.program.outputs)
  const choices: TextureId[] = [...OUTPUTS.filter((out) => outputs[out] || out === block.texture), ...SOURCES.filter((id) => sources[id] || id === block.texture)]
  return (
    <select
      className="pick"
      aria-label="picture"
      value={block.texture}
      onPointerDown={(event) => event.stopPropagation()}
      onChange={(event) => {
        newGesture()
        change(
          updateBlock(getState().program, block.id, (b) => ({ ...b, texture: event.target.value as TextureId })),
          { patch: afterEdit() },
        )
      }}
    >
      {choices.map((id) => {
        const init = isSource(id) ? sources[id] : undefined
        return (
          <option key={id} value={id}>
            {init ? `${id} ${KIND_NAMES[init.kind]}` : id}
          </option>
        )
      })}
    </select>
  )
}

/** Pictures larger than this would make a sketch too heavy to share. */
const PICTURE_SIDE = 640

async function pictureFrom(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, PICTURE_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('this browser has no 2D canvas')
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/webp', 0.75)
}

function SourceSetup({ id }: { id: SourceId }) {
  const init = useStore((s) => s.program.sources[id])
  const state = useStore((s) => s.media[id])
  const [problem, setProblem] = useState<string | null>(null)
  if (!init) return <div className="setup problem">{id} is empty</div>
  const reason = problem ?? (state.status === 'failed' ? state.reason : null)
  return (
    <div className="setup" onPointerDown={(event) => event.stopPropagation()}>
      {init.kind === 'camera' && <NumberField label="camera" value={init.index} range={{ min: 0, max: 4, step: 1 }} onChange={(index) => setSource(id, { kind: 'camera', index: Math.max(0, Math.round(index)) })} />}
      {(init.kind === 'image' || init.kind === 'video') && (
        <input
          key={init.url}
          className="address"
          aria-label={`${init.kind} address`}
          placeholder={`${init.kind === 'image' ? 'Image' : 'Video'} address`}
          defaultValue={init.url.startsWith('data:') ? '' : init.url}
          onKeyDown={(event) => {
            event.stopPropagation()
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
          onBlur={(event) => {
            const url = event.target.value.trim()
            if (url && url !== init.url) setSource(id, { kind: init.kind, url })
          }}
        />
      )}
      {init.kind === 'image' && (
        <label className="file">
          Choose file
          <input
            type="file"
            accept="image/*"
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (!file) return
              pictureFrom(file).then(
                (url) => (setProblem(null), setSource(id, { kind: 'image', url })),
                () => setProblem('This file is not a picture'),
              )
            }}
          />
        </label>
      )}
      {asksFirst(init) && state.status !== 'on' && (
        <button type="button" className="start" disabled={state.status === 'starting'} onClick={() => void media.start(id)}>
          {state.status === 'starting' ? 'Starting' : `Start ${init.kind}`}
        </button>
      )}
      {reason && <span className="problem">{reason}</span>}
    </div>
  )
}
