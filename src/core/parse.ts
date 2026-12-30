// Hydra code to a program. Covers the chained-call form that sketches are written in. Whatever has
// no block is reported with its line, never dropped without a word.
import { parse as acornParse, type Comment, type Expression, type Node, type Program as Script, type SpreadElement, type Statement } from 'acorn'
import { CONTROLS, putOnPad, putOnSlider, nameControl, readMark, type Mark } from './board.ts'
import { CATALOGUE, UNUSABLE, type BlockDef } from './catalogue.ts'
import { constantOf, FormulaError } from './formula.ts'
import { emptyProgram, isOutput, isSource, makeBlock, makeChain, num, OUTPUTS, tidy, type Block, type Chain, type Flip, type OutputId, type Program, type SourceId, type TextureId, type Value } from './program.ts'
import { EASINGS, moverFrom } from './values.ts'

export interface Issue {
  /** 1-based line in the text that was read. */
  line: number
  message: string
  /** The piece of code the message is about. */
  code: string
  /** False for things Hydra ignores too, such as comments and surplus arguments. */
  changesPicture: boolean
}

export interface ParseResult {
  /** Null when the text is not readable as code at all. */
  program: Program | null
  issues: Issue[]
}

type Arg = Expression | SpreadElement
interface Link {
  name: string
  args: Arg[]
  /** Where the link's name starts, and where its call ends. */
  start: number
  end: number
  /** Where the comments that belong in front of this link begin. */
  after: number
}

export function parseCode(source: string): ParseResult {
  const comments: Comment[] = []
  let script: Script
  try {
    script = acornParse(source, { ecmaVersion: 'latest', allowAwaitOutsideFunction: true, onComment: comments })
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    const at = (error as SyntaxError & { pos: number }).pos
    return { program: null, issues: [{ line: lineAt(source, at), message: 'This is not complete code', code: lineOf(source, at), changesPicture: true }] }
  }
  const reader = new Reader(source, groupComments(comments, source))
  const program = reader.read(script.body)
  return { program, issues: reader.issues.sort((a, b) => a.line - b.line) }
}

const lineAt = (source: string, at: number): number => source.slice(0, at).split('\n').length
const lineOf = (source: string, at: number): string => source.split('\n')[lineAt(source, at) - 1]?.trim() ?? ''

/** Neighbouring `//` lines count as one comment, since a switched-off block can span several. */
function groupComments(comments: Comment[], source: string): Comment[] {
  const grouped: Comment[] = []
  for (const comment of comments) {
    const previous = grouped.at(-1)
    if (previous?.type === 'Line' && comment.type === 'Line' && source.slice(previous.end, comment.start).trim() === '') {
      previous.value += `\n${comment.value}`
      previous.end = comment.end
    } else grouped.push({ ...comment })
  }
  return grouped
}

class Reader {
  issues: Issue[] = []
  /** Sliders and pads, as found behind numbers, blocks and outputs. */
  private readonly chosen: ({ mark: Extract<Mark, { kind: 'slider' }>; block: string; index: number } | { mark: Extract<Mark, { kind: 'pad' }>; flip: Flip })[] = []
  private readonly used = new Set<Comment>()
  private readonly source: string
  private readonly comments: Comment[]

  constructor(source: string, comments: Comment[]) {
    this.source = source
    this.comments = comments
  }

  private report(node: { start: number; end: number }, message: string, changesPicture = true): void {
    const text = this.source.slice(node.start, node.end).replace(/\s+/g, ' ').trim()
    this.issues.push({ line: lineAt(this.source, node.start), message, code: text.length > 80 ? `${text.slice(0, 79)}…` : text, changesPicture })
  }

  read(statements: Script['body']): Program {
    let program = emptyProgram()
    const first = statements[0]?.start ?? this.source.length
    for (const comment of this.comments) {
      if (comment.start >= first) break
      // A block comment is kept as lines, because every note is written back with `//`.
      program.notes.push(...comment.value.split('\n').map((line) => line.trimEnd()))
      this.used.add(comment)
    }
    for (const statement of statements) this.statement(program, statement as Statement)
    for (const comment of this.comments) if (!this.used.has(comment)) this.report(comment, 'Comment left out', false)
    program = this.withBoard(program)
    if (program.shown !== 'all' && !program.outputs[program.shown]) {
      const used = OUTPUTS.find((out) => program.outputs[out])
      if (used && program.shown !== 'o0') this.report({ start: 0, end: 0 }, `render(${program.shown}) shows an output nothing is sent to`)
      if (used) program.shown = used
    }
    return program
  }

