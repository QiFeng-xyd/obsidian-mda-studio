/**
 * 预览里的交互基础件（纯 DOM / 纯算术，便于单测）：
 *  - 把 `#thm-x` 解析成元素
 *  - 浮层定位（不许跑出视口）
 *  - 容器内滚动位置（不触发文档级锚点跳转）
 */

function escapeId(id) {
  const str = String(id)
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(str)
  return str.replace(/[^\w\u00A0-\uFFFF-]/g, (c) => '\\' + c)
}

/** `#thm-x` → `thm-x`；不是锚点返回 null。 */
export function parseAnchorHref(href) {
  const str = String(href || '')
  if (!str.startsWith('#')) return null
  let id = str.slice(1)
  try { id = decodeURIComponent(id) } catch (e) { /* 保留原样 */ }
  return id || null
}

/** 在预览根里找锚点目标（找不到返回 null）。 */
export function resolveRefTarget(root, href) {
  const id = parseAnchorHref(href)
  if (!id || !root) return null
  try { return root.querySelector('#' + escapeId(id)) } catch (e) { return null }
}

/**
 * 浮层位置：默认贴在锚点下方，放不下就翻到上方，水平方向夹在视口内。
 * @param {{left:number,bottom:number,top:number}} anchorRect
 * @param {number} tipWidth
 * @param {number} tipHeight
 * @param {{width:number,height:number}} viewport
 */
export function tipPosition(anchorRect, tipWidth, tipHeight, viewport) {
  const vw = viewport.width
  const vh = viewport.height
  const left = Math.min(Math.max(8, anchorRect.left), Math.max(8, vw - tipWidth - 8))
  let top = anchorRect.bottom + 8
  if (top + tipHeight > vh - 8 && anchorRect.top - tipHeight - 8 > 8) {
    top = anchorRect.top - tipHeight - 8
  }
  return { left, top }
}

/** 让目标落在容器顶部（留 12px 余量）所需的 scrollTop。 */
export function scrollTopFor(target, container) {
  const box = container.getBoundingClientRect()
  const rect = target.getBoundingClientRect()
  return Math.max(0, container.scrollTop + (rect.top - box.top) - 12)
}

/**
 * 标签 → 渲染器 id 的归一化。
 *
 * 渲染器把标签原样当 id，只把非字母数字的连续段换成 `-`，**不改变大小写**：
 *   `{#Lem:Alon-Chung}` → `Lem-Alon-Chung`
 *   `{#eq:a、b}`         → `eq-a-b`
 *   `{#eq:含 空格}`       → `eq-含-空格`
 * 所以两端都过一遍同样的归一化再比对，才能同时容忍大小写、空格与中文标点。
 */
export function normalizeLabelId(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
}

/** 把预览里所有带 id 的元素按归一化 id 建索引（渲染后建一次，查编号时 O(1)）。 */
export function buildIdIndex(root) {
  const map = new Map()
  if (!root || typeof root.querySelectorAll !== 'function') return map
  for (const el of root.querySelectorAll('[id]')) {
    const key = normalizeLabelId(el.id)
    if (key && !map.has(key)) map.set(key, el)
  }
  return map
}
