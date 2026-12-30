// The block under the pointer while it is carried.
import { useEffect, useMemo, useRef } from 'react'
import { makeBlock, makeChain } from '../core/program.ts'
import { carried } from './drag.ts'
import { BlockView, Stack } from './Stack.tsx'
import { useStore } from './store.ts'

export function Ghost() {
  const payload = useStore((s) => s.drag?.payload)
  return payload ? <Carried key={payload.kind} /> : null
}

function Carried() {
  const payload = useStore((s) => s.drag?.payload)
  const shown = useStore((s) => (s.program.shown === 'all' ? 'o0' : s.program.shown))
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const place = () => {
      if (box.current) box.current.style.transform = `translate(${carried.x}px, ${carried.y}px) rotate(1.2deg)`
    }
    place()
    carried.moved = place
    return () => {
      carried.moved = null
    }
  }, [])
  // Its thumb shows it at work on the picture, as its tile did.
  const chain = useMemo(() => (payload?.kind === 'transforms' ? makeChain(makeBlock('src', { texture: shown }), payload.blocks) : null), [payload, shown])
  if (!payload) return null
  return (
    <div className="ghost" ref={box}>
      {payload.kind === 'chain' && <Stack chain={payload.chain} output={shown} still />}
      {chain?.transforms.map((block, i) => (
        <BlockView key={block.id} block={block} chain={chain} index={i + 1} output={shown} still />
      ))}
      {payload.kind === 'mover' && <div className="mover loose">{payload.mover}</div>}
    </div>
  )
}
