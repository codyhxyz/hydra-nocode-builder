// The sketch as Hydra code, on black strips over the picture the way Hydra shows it.
// Pointing at a line lights up its block. The text can be edited, and the blocks follow.
import { useMemo } from 'react'
import { MARK } from '../core/board.ts'
import { defOf, type Kind } from '../core/catalogue.ts'
import { generate, toCode, type Line } from '../core/codegen.ts'
import { codeInLink } from '../core/links.ts'
import { everyBlock } from '../core/program.ts'
import { copyCode } from './actions.ts'
import { getState, newGesture, readCode, setState, useStore } from './store.ts'

const LONG = 60
/** Pictures inside a sketch are thousands of characters of base64. The view shows where they are, not what they say. */
const shorten = (text: string): string => text.replace(/"data:[^"]*"/g, (data) => (data.length > LONG ? `${data.slice(0, 22)}…"` : data))

/** The comments that say what is on a slider or pad stand back behind the code. */
function dimMarks(text: string) {
  let at = 0
  const parts = [...text.matchAll(MARK)].flatMap((found) => {
    const before = text.slice(at, found.index)
    at = found.index + found[0].length
    return [before, <span key={at} className="mark">{found[0]}</span>]
  })
  return [...parts, text.slice(at)]
}

export function editCode(text = toCode(getState().program)): void {
  newGesture()
  setState({ codeShown: true, editing: { text, issues: [], applied: true } })
}

/** Pasted text may be a sketch, or a link that holds one. */
export function readPasted(text: string): void {
  const trimmed = text.trim()
  editCode(trimmed)
  if (/^https?:\/\/\S+$/.test(trimmed)) {
    const code = codeInLink(trimmed)
    if (code === null) return setState({ editing: { text: trimmed, applied: false, issues: [{ line: 1, message: 'This link holds no code', code: '', changesPicture: true }] } })
    return readCode(code)
  }
  readCode(trimmed)
}

export function Code() {
  const editing = useStore((s) => s.editing)
  return <section className="code" aria-label="Hydra code">{editing ? <Editor /> : <View />}</section>
}

function View() {
  const program = useStore((s) => s.preview ?? s.program)
  const hovered = useStore((s) => s.hovered)
  const selected = useStore((s) => s.selected)
  const lines = useMemo(() => generate(program), [program])
  const kinds = useMemo(() => new Map<string, Kind>([...everyBlock(program)].map((b) => [b.id, defOf(b.fn).kind])), [program])
  return (
    <>
      <div className="keys">
        <button type="button" onClick={() => editCode()}>
          Edit
        </button>
        <button type="button" onClick={() => void copyCode()}>
          Copy
        </button>
      </div>
      <pre>
        {lines.map((line, i) => (
          <CodeLine key={i} line={line} kinds={kinds} lit={hovered} selected={selected} />
        ))}
      </pre>
    </>
  )
}

function CodeLine({ line, kinds, lit, selected }: { line: Line; kinds: Map<string, Kind>; lit: string | null; selected: string | null }) {
  if (line.length === 0) return <div className="line empty">{'\n'}</div>
  return (
    <div className="line">
      {line.map((segment, i) => {
        const { block } = segment
        const className = [block && block === lit ? 'lit' : '', block && block === selected ? 'chosen' : ''].filter(Boolean).join(' ')
        return (
          <span
            key={i}
            className={className}
            data-kind={block ? (kinds.get(block) ?? 'output') : undefined}
            onPointerEnter={() => block && setState({ hovered: block })}
            onPointerLeave={() => block && setState({ hovered: null })}
            onClick={() => block && kinds.has(block) && setState({ selected: block })}
          >
            {dimMarks(shorten(segment.text))}
          </span>
        )
      })}
    </div>
  )
}

function Editor() {
  const editing = useStore((s) => s.editing)
  if (!editing) return null
  const { text, issues, applied } = editing
  const readable = !issues.some((i) => i.message === 'This is not complete code')
  return (
    <>
      <div className="keys">
        <button type="button" onClick={() => setState({ editing: null })}>
          Done
        </button>
        {!applied && readable && (
          <button type="button" className="urgent" onClick={() => readCode(text, { useAnyway: true })}>
            Use the rest
          </button>
        )}
      </div>
      <textarea
        aria-label="Hydra code"
        autoFocus
        spellCheck={false}
        value={text}
        rows={Math.min(24, Math.max(6, text.split('\n').length + 1))}
        onChange={(event) => readCode(event.target.value)}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.key === 'Escape') setState({ editing: null })
        }}
      />
      {issues.length > 0 && (
        <ul className="issues" aria-live="polite">
          {issues.map((issue, i) => (
            <li key={i} className={issue.changesPicture ? 'serious' : ''}>
              <span className="where">line {issue.line}</span> {issue.message}
              {issue.code && <code>{issue.code}</code>}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