  /** The slider or pad comment directly behind `at`, if there is one. */
  private mark<K extends Mark['kind']>(at: number, kind: K): Extract<Mark, { kind: K }> | null {
    const comment = this.comments.find((c) => c.type === 'Block' && c.start >= at)
    if (!comment || this.source.slice(at, comment.start).trim() !== '') return null
    const mark = readMark(comment.value)
    if (mark?.kind !== kind) return null
    this.used.add(comment)
    if (mark.slot >= 1 && mark.slot <= CONTROLS) return mark as Extract<Mark, { kind: K }>
    this.report(comment, `There are ${CONTROLS} ${kind}s`, false)
    return null
  }

  private sliderAt(at: number, block: string, index: number): void {
    const mark = this.mark(at, 'slider')
    if (mark) this.chosen.push({ mark, block, index })
  }

  private padAt(at: number, flip: Flip): void {
    const mark = this.mark(at, 'pad')
    if (mark) this.chosen.push({ mark, flip })
  }

  private withBoard(program: Program): Program {
    for (const choice of this.chosen) {
      const { mark } = choice
      const [kind, controls] = 'flip' in choice ? (['pads', program.board.pads] as const) : (['sliders', program.board.sliders] as const)
      const named = controls.some((c) => c.slot === mark.slot && c.name !== '')
      program = 'flip' in choice ? putOnPad(program, choice.flip, mark.slot) : putOnSlider(program, { block: choice.block, index: choice.index, low: choice.mark.low, high: choice.mark.high }, mark.slot)
      if (!named) program = nameControl(program, kind, mark.slot, mark.name)
    }
    return program
  }

  private statement(program: Program, statement: Statement): void {
    if (statement.type === 'EmptyStatement') return
    if (statement.type !== 'ExpressionStatement') return this.report(statement, STATEMENTS[statement.type] ?? 'No block for this')
    const expression = statement.expression.type === 'AwaitExpression' ? statement.expression.argument : statement.expression
    if (expression.type === 'AssignmentExpression') return this.assignment(program, expression)
    if (expression.type !== 'CallExpression') return this.report(statement, 'No block for this')

    const { callee } = expression
    if (callee.type === 'Identifier' && callee.name === 'render') return this.render(program, expression, expression.arguments)
    if (callee.type === 'MemberExpression' && callee.object.type === 'Identifier' && isSource(callee.object.name))
      return this.external(program, callee.object.name, expression)

    const links = this.links(expression)
    if (!links) return this.report(statement, 'No block for this')
    const out = links.findIndex((link) => link.name === 'out')
    if (out === -1) return this.report(statement, 'Not sent to an output with .out()', false)
    if (out < links.length - 1) return this.report(statement, 'Nothing can follow .out()')
    const outLink = links[out] as Link
    const target = outLink.args[0]
    let output: OutputId = 'o0'
    if (target) {
      if (target.type !== 'Identifier' || !isOutput(target.name)) return this.report(statement, 'Unknown output')
      output = target.name
    }
    const chain = this.chain(links.slice(0, out), outLink.start, statement)
    if (!chain) return
    if (program.outputs[output]) this.issues.push({ line: lineAt(this.source, statement.start), message: `${output} is set twice, the last one counts`, code: `.out(${output})`, changesPicture: false })
    program.outputs[output] = chain
    this.padAt(outLink.end, { show: output })
  }

  private assignment(program: Program, node: Extract<Expression, { type: 'AssignmentExpression' }>): void {
    const name = node.left.type === 'Identifier' ? node.left.name : ''
    if (node.operator !== '=' || (name !== 'speed' && name !== 'bpm')) return this.report(node, name === 'update' ? 'No block for update functions' : 'No block for this setting')
    const value = this.constant(node.right)
    if (value === null) return this.report(node, `${name} has to be a plain number here`)
    program[name] = tidy(value)
    this.sliderAt(node.right.end, name, 0)
  }

  private render(program: Program, node: Node, args: Arg[]): void {
    const [target] = args
    if (!target) program.shown = 'all'
    else if (target.type === 'Identifier' && isOutput(target.name)) program.shown = target.name
    else this.report(node, 'Unknown output')
  }

  private external(program: Program, id: SourceId, call: Extract<Expression, { type: 'CallExpression' }>): void {
    const method = call.callee.type === 'MemberExpression' && call.callee.property.type === 'Identifier' ? call.callee.property.name : ''
    const [first, ...others] = call.arguments
    if (others.length) this.report(others[0] as Node, 'Extra texture settings left out')
    if (method === 'initScreen') program.sources[id] = { kind: 'screen' }
    else if (method === 'initCam') {
      const index = first ? this.constant(first) : 0
      if (index === null) return this.report(call, 'The camera number has to be a plain number here')
      program.sources[id] = { kind: 'camera', index }
    } else if (method === 'initImage' || method === 'initVideo') {
      const url = first?.type === 'Literal' ? first.value : null
      if (typeof url !== 'string') return this.report(call, 'The address has to be plain text here')
      program.sources[id] = { kind: method === 'initImage' ? 'image' : 'video', url }
    } else this.report(call, 'No block for this kind of source')
  }

