/**
 * mda → LaTeX（单篇 / 成书），以及 xelatex 编译。
 *
 * 转换逻辑从 tools/mda2tex.mjs 与 tools/mdabook.mjs 原样搬过来（那是这套笔记
 * 实际在用的语法子集，改动会让已有的书排版变样）；差别只有两处：
 *
 *  1. 不再把 .tex / .aux / .log / .toc 落在笔记目录。编译在系统临时目录里做，
 *     结束后只把 PDF 拷回 vault —— 文件树里永久只多一个 PDF。
 *     编译失败时临时目录保留，便于看 .log。
 *  2. 图片按 basename 扁平复制到编译目录，\graphicspath 指向编译目录本身，
 *     因此不受中文路径影响。
 */

import { resolveLocalImage } from './local-assets.js'
import { formatBibEntry } from './bib.js'

export class LatexError extends Error {
  constructor(message, detail, tmpDir) {
    super(message)
    this.name = 'LatexError'
    this.detail = detail || ''
    this.tmpDir = tmpDir || ''
  }
}

function nodeRequire(name) {
  if (typeof require !== 'function') throw new Error('该功能仅在桌面端可用（需要 Node.js）')
  return require(name)
}

/* ---------------- 文本工具 ---------------- */

const ESC = {
  '\\': '\\textbackslash{}', '&': '\\&', '%': '\\%', '$': '\\$', '#': '\\#',
  '_': '\\_', '{': '\\{', '}': '\\}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}'
}
const escapeText = (s) => s.replace(/[\\&%$#_{}~^]/g, (c) => ESC[c])

/** TeX 命令行读不了 ~ # % & 之类的 jobname。 */
export function sanitizeJob(name) {
  const j = String(name).replace(/[^\p{L}\p{N}._-]/gu, '-').replace(/-+/g, '-').replace(/^[.-]+|[.-]+$/g, '')
  return j || 'doc'
}

const IMAGE_PATTERN = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/

function imageName(reference) {
  let decoded
  try { decoded = decodeURIComponent(reference) } catch { return null }
  const ext = /\.(png|jpg|jpeg)$/i.exec(decoded)?.[1].toLowerCase()
  if (!ext) return null
  const hash = nodeRequire('crypto').createHash('sha256').update(decoded).digest('hex').slice(0, 20)
  return 'image-' + hash + '.' + ext
}

/**
 * 生成标签 → TeX label 的映射函数。
 * 多文件成书时前缀不同，避免各章同名标签互相覆盖。
 */
export function makeLabeler(prefix = '') {
  const ids = new Map()
  const crypto = nodeRequire('crypto')
  return function labelId(ref) {
    const key = prefix + '|' + ref
    if (ids.has(key)) return ids.get(key)
    const i = ref.indexOf(':')
    const kind = i >= 0 ? ref.slice(0, i) : 'l'
    const name = i >= 0 ? ref.slice(i + 1) : ref
    const ascii = name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase()
    const h = crypto.createHash('md5').update(ref).digest('hex').slice(0, 6)
    const id = (prefix ? prefix + '-' : '') + kind + '-' + (ascii || 'x') + '-' + h
    ids.set(key, id)
    return id
  }
}

function makeCiteTracker() {
  const keys = []
  const seen = new Set()
  return {
    add(key) {
      if (!key || seen.has(key)) return
      seen.add(key)
      keys.push(key)
    },
    keys
  }
}

function buildBibliographyTex(citedKeys, bib) {
  if (!citedKeys.length || !bib || typeof bib.get !== 'function') return ''
  const listed = citedKeys.filter((k) => bib.has(k))
  if (!listed.length) return ''
  const lines = ['\\begin{thebibliography}{' + (listed.length >= 10 ? '99' : '9') + '}']
  for (const k of listed) {
    lines.push('\\bibitem{' + k + '} ' + escapeText(formatBibEntry(bib.get(k))))
  }
  lines.push('\\end{thebibliography}')
  return lines.join('\n')
}

/** 行内语句：公式、粗斜体、交叉引用、文献引用、脚注、转义。 */
function inline(s, labelId, citeTracker) {
  let out = ''
  let i = 0
  let inMath = false
  while (i < s.length) {
    const c = s[i]
    if (!inMath && c === '\\' && s[i + 1] === '(') { inMath = true; out += '\\('; i += 2; continue }
    if (inMath && c === '\\' && s[i + 1] === ')') { inMath = false; out += '\\)'; i += 2; continue }
    if (!inMath && c === '\\' && s[i + 1] === '[') { inMath = true; out += '\\['; i += 2; continue }
    if (inMath && c === '\\' && s[i + 1] === ']') { inMath = false; out += '\\]'; i += 2; continue }
    if (!inMath && c === '$' && s[i + 1] === '$') {
      const j = s.indexOf('$$', i + 2)
      if (j > 0) { out += '\\(' + s.slice(i + 2, j) + '\\)'; i = j + 2; continue }
      out += '\\$'
      i += 1
      continue
    }
    if (c === '$') {
      inMath = !inMath
      out += inMath ? '\\(' : '\\)'
      i += 1
      continue
    }
    if (!inMath) {
      const rest = s.slice(i)
      let m
      if ((m = /^\*\*([^*]+)\*\*/.exec(rest))) { out += '\\textbf{' + inline(m[1], labelId, citeTracker) + '}'; i += m[0].length; continue }
      if ((m = /^\*([^*\s][^*]*)\*/.exec(rest))) { out += '\\emph{' + inline(m[1], labelId, citeTracker) + '}'; i += m[0].length; continue }
      if ((m = /^\[@([A-Za-z0-9_:.-]+(?:\s*[;,]\s*@?[A-Za-z0-9_:.-]+)*)\]/.exec(rest))) {
        const keys = m[1].split(/\s*[;,]\s*@?/).filter(Boolean)
        keys.forEach((k) => citeTracker?.add(k))
        out += '\\cite{' + keys.join(',') + '}'
        i += m[0].length
        continue
      }
      if ((m = /^@(\w+):([^\s，。、；：）)\]"'"'']+)/.exec(rest))) {
        out += '\\cref{' + labelId(m[1] + ':' + m[2]) + '}'
        i += m[0].length
        continue
      }
      if ((m = /^\^\[([^\]]*)\]/.exec(rest))) { out += '\\footnote{' + inline(m[1], labelId, citeTracker) + '}'; i += m[0].length; continue }
      out += escapeText(c)
      i += 1
      continue
    }
    out += c
    i += 1
  }
  return out
}

