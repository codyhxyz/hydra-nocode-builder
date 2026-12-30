import { useEffect } from 'react'
import { Bar } from './Bar.tsx'
import { Code } from './Code.tsx'
import { Dialogs } from './Dialogs.tsx'
import { Ghost } from './Ghost.tsx'
import { Palette } from './Palette.tsx'
import { Perform } from './Perform.tsx'
import { Stacks } from './Stack.tsx'
import { setState, useStore } from './store.ts'

export function App() {
  const hidden = useStore((s) => s.uiHidden)
  const performing = useStore((s) => s.performing)
  const codeShown = useStore((s) => s.codeShown)
  const problem = useStore((s) => s.problem)
  const notice = useStore((s) => s.notice)
  const selected = useStore((s) => s.selected)
  useEffect(() => {
    if (selected) document.querySelector(`[data-stacks] [data-block="${selected}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const messages = (
    <div className={`messages${performing ? ' above' : ''}`} role="status">
      {problem && <p className="message problem">{problem}</p>}
      {notice && <p className="message">{notice}</p>}
    </div>
  )
  if (hidden)
    return (
      <>
        <button type="button" className="unhide" onClick={() => setState({ uiHidden: false })}>
          {performing ? 'Show controls' : 'Show blocks'}
        </button>
        {messages}
      </>
    )
  if (performing)
    return (
      <>
        <Perform />
        {messages}
      </>
    )
  return (
    <>
      <Bar />
      <Stacks />
      {codeShown && <Code />}
      <Palette />
      <Ghost />
      <Dialogs />
      {messages}
    </>
  )
}