  /** Takes `a().b().c()` apart, or returns null when the expression is not of that form. */
  private links(expression: Expression): Link[] | null {
    const links: Link[] = []
    let node = expression
    for (;;) {
      if (node.type !== 'CallExpression') return null
      const { callee } = node
      if (callee.type === 'Identifier') {
        links.unshift({ name: callee.name, args: node.arguments, start: callee.start, end: node.end, after: callee.start })
        break
      }
      if (callee.type !== 'MemberExpression' || callee.computed || callee.property.type !== 'Identifier' || callee.object.type === 'Super') return null
      links.unshift({ name: callee.property.name, args: node.arguments, start: callee.property.start, end: node.end, after: callee.object.end })
      node = callee.object
    }
    return links
  }

  /** `until` is where code that is not part of this chain begins again. */
  private chain(links: Link[], until: number, whole: Node): Chain | null {
    const [head, ...rest] = links
    if (!head) throw new Error('a chain has at least one call')
    const def = CATALOGUE.get(head.name)
    if (!def || def.kind !== 'source') {
      this.report(whole, UNUSABLE.get(head.name) ?? (def ? `${head.name} cannot start a chain` : `Hydra has no function ${head.name}`))
      return null
    }
    const chain = makeChain(this.block(def, head, true))
    for (const link of rest) {
      chain.transforms.push(...this.switchedOff(link.after, link.start))
      const block = this.transform(link)
      if (!block) continue
      chain.transforms.push(block)
      this.padAt(link.end, { block: block.id })
    }
    chain.transforms.push(...this.switchedOff(links.at(-1)?.end ?? until, until))
    return chain
  }

  private transform(link: Link): Block | null {
    const def = CATALOGUE.get(link.name)
    if (def && def.kind !== 'source') return this.block(def, link, true)
    const message = UNUSABLE.get(link.name) ?? (def ? `${link.name} can only start a chain` : `Hydra has no function ${link.name}`)
    this.report({ start: link.start - 1, end: link.end }, message)
    return null
  }

  /** Reads comments of the form `// .rotate(0.5)` between two links as switched-off blocks. */
  private switchedOff(from: number, to: number): Block[] {
    const blocks: Block[] = []
    for (const comment of this.comments) {
      if (comment.start < from || comment.end > to || !comment.value.trimStart().startsWith('.')) continue
      const text = `solid()${comment.value}`
      const { program, issues } = parseCode(`${text}\n.out()`)
      const chain = program?.outputs.o0
      if (!chain || issues.length) continue
      for (const block of chain.transforms) blocks.push({ ...block, on: false })
      for (const { slot, name, moves } of program.board.sliders) for (const { block, index, low, high } of moves) this.chosen.push({ mark: { kind: 'slider', slot, name, low, high }, block, index })
      for (const { slot, name, flips } of program.board.pads) for (const flip of flips) this.chosen.push({ mark: { kind: 'pad', slot, name }, flip })
      this.used.add(comment)
    }
    return blocks
  }

  private block(def: BlockDef, link: Link, on: boolean): Block {
    const args = [...link.args]
    let texture: TextureId | undefined
    let input: Chain | null = null
    if (def.takesTexture) {
      const first = args.shift()
      if (first?.type === 'Identifier' && (isOutput(first.name) || isSource(first.name))) texture = first.name
      else this.report(first ?? link, `${def.name} needs an output or source such as o0, o0 was used`)
    }
    if (def.takesChain) {
      const first = args.shift()
      input = first ? this.nested(first, args[0]?.start ?? link.end) : null
    }
    if (args.length > def.params.length) {
      const extra = args[def.params.length] as Arg
      this.report({ start: extra.start, end: (args.at(-1) as Arg).end }, `${def.name} has no more settings`, false)
    }
    const values = def.params.map((param, i) => {
      const arg = args[i]
      return arg ? this.value(arg, `${def.name} ${param.name}`, param.default) : num(param.default)
    })
    const block = makeBlock(def.name, { args: values, on, input, ...(texture ? { texture } : {}) })
    args.slice(0, def.params.length).forEach((arg, i) => this.sliderAt(arg.end, block.id, i))
    return block
  }