const ENV_MAP = {
  thm: 'theorem', theorem: 'theorem',
  def: 'definition', definition: 'definition',
  example: 'example', ex: 'example',
  algorithm: 'algobox', algo: 'algobox',
  lem: 'lemmabox', lemma: 'lemmabox',
  cor: 'corollary', corollary: 'corollary',
  prop: 'proposition', proposition: 'proposition'
}

/**
 * 正文转换。
 */
export function convertBody(body, labelId, citeTracker) {
  const lines = body.split('\n')
  const out = []
  const envStack = []
  let para = []
  const flush = () => {
    if (!para.length) return
    out.push(inline(para.join(''), labelId, citeTracker))
    out.push('')
    para = []
  }

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx].replace(/\s+$/, '')
    if (!line.trim()) { flush(); continue }

    let m = /^:::\s*(\w+)\s*(?:\{#([^}]+)\})?\s*(.*)$/.exec(line)
    if (m) {
      flush()
      const type = m[1].toLowerCase()   // `::: Lem` 也要认
      const label = m[2] ? labelId(m[2]) : null
      if (type === 'figure' || type === 'fig') {
        const buf = []
        if (m[3] && m[3].trim()) buf.push(m[3].trim())
        idx++
        while (idx < lines.length && lines[idx].trim() !== ':::') { buf.push(lines[idx]); idx++ }
        const imgLine = buf.find((l) => /^!\[/.test(l.trim())) || ''
        const cap = buf.filter((l) => l.trim() && !/^!\[/.test(l.trim())).join(' ').trim()
        const im = IMAGE_PATTERN.exec(imgLine.trim())
        const file = im ? imageName(im[1]) : ''
        if (imgLine && !file) throw new LatexError('PDF figures only support in-vault PNG and JPEG images.')
        out.push('\\begin{figure}[htbp]')
        out.push('\\centering')
        if (file) out.push('\\includegraphics[width=0.78\\linewidth,height=0.42\\textheight,keepaspectratio]{' + file + '}')
        if (cap) out.push('\\caption{' + inline(cap, labelId, citeTracker) + '}')
        if (label) out.push('\\label{' + label + '}')
        out.push('\\end{figure}')
        out.push('')
        continue
      }
      const texEnv = ENV_MAP[type] || 'theorem'
      out.push('\\begin{' + texEnv + '}' + (label ? '\\label{' + label + '}' : ''))
      if (m[3] && m[3].trim()) { out.push(inline(m[3].trim(), labelId, citeTracker)); out.push('') }
      envStack.push(texEnv)
      continue
    }
    if (/^:::\s*$/.test(line)) {
      flush()
      const e = envStack.pop()
      if (e) { out.push('\\end{' + e + '}'); out.push('') }
      continue
    }

    m = /^(#{1,6})\s+(.*?)(?:\s*\{#([^}]+)\})?\s*$/.exec(line)
    if (m) {
      flush()
      const level = m[1].length
      const cmd = level === 1 ? 'section' : level === 2 ? 'subsection' : level === 3 ? 'subsubsection' : 'paragraph'
      out.push('\\' + cmd + '{' + inline(m[2], labelId, citeTracker) + '}' + (m[3] ? '\\label{' + labelId(m[3]) + '}' : ''))
      out.push('')
      continue
    }

    if (/^\$\$/.test(line.trim())) {
      flush()
      let inner = []
      let label = null
      const one = /^\$\$(.+?)\$\$\s*(?:\{#([^}]+)\})?\s*$/.exec(line.trim())
      if (one) {
        inner = [one[1]]
        label = one[2] || null
      } else {
        const rest = line.trim().slice(2).trim()
        if (rest) inner.push(rest)
        idx++
        while (idx < lines.length) {
          const l = lines[idx]
          const closeAlone = /^\$\$\s*(?:\{#([^}]+)\})?\s*[。，、；：.,;:]?\s*$/.exec(l.trim())
          if (closeAlone) { label = closeAlone[1] || null; break }
          const closeInline = /^(.*?)\$\$\s*(?:\{#([^}]+)\})?\s*$/.exec(l.trim())
          if (closeInline) { inner.push(closeInline[1]); label = closeInline[2] || null; break }
          if (l.trim()) inner.push(l)
          idx++
        }
      }
      out.push(label ? '\\begin{equation}\\label{' + labelId(label) + '}' : '\\[')
      out.push(inner.join('\n'))
      out.push(label ? '\\end{equation}' : '\\]')
      out.push('')
      continue
    }

    if (/^\|/.test(line.trim())) {
      flush()
      const rows = []
      while (idx < lines.length && /^\|/.test(lines[idx].trim())) { rows.push(lines[idx].trim()); idx++ }
      idx--
      let capText = ''
      let capLabel = null
      let j = idx + 1
      while (j < lines.length && !lines[j].trim()) j++
      if (j < lines.length) {
        const cm = /^Table:\s*(.+?)\s*(?:\{#([^}]+)\})?\s*$/.exec(lines[j].trim())
        if (cm) { capText = cm[1]; capLabel = cm[2] || null; idx = j }
      }
      const cells = (r) => r.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())
      const header = cells(rows[0])
      const aligns = cells(rows[1] || '').map((a) => (a.startsWith(':') && a.endsWith(':') ? 'c' : a.endsWith(':') ? 'r' : 'l'))
      const spec = aligns.length ? aligns.join('') : 'l'.repeat(header.length)
      const float = !!capText
      out.push(float ? '\\begin{table}[htbp]' : '\\begin{center}')
      out.push(float ? '\\centering\\small' : '\\small')
      out.push('\\begin{tabular}{' + spec + '}')
      out.push('\\toprule')
      out.push(header.map((c) => inline(c, labelId, citeTracker)).join(' & ') + ' \\\\')
      out.push('\\midrule')
      for (let r = 2; r < rows.length; r++) out.push(cells(rows[r]).map((c) => inline(c, labelId, citeTracker)).join(' & ') + ' \\\\')
      out.push('\\bottomrule')
      out.push('\\end{tabular}')
      if (float) {
        out.push('\\caption{' + inline(capText, labelId, citeTracker) + '}')
        if (capLabel) out.push('\\label{' + labelId(capLabel) + '}')
        out.push('\\end{table}')
      } else {
        out.push('\\end{center}')
      }
      out.push('')
      continue
    }

    const li = /^\s*([-*]|\d+\.)\s+(.*)$/.exec(line)
    if (li) {
      flush()
      const ordered = /\d/.test(li[1])
      const startNo = ordered ? parseInt(li[1], 10) : 1
      const items = []
      while (idx < lines.length) {
        const mm = /^\s*([-*]|\d+\.)\s+(.*)$/.exec(lines[idx])
        if (!mm) break
        items.push(mm[2])
        idx++
      }
      idx--
      const envName = ordered ? 'enumerate' : 'itemize'
      out.push('\\begin{' + envName + '}' + (ordered && startNo > 1 ? '\\setcounter{enumi}{' + (startNo - 1) + '}' : ''))
      for (const it of items) out.push('\\item ' + inline(it, labelId, citeTracker))
      out.push('\\end{' + envName + '}')
      out.push('')
      continue
    }

    if (/^>\s?/.test(line)) {
      flush()
      const buf = []
      while (idx < lines.length && /^>\s?/.test(lines[idx])) { buf.push(lines[idx].replace(/^>\s?/, '')); idx++ }
      idx--
      out.push('\\begin{quote}' + inline(buf.join(' '), labelId, citeTracker) + '\\end{quote}')
      out.push('')
      continue
    }

    if (/^\[\[toc\]\]$/.test(line.trim())) { flush(); out.push('\\tableofcontents'); out.push(''); continue }
    para.push(line.trim())
  }
  flush()
  return out.join('\n')
}

/* ---------------- 前置信息 ---------------- */

export function splitFrontMatter(src) {
  const raw = String(src).replace(/\r\n/g, '\n')
  const meta = { title: '', subtitle: '', authors: [], date: '', macros: [] }
  const m = /^\+\+\+\n([\s\S]*?)\n\+\+\+\n?/.exec(raw)
  if (!m) return { meta, body: raw }
  const t = m[1]
  const get = (k) => {
    const mm = new RegExp('^\\s*' + k + '\\s*=\\s*"([^"]*)"', 'm').exec(t)
    return mm ? mm[1] : ''
  }
  meta.title = get('title')
  meta.subtitle = get('subtitle')
  meta.date = get('date')
  const au = /^\s*authors\s*=\s*\[([^\]]*)\]/m.exec(t)
  if (au) meta.authors = (au[1].match(/"([^"]*)"/g) || []).map((s) => s.replace(/"/g, ''))
  const mb = /\[macros\]([\s\S]*?)(?=\n\[|$)/.exec(t)
  if (mb) {
    for (const line of mb[1].split('\n')) {
      const kv = /^\s*([A-Za-z][A-Za-z0-9]*)\s*=\s*"((?:[^"\\]|\\.)*)"/.exec(line)
      if (!kv) continue
      const val = kv[2].split('\\\\').join('\\')
      const argc = (val.match(/#\d/g) || []).length
      meta.macros.push('\\newcommand{\\' + kv[1] + '}' + (argc ? '[' + argc + ']' : '') + '{' + val + '}')
    }
  }
  return { meta, body: raw.slice(m[0].length) }
}

/* ---------------- 单篇 ---------------- */

function envLabels(isZh) {
  return isZh
    ? {
        theorem: '定理', definition: '定义', example: '例', algobox: '算法',
        lemmabox: '引理', corollary: '推论', proposition: '命题',
        equation: '式', section: '节', figure: '图'
      }
    : {
        theorem: 'Theorem', definition: 'Definition', example: 'Example', algobox: 'Algorithm',
        lemmabox: 'Lemma', corollary: 'Corollary', proposition: 'Proposition',
        equation: 'Equation', section: 'Section', figure: 'Figure'
      }
}

export function buildArticleTex(src, opts = {}) {
  const path = nodeRequire('path')
  const { meta, body } = splitFrontMatter(src)
  const isZh = typeof opts.isZh === 'boolean' ? opts.isZh : /[\u4e00-\u9fff]/.test(src)
  const names = envLabels(isZh)
  const labelId = makeLabeler('')
  const citeTracker = makeCiteTracker()
  const bodyTex = convertBody(body, labelId, citeTracker)
  const bibTex = buildBibliographyTex(citeTracker.keys, opts.bib)
  const title = meta.title || opts.fallbackTitle || 'document'
  const authors = meta.authors.length ? meta.authors.join(' \\quad ') : ''
  const hasToc = (bodyTex.match(/^\\section\{/gm) || []).length >= 2

  const preamble = [
    isZh ? '\\documentclass[11pt,a4paper,UTF8]{ctexart}' : '\\documentclass[11pt,a4paper]{article}',
    '\\usepackage{geometry}',
    '\\geometry{margin=2.3cm,top=2.4cm,bottom=2.4cm}',
    '\\usepackage{amsmath,amssymb,amsthm}',
    '\\usepackage{graphicx}',
    '\\usepackage{booktabs}',
    '\\usepackage{array}',
    '\\usepackage{float}',
    '\\usepackage{xcolor}',
    '\\usepackage[colorlinks=true,linkcolor=blue!45!black,urlcolor=blue!45!black,citecolor=blue!45!black]{hyperref}',
    '\\usepackage{cleveref}',
    '\\graphicspath{{./}{./assets/}}',
    ...meta.macros,
    '\\theoremstyle{definition}',
    '\\newtheorem{theorem}{' + names.theorem + '}',
    '\\newtheorem{definition}{' + names.definition + '}',
    '\\newtheorem{example}{' + names.example + '}',
    '\\newtheorem{algobox}{' + names.algobox + '}',
    '\\newtheorem{lemmabox}{' + names.lemmabox + '}',
    '\\newtheorem{corollary}{' + names.corollary + '}',
    '\\newtheorem{proposition}{' + names.proposition + '}',
    '\\crefname{theorem}{' + names.theorem + '}{' + names.theorem + '}',
    '\\crefname{definition}{' + names.definition + '}{' + names.definition + '}',
    '\\crefname{example}{' + names.example + '}{' + names.example + '}',
    '\\crefname{algobox}{' + names.algobox + '}{' + names.algobox + '}',
    '\\crefname{lemmabox}{' + names.lemmabox + '}{' + names.lemmabox + '}',
    '\\crefname{corollary}{' + names.corollary + '}{' + names.corollary + '}',
    '\\crefname{proposition}{' + names.proposition + '}{' + names.proposition + '}',
    '\\crefname{equation}{' + names.equation + '}{' + names.equation + '}',
    '\\crefname{section}{' + names.section + '}{' + names.section + '}',
    '\\crefname{figure}{' + names.figure + '}{' + names.figure + '}',
    '\\creflabelformat{equation}{#2(#1)#3}',
    isZh ? '\\setlength{\\parindent}{2em}' : '',
    '\\setlength{\\parskip}{0.35ex}',
    '\\renewcommand{\\arraystretch}{1.15}',
    '\\title{' + inline(title, labelId) + '}',
    '\\author{' + inline(authors, labelId) + '}',
    '\\date{' + inline(meta.date, labelId) + '}',
    '\\begin{document}',
    '\\maketitle',
    meta.subtitle ? '\\begin{center}\\large ' + inline(meta.subtitle, labelId) + '\\end{center}' : '',
    hasToc ? '\\tableofcontents\n\\newpage' : '',
    ''
  ].filter(Boolean).join('\n')

  return {
    tex: preamble + '\n' + bodyTex + (bibTex ? '\n' + bibTex : '') + '\n\\end{document}\n',
    jobname: sanitizeJob(opts.fallbackTitle ? path.basename(opts.fallbackTitle, '.mda') : 'doc'),
    meta
  }
}

/* ---------------- 成书 ---------------- */

/**
 * @param {{title: string, subtitle?: string, date?: string, isZh?: boolean, bib?: Map<string, object>, files: {name: string, src: string, bib?: Map<string, object>}[]}} opts
 */
export function buildBookTex(opts) {
  const path = nodeRequire('path')
  const isZh = typeof opts.isZh === 'boolean'
    ? opts.isZh
    : (opts.files.some((f) => /[\u4e00-\u9fff]/.test(f.src || '') || /[\u4e00-\u9fff]/.test(f.name || '')) || /[\u4e00-\u9fff]/.test(opts.title || ''))
  const names = envLabels(isZh)
  const chapters = []
  const macroSet = new Set()
  const citeTracker = makeCiteTracker()
  const mergedBib = new Map(opts.bib || [])

  opts.files.forEach((f, i) => {
    if (f.bib) {
      for (const [k, v] of f.bib.entries()) {
        if (!mergedBib.has(k)) mergedBib.set(k, v)
      }
    }
    const labelId = makeLabeler('f' + (i + 1))
    const { meta, body } = splitFrontMatter(f.src)
    ;(meta.macros || []).forEach((mm) => macroSet.add(mm))
    const fallback = path.basename(f.name, '.mda').replace(/^\d+\s*[-.、]\s*/, '')
    const title = (!meta.title || /^(?:新文档|Untitled)$/i.test(meta.title)) ? fallback : meta.title
    chapters.push({
      title: title.replace(/^\d+\s*[-.、]\s*/, ''),
      subtitle: meta.subtitle || '',
      tex: convertBody(body, labelId, citeTracker)
    })
  })

  const bibTex = buildBibliographyTex(citeTracker.keys, mergedBib)
  const now = new Date()
  const bookDate = (opts.date || '').trim() || (isZh ? (now.getFullYear() + ' 年 ' + (now.getMonth() + 1) + ' 月') : (now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0')))
  const bookTitle = opts.title || (isZh ? '讲义' : 'Lecture Notes')
  const bookSubtitle = (opts.subtitle || '').trim()

  const preamble = [
    isZh ? '\\documentclass[11pt,oneside,UTF8]{ctexbook}' : '\\documentclass[11pt,oneside]{book}',
    '\\usepackage[a4paper,margin=2.4cm,top=2.6cm,bottom=2.6cm]{geometry}',
    '\\usepackage{amsmath,amssymb,amsthm}',
    '\\usepackage{graphicx}',
    '\\usepackage{booktabs}',
    '\\usepackage{array}',
    '\\usepackage{longtable}',
    '\\usepackage{float}',
    '\\usepackage{xcolor}',
    '\\usepackage{fancyhdr}',
    '\\usepackage[most]{tcolorbox}',
    '\\usepackage[colorlinks=true,linkcolor=blue!45!black,urlcolor=blue!45!black,citecolor=blue!45!black]{hyperref}',
    '\\usepackage{cleveref}',
    '',
    '\\graphicspath{{./}{./assets/}}',
    '',
    ...(isZh
      ? [
          '\\ctexset{',
          '  chapter = {',
          '    format = {\\huge\\bfseries\\centering},',
          '    name = {第,章},',
          '    number = {\\arabic{chapter}},',
          '    beforeskip = 4ex plus 1ex minus .2ex,',
          '    afterskip = 3ex plus .2ex',
          '  },',
          '  section = { format = {\\Large\\bfseries} }',
          '}',
          ''
        ]
      : ['\\renewcommand{\\bibname}{References}', '']),
    '\\pagestyle{fancy}',
    '\\fancyhf{}',
    '\\fancyhead[L]{\\small\\nouppercase{\\leftmark}}',
    '\\fancyhead[R]{\\small\\thepage}',
    '\\renewcommand{\\headrulewidth}{0.15pt}',
    '',
    '\\theoremstyle{definition}',
    '\\newtheorem{theorem}{' + names.theorem + '}[chapter]',
    '\\newtheorem{definition}{' + names.definition + '}[chapter]',
    '\\newtheorem{example}{' + names.example + '}[chapter]',
    '\\newtheorem{algobox}{' + names.algobox + '}[chapter]',
    '\\newtheorem{lemmabox}{' + names.lemmabox + '}[chapter]',
    '\\newtheorem{corollary}{' + names.corollary + '}[chapter]',
    '\\newtheorem{proposition}{' + names.proposition + '}[chapter]',
    '\\numberwithin{equation}{chapter}',
    '\\crefname{theorem}{' + names.theorem + '}{' + names.theorem + '}',
    '\\crefname{definition}{' + names.definition + '}{' + names.definition + '}',
    '\\crefname{example}{' + names.example + '}{' + names.example + '}',
    '\\crefname{equation}{' + names.equation + '}{' + names.equation + '}',
    '\\crefname{section}{' + names.section + '}{' + names.section + '}',
    '\\crefname{figure}{' + names.figure + '}{' + names.figure + '}',
    '\\crefname{algobox}{' + names.algobox + '}{' + names.algobox + '}',
    '\\crefname{lemmabox}{' + names.lemmabox + '}{' + names.lemmabox + '}',
    '\\crefname{corollary}{' + names.corollary + '}{' + names.corollary + '}',
    '\\crefname{proposition}{' + names.proposition + '}{' + names.proposition + '}',
    '\\creflabelformat{equation}{#2(#1)#3}',
    '',
    '\\tcolorboxenvironment{theorem}{breakable,enhanced,boxrule=0pt,leftrule=3pt,arc=1mm,left=8pt,right=6pt,top=5pt,bottom=5pt,before skip=8pt,after skip=8pt,colback=blue!3!white,colframe=blue!45!black}',
    '\\tcolorboxenvironment{definition}{breakable,enhanced,boxrule=0pt,leftrule=3pt,arc=1mm,left=8pt,right=6pt,top=5pt,bottom=5pt,before skip=8pt,after skip=8pt,colback=violet!4!white,colframe=violet!55!black}',
    '\\tcolorboxenvironment{example}{breakable,enhanced,boxrule=0pt,leftrule=3pt,arc=1mm,left=8pt,right=6pt,top=5pt,bottom=5pt,before skip=8pt,after skip=8pt,colback=teal!3!white,colframe=teal!55!black}',
    '\\tcolorboxenvironment{lemmabox}{breakable,enhanced,boxrule=0pt,leftrule=3pt,arc=1mm,left=8pt,right=6pt,top=5pt,bottom=5pt,before skip=8pt,after skip=8pt,colback=blue!2!white,colframe=blue!35!black}',
    '\\tcolorboxenvironment{algobox}{breakable,enhanced,boxrule=0pt,leftrule=3pt,arc=1mm,left=8pt,right=6pt,top=5pt,bottom=5pt,before skip=8pt,after skip=8pt,colback=orange!3!white,colframe=orange!60!black}',
    '\\tcolorboxenvironment{corollary}{breakable,enhanced,boxrule=0pt,leftrule=3pt,arc=1mm,left=8pt,right=6pt,top=5pt,bottom=5pt,before skip=8pt,after skip=8pt,colback=blue!3!white,colframe=blue!45!black}',
    '\\tcolorboxenvironment{proposition}{breakable,enhanced,boxrule=0pt,leftrule=3pt,arc=1mm,left=8pt,right=6pt,top=5pt,bottom=5pt,before skip=8pt,after skip=8pt,colback=blue!3!white,colframe=blue!45!black}',
    '',
    isZh ? '\\setlength{\\parindent}{2em}' : '',
    '\\setlength{\\parskip}{0.3ex}',
    '\\renewcommand{\\arraystretch}{1.15}',
    ...macroSet,
    '',
    '\\setlength{\\emergencystretch}{2em}',
    '\\usepackage[font=small,labelfont=bf]{caption}',
    '\\setlength{\\textfloatsep}{12pt plus 2pt minus 3pt}',
    '\\setlength{\\intextsep}{10pt plus 2pt minus 2pt}',
    '\\setlength{\\floatsep}{10pt plus 2pt minus 2pt}',
    '\\setcounter{secnumdepth}{3}',
    '\\setcounter{tocdepth}{2}',
    '\\title{' + bookTitle + '}',
    '\\author{}',
    '\\date{}',
    '\\begin{document}',
    '\\frontmatter',
    '\\begin{titlepage}',
    '\\centering',
    '\\vspace*{4.2cm}',
    '{\\Huge\\bfseries ' + bookTitle + '\\par}',
    '\\vspace{1.1cm}',
    bookSubtitle ? '{\\Large ' + bookSubtitle + '\\par}' : '',
    '\\vspace{1.0cm}',
    '\\rule{0.55\\linewidth}{0.4pt}',
    '\\vspace{1.0cm}',
    '{\\large ' + (isZh ? '讲义整理' : 'Compiled Notes') + '\\quad ' + bookDate + '\\par}',
    '\\vfill',
    '\\end{titlepage}',
    '\\tableofcontents',
    '\\mainmatter',
    ''
  ].filter((x) => x !== null && x !== undefined).join('\n')

  const anyLabeler = makeLabeler('f1')
  const bodyTex = chapters.map((ch) => {
    const head = '\\chapter{' + inline(ch.title, anyLabeler) + '}'
    const sub = ch.subtitle ? '\\begin{center}\\large ' + inline(ch.subtitle, anyLabeler) + '\\end{center}\\vspace{0.6em}' : ''
    return head + '\n' + sub + '\n' + ch.tex + '\n'
  }).join('\n\\clearpage\n')

  return { tex: preamble + '\n' + bodyTex + (bibTex ? '\n' + bibTex : '') + '\n\\end{document}\n', chapters: chapters.length }
}

/* ---------------- 编译 ---------------- */

/** 从正文里挑出要复制进编译目录的图片（相对笔记目录）。 */
export function referencedImages(body, noteDir, vaultDir) {
  const path = nodeRequire('path')
  const fs = nodeRequire('fs')
  const seen = new Set()
  const out = []
  const re = new RegExp(IMAGE_PATTERN.source, 'g')
  let m
  while ((m = re.exec(body))) {
    const name = imageName(m[1])
    if (!name || seen.has(name)) continue
    const image = resolveLocalImage(fs, path, vaultDir, noteDir, m[1])
    if (!image) continue
    seen.add(name)
    out.push({ abs: image.abs, name })
  }
  return out
}

function runLatex(exe, args, cwd) {
  const cp = nodeRequire('child_process')
  return new Promise((resolve, reject) => {
    const env = { ...process.env, openin_any: 'p', openout_any: 'p' }
    cp.execFile(exe, args, { cwd, env, timeout: 300000, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      if (err) reject(Object.assign(err, { stdout, stderr }))
      else resolve({ stdout, stderr })
    })
  })
}

/**
 * 在系统临时目录编译 TeX，返回 PDF 路径。
 * 编译失败抛 LatexError（带 .log 里的第一段错误 + 临时目录路径）。
 *
 * @param {{tex: string, jobname: string, images?: {abs: string, name: string}[], latexPath?: string}} opts
 */
export async function compileTex(opts) {
  const fs = nodeRequire('fs')
  const os = nodeRequire('os')
  const path = nodeRequire('path')
  const exe = opts.latexPath || 'xelatex'
  const job = sanitizeJob(opts.jobname || 'doc')
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mda-studio-'))

  fs.writeFileSync(path.join(tmp, job + '.tex'), opts.tex, 'utf8')
  for (const img of opts.images || []) {
    try { fs.copyFileSync(img.abs, path.join(tmp, img.name)) } catch (e) { /* 缺图让 LaTeX 自己报错 */ }
  }

  const args = ['-no-shell-escape', '-interaction=nonstopmode', '-halt-on-error', job + '.tex']
  for (let pass = 1; pass <= 2; pass++) {
    try {
      await runLatex(exe, args, tmp)
    } catch (e) {
      const logPath = path.join(tmp, job + '.log')
      const log = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : ''
      if (e && e.code === 'ENOENT') {
        throw new LatexError('找不到 ' + exe + '，请在插件设置里填写 xelatex 的完整路径', '', tmp)
      }
      const m = /^![\s\S]{0,1200}/m.exec(log)
      const detail = m ? m[0].trim() : String((e && e.message) || e).slice(-1200)
      throw new LatexError('LaTeX 编译失败（第 ' + pass + ' 遍）', detail, tmp)
    }
  }

  const pdf = path.join(tmp, job + '.pdf')
  if (!fs.existsSync(pdf)) throw new LatexError('没有生成 PDF', '', tmp)
  return { pdf, tmpDir: tmp }
}

/**
 * 只把 PDF 拷回 vault，然后清掉临时目录（.tex/.aux/.log 全在临时目录里，从不进 vault）。
 * 失败时保留临时目录。
 */
export function collectPdf(pdfPath, targetAbs, { keepTemp = false, tmpDir } = {}) {
  const fs = nodeRequire('fs')
  const path = nodeRequire('path')
  fs.mkdirSync(path.dirname(targetAbs), { recursive: true })
  if (path.resolve(pdfPath) !== path.resolve(targetAbs)) fs.copyFileSync(pdfPath, targetAbs)
  if (!keepTemp && tmpDir) {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch (e) { /* 忽略 */ }
  }
  return targetAbs
}
