/**
 * CodeMirror 6 编辑器（从 Studio 的 editor.entry.js 移植，去掉全局 window.MDAEditor
 * 那一层，改成模块导出）+ mda 语法着色（从 dsh-mda-editor 的 mda-syntax.js 移植）。
 *
 * 这里打包的是**自己的一份 @codemirror/***：本编辑器只活在自己的 ItemView 里，
 * 与 Obsidian 主编辑器互不相干，因此不存在两份 state 实例互相污染的问题。
 */
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter,
  drawSelection, dropCursor, rectangularSelection, crosshairCursor,
  highlightSpecialChars, placeholder } from '@codemirror/view'
import { EditorState, Compartment, RangeSetBuilder } from '@codemirror/state'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { syntaxHighlighting, HighlightStyle, bracketMatching, indentOnInput,
  foldGutter, foldKeymap, defaultHighlightStyle } from '@codemirror/language'
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search'
import { Decoration, ViewPlugin } from '@codemirror/view'
import { tags as t } from '@lezer/highlight'

/* ---------------- mda 语法着色 ---------------- */

const LABEL = /\{#[^}\s]+\}/g
const REF = /@[A-Za-z]+:[^\s，。、；：（）()[\]{}'"*]+/g
const CITE = /\[@[A-Za-z0-9_:.-]+\]/g
const FOOTNOTE = /\^\[[^\]]*\]|\^[A-Za-z][A-Za-z0-9_-]*/g
const TOC = /\[\[toc\]\]/gi

const MDA_CLASSES = {
  label: 'mda-label',
  ref: 'mda-ref',
  cite: 'mda-cite',
  math: 'mda-math',
  footnote: 'mda-footnote',
  fence: 'mda-fence',
  frontmatter: 'mda-frontmatter'
}

function classify(text) {
  const trimmed = text.trim()
  if (trimmed === '+++') return 'frontmatter-delimiter'
  if (/^:::/.test(trimmed)) return 'fence'
  if (/^(```|~~~)/.test(trimmed)) return 'code-fence'
  return 'text'
}

function mathRangesOf(text) {
  const ranges = []
  let index = 0
  while (index < text.length) {
    if (text[index] !== '$') { index += 1; continue }
    if (text[index + 1] === '$') {
      const end = text.indexOf('$$', index + 2)
      if (end !== -1) { ranges.push([index, end + 2]); index = end + 2; continue }
    }
    const end = text.indexOf('$', index + 1)
    if (end === -1) break
    ranges.push([index, end + 1])
    index = end + 1
  }
  return ranges
}

export function scanRanges(doc) {
  const out = []
  const push = (from, to, kind) => { if (to > from) out.push({ from, to, kind }) }
  let inFrontMatter = false
  let inCode = false
  let inBlockMath = false

  for (let lineNumber = 1; lineNumber <= doc.lines; lineNumber += 1) {
    const line = doc.line(lineNumber)
    const text = line.text
    const kind = classify(text)

    if (kind === 'code-fence') { inCode = !inCode; push(line.from, line.to, 'fence'); continue }
    if (kind === 'frontmatter-delimiter') { inFrontMatter = !inFrontMatter; push(line.from, line.to, 'frontmatter'); continue }
    if (inCode) continue
    if (inFrontMatter) { if (text.trim() !== '') push(line.from, line.to, 'frontmatter'); continue }
    if (kind === 'fence') { push(line.from, line.to, 'fence'); continue }
    if (text.trim() === '') continue

    if (/^\s*\$\$\s*$/.test(text)) {
      push(line.from, line.to, 'math')
      inBlockMath = !inBlockMath
      continue
    }
    if (inBlockMath) continue
    if (/^\s*\$\$[\s\S]*\$\$\s*(\{#[^}]*\})?\s*$/.test(text)) { push(line.from, line.to, 'math'); continue }

    const mathRanges = mathRangesOf(text)
    for (const [from, to] of mathRanges) push(line.from + from, line.from + to, 'math')
    const inMath = (offset) => mathRanges.some(([from, to]) => offset >= from && offset < to)

    const scan = (regex, decorationKind) => {
      regex.lastIndex = 0
      let match
      while ((match = regex.exec(text)) !== null) {
        if (inMath(match.index)) continue
        push(line.from + match.index, line.from + match.index + match[0].length, decorationKind)
      }
    }
    scan(LABEL, 'label')
    scan(REF, 'ref')
    scan(CITE, 'cite')
    scan(FOOTNOTE, 'footnote')
    scan(TOC, 'fence')
  }

  out.sort((a, b) => (a.from - b.from) || (a.to - b.to))
  const clean = []
  let lastEnd = -1
  for (const range of out) {
    if (range.from < lastEnd) continue
    clean.push(range)
    lastEnd = range.to
  }
  return clean
}

const decorations = Object.fromEntries(
  Object.entries(MDA_CLASSES).map(([kind, className]) => [kind, Decoration.mark({ class: className })])
)

const mdaSyntaxPlugin = ViewPlugin.fromClass(
  class {
    constructor(view) { this.decorations = this.build(view) }
    build(view) {
      const builder = new RangeSetBuilder()
      for (const range of scanRanges(view.state.doc)) builder.add(range.from, range.to, decorations[range.kind])
      return builder.finish()
    }
    update(update) {
      if (update.docChanged) this.decorations = this.build(update.view)
    }
  },
  { decorations: (instance) => instance.decorations }
)

/* ---------------- 主题 ---------------- */

const mdaHighlight = HighlightStyle.define([
  { tag: t.heading, color: 'var(--text-accent)', fontWeight: '700' },
  { tag: t.heading1, fontSize: '1.25em' },
  { tag: t.heading2, fontSize: '1.12em' },
  { tag: t.strong, fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: t.link, color: 'var(--text-accent)' },
  { tag: t.url, color: 'var(--text-accent)', textDecoration: 'underline' },
  { tag: t.monospace, color: 'var(--text-warning)' },
  { tag: t.quote, color: 'var(--text-muted)', fontStyle: 'italic' },
  { tag: t.processingInstruction, color: 'var(--text-faint)' },
  { tag: t.meta, color: 'var(--text-muted)' },
  { tag: t.comment, color: 'var(--text-faint)', fontStyle: 'italic' },
  { tag: t.keyword, color: 'var(--text-accent)' },
  { tag: t.string, color: 'var(--text-success)' },
  { tag: t.number, color: 'var(--text-warning)' }
])

const baseTheme = EditorView.theme({
  '&': { height: '100%', fontSize: '14px', backgroundColor: 'var(--background-primary)', color: 'var(--text-normal)' },
  '.cm-scroller': {
    fontFamily: 'var(--font-monospace, "JetBrains Mono", Consolas, monospace)',
    lineHeight: '1.75'
  },
  '.cm-content': { padding: '16px 8px 40vh 8px', caretColor: 'var(--text-normal)' },
  '.cm-gutters': { border: 'none', backgroundColor: 'var(--background-primary)', color: 'var(--text-faint)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent' },
  '&.cm-focused': { outline: 'none' },
  '.cm-activeLine': { backgroundColor: 'var(--background-primary-alt)' },
  '.cm-line': { padding: '0 6px' },
  '.cm-selectionBackground, ::selection': { backgroundColor: 'var(--text-selection) !important' },
  '.cm-cursor': { borderLeftColor: 'var(--text-normal)' },
  '.cm-foldPlaceholder': {
    backgroundColor: 'var(--background-modifier-hover)',
    border: '1px solid var(--background-modifier-border)',
    color: 'var(--text-muted)'
  },
  '.cm-panels': { backgroundColor: 'var(--background-secondary)', color: 'var(--text-normal)' },
  '.cm-searchMatch': { backgroundColor: 'var(--text-highlight-bg)' }
})

/**
 * 创建一个 mda 编辑器。
 * @param {HTMLElement} parent
 * @param {{doc?: string, onChange?: (v: string) => void, onCursor?: (line: number, col: number) => void, placeholder?: string, readOnly?: boolean, extraExtensions?: any[]}} opts
 */
export function createEditor(parent, opts = {}) {
  const onChange = opts.onChange || (() => {})
  const onCursor = opts.onCursor || (() => {})
  const themeCompartment = new Compartment()
  const extra = opts.extraExtensions || []

  function reportCursor(state) {
    const head = state.selection.main.head
    const line = state.doc.lineAt(head)
    onCursor(line.number, head - line.from + 1)
  }

  const state = EditorState.create({
    doc: opts.doc || '',
    extensions: [
      lineNumbers(),
      foldGutter(),
      highlightActiveLineGutter(),
      highlightSpecialChars(),
      history(),
      drawSelection(),
      dropCursor(),
      indentOnInput(),
      bracketMatching(),
      rectangularSelection(),
      crosshairCursor(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      EditorView.lineWrapping,
      EditorState.allowMultipleSelections.of(true),
      EditorState.readOnly.of(!!opts.readOnly),
      EditorView.contentAttributes.of({ spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off' }),
      markdown({ base: markdownLanguage, addKeymap: true }),
      syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
      syntaxHighlighting(mdaHighlight),
      mdaSyntaxPlugin,
      themeCompartment.of(baseTheme),
      keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, ...foldKeymap, indentWithTab]),
      ...extra,
      placeholder(opts.placeholder || '开始写作…'),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) onChange(u.state.doc.toString())
        if (u.selectionSet || u.docChanged) reportCursor(u.state)
      })
    ]
  })

  const view = new EditorView({ state, parent })
  reportCursor(state)

  return {
    view,
    getValue: () => view.state.doc.toString(),
    setValue(text) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } })
    },
    focus: () => view.focus(),
    getLineCount: () => view.state.doc.lines,
    scrollToLineQuiet(line) {
      const l = view.state.doc.line(Math.max(1, Math.min(line, view.state.doc.lines)))
      view.dispatch({ effects: EditorView.scrollIntoView(l.from, { y: 'start', yMargin: 0 }) })
    },
    scrollToLine(line) {
      const l = view.state.doc.line(Math.max(1, Math.min(line, view.state.doc.lines)))
      view.dispatch({ selection: { anchor: l.from }, effects: EditorView.scrollIntoView(l.from, { y: 'start', yMargin: 40 }) })
      view.focus()
    },
    insertAtCursor(text) {
      const sel = view.state.selection.main
      view.dispatch({ changes: { from: sel.from, to: sel.to, insert: text }, selection: { anchor: sel.from + text.length } })
      view.focus()
    },
    destroy: () => view.destroy()
  }
}