  private nested(node: Arg, until: number): Chain | null {
    if (node.type === 'Identifier') {
      if (node.name === 'undefined') return null
      // `.add(o0)` is Hydra's shorthand for `.add(src(o0))`.
      if (isOutput(node.name) || isSource(node.name)) return makeChain(makeBlock('src', { texture: node.name }))
    }
    if (node.type !== 'SpreadElement') {
      const links = this.links(node)
      if (links) return this.chain(links, until, node)
    }
    this.report(node, 'Only a chain fits here, the block is empty')
    return null
  }

  private constant(node: Arg): number | null {
    try {
      return constantOf(node)
    } catch (error) {
      if (error instanceof FormulaError) return null
      throw error
    }
  }

  private value(node: Arg, where: string, standard: number): Value {
    const leftOut = (message: string): Value => {
      this.report(node, `${where}: ${message}, ${standard} was used`)
      return num(standard)
    }
    const constant = this.constant(node)
    if (constant !== null) return num(constant)
    if (node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression') {
      const body = returned(node)
      if (!body) return leftOut('no block for this function')
      try {
        return moverFrom(body, this.source)
      } catch (error) {
        if (error instanceof FormulaError) return leftOut(error.message)
        throw error
      }
    }
    if (node.type === 'ArrayExpression' || node.type === 'CallExpression') {
      const steps = this.steps(node)
      if (steps) return steps
    }
    return leftOut('no block for this value')
  }

  /** Reads `[1, 2, 3].fast(2).smooth()`. */
  private steps(node: Expression): Value | null {
    if (node.type === 'ArrayExpression') {
      const values = node.elements.map((element) => (element ? this.constant(element) : null))
      if (values.length === 0 || values.some((v) => v === null)) return null
      return { kind: 'steps', values: values.map((v) => tidy(v as number)), fast: 1, smooth: 0, ease: null, offset: 0 }
    }
    if (node.type !== 'CallExpression' || node.callee.type !== 'MemberExpression' || node.callee.computed) return null
    if (node.callee.property.type !== 'Identifier' || node.callee.object.type === 'Super') return null
    const steps = this.steps(node.callee.object)
    if (steps?.kind !== 'steps') return null
    const method = node.callee.property.name
    const [first, second] = node.arguments
    if (method === 'ease') {
      const name = first ? (first.type === 'Literal' ? first.value : null) : 'linear'
      return typeof name === 'string' && EASINGS.includes(name) ? { ...steps, ease: name, smooth: 1 } : null
    }
    const a = first ? this.constant(first) : undefined
    const b = second ? this.constant(second) : undefined
    if (a === null || b === null) return null
    switch (method) {
      // Hydra reads a stored 0 as "not set".
      case 'fast':
        return { ...steps, fast: tidy(a ?? 1) || 1 }
      case 'smooth':
        return { ...steps, smooth: tidy(a ?? 1) }
      case 'offset':
        return { ...steps, offset: tidy((a ?? 0.5) % 1) }
      case 'fit': {
        const [low, high] = [a ?? 0, b ?? 1]
        const [least, most] = [Math.min(...steps.values), Math.max(...steps.values)]
        if (least === most) return null
        // Hydra's fit builds a new array and does not carry the offset over.
        return { ...steps, offset: 0, values: steps.values.map((v) => tidy(((v - least) * (high - low)) / (most - least) + low)) }
      }
      default:
        return null
    }
  }
}

const STATEMENTS: Partial<Record<Statement['type'], string>> = {
  VariableDeclaration: 'No block for named values',
  FunctionDeclaration: 'No block for functions',
  ForStatement: 'No block for loops',
  ForOfStatement: 'No block for loops',
  WhileStatement: 'No block for loops',
  IfStatement: 'No block for conditions',
}

/** The expression a small function returns, or null when it does more than that. */
function returned(fn: Extract<Expression, { type: 'ArrowFunctionExpression' | 'FunctionExpression' }>): Expression | null {
  if (fn.async || fn.generator) return null
  const [param] = fn.params
  // Hydra passes one object, and `({ time }) => …` picks from it. The names mean the same as the globals.
  if (fn.params.length > 1) return null
  if (param) {
    if (param.type !== 'ObjectPattern') return null
    for (const property of param.properties) {
      if (property.type !== 'Property' || property.key.type !== 'Identifier' || property.value.type !== 'Identifier' || property.key.name !== property.value.name) return null
    }
  }
  if (fn.body.type !== 'BlockStatement') return fn.body
  const [only, ...others] = fn.body.body
  return only?.type === 'ReturnStatement' && others.length === 0 ? (only.argument ?? null) : null
}

