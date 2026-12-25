/**
 * 心虚指数 (Guilt Index) — pure, deterministic text heuristics.
 *
 * This is deliberately NOT a truth detector. It only highlights textual
 * signs that an answer is hedging or leaning on claims without a source:
 *   - hedge / evasive phrasing  → higher guilt score
 *   - unsourced attribution     → higher guilt score
 *   - certainty or cited sources→ a small confidence offset
 *
 * The score is shown to the user with a reminder to verify; it never changes
 * the answer or grades the model.
 */

/** Default minimum answer length (in characters) that gets a badge. */
export const DEFAULT_MIN_CHARS = 16

/** Ordered low → high guilt levels. */
export const GUILT_LEVELS = ['steady', 'slight', 'wobbly', 'nervous', 'panic']

const LEVEL_LABELS_ZH = {
  steady: '稳如老狗',
  slight: '有点心虚',
  wobbly: '开始打太极',
  nervous: '心虚冒汗',
  panic: '心虚到脱水',
}

const LEVEL_QUIPS_ZH = {
  steady: '鲸鱼娘拍着肚皮：稳，这题我会。',
  slight: '鲸鱼娘眼神开始飘：应该……大概……也许吧？',
  wobbly: '鲸鱼娘打出一套太极：这要看你问的是哪种情况。',
  nervous: '鲸鱼娘汗流浃背：我我我查一下，马上查！',
  panic: '鲸鱼娘当场脱水：别问了别问了，再问我就说“仅供参考”了！',
}

const GROUP_LABELS_ZH = {
  hedge: '模糊词·太极',
  claim: '张口就来·无来源',
  certainty: '嘴硬·确定语气',
}

/** [phrase, weight] — longer phrases win over overlapping shorter ones. */
const HEDGE_PHRASES = [
  // Chinese: uncertainty
  ['有可能', 3], ['大概率', 2], ['不一定', 2], ['不确定', 2], ['不太确定', 3],
  ['无法确定', 3], ['不能确定', 3], ['尚无定论', 3], ['没有定论', 3], ['有待验证', 2],
  ['待验证', 2], ['仅供参考', 2], ['也许', 3], ['或许', 3], ['可能', 2],
  ['大概', 2], ['大约', 1], ['似乎', 3], ['好像', 2], ['估计', 2],
  ['说不定', 3], ['搞不好', 3], ['差不多', 1], ['一般来说', 2], ['通常来说', 2],
  ['通常', 1], ['往往', 1], ['多数情况下', 2], ['基本上', 2], ['大体上', 2],
  ['倾向于', 2], ['应该是', 2], ['应该有', 1], ['应该会', 2], ['应该能', 1],
  // Chinese: evasion / buck-passing
  ['不能保证', 3], ['无法保证', 3], ['不敢保证', 3], ['不能一概而论', 3],
  ['因人而异', 3], ['因情况而异', 3], ['视情况而定', 3], ['没有标准答案', 3],
  ['看情况', 3], ['视情况', 2], ['取决于', 3], ['不好说', 3], ['说不准', 3],
  // English
  ['it depends', 3], ['depends on', 2], ['not sure', 3], ['hard to say', 3],
  ['may vary', 3], ['could be', 2], ['might be', 2], ['might', 2], ['maybe', 3],
  ['perhaps', 3], ['possibly', 2], ['probably', 2], ['seems', 3], ['appears', 2],
  ['likely', 2], ['arguably', 2], ['roughly', 1], ['i think', 2], ['i believe', 2],
  ['in general', 1], ['usually', 1], ['typically', 1], ['generally', 1],
  ['tend to', 2], ['tends to', 2], ['in some cases', 2], ['to some extent', 2],
  ['unsure', 2], ['uncertain', 3], ['unclear', 2],
]

/**
 * Attribution phrases that need a source. These only count when the answer
 * contains no recognizable source hint at all.
 */
const CLAIM_PHRASES = [
  ['有消息称', 3], ['有报道称', 3], ['有观点认为', 3], ['有专家认为', 3],
  ['业内人士称', 3], ['分析人士称', 3], ['专家表示', 3], ['专家认为', 3],
  ['专家称', 3], ['研究表明', 3], ['研究显示', 3], ['研究发现', 3],
  ['数据显示', 3], ['统计显示', 3], ['据统计', 3], ['调查显示', 3],
  ['调查发现', 3], ['实验证明', 3], ['报告指出', 3], ['报告显示', 3],
  ['论文指出', 3], ['论文显示', 3], ['据说', 3], ['听说', 3], ['传闻', 2],
  ['有消息说', 3], ['有人指出', 2], ['有人认为', 2], ['有人觉得', 2],
  ['业内认为', 3], ['主流观点认为', 3],
  ['studies show', 3], ['studies suggest', 3], ['research shows', 3],
  ['research suggests', 3], ['experts say', 3], ['experts believe', 3],
  ['data shows', 3], ['statistics show', 3], ['surveys show', 3],
  ['it is said', 3], ['reportedly', 2], ['according to reports', 3],
  ['some say', 2], ['many believe', 2], ['analysis suggests', 3],
]

/** Certainty/strong-assertion phrases; they slightly lower the score. */
const CERTAINTY_PHRASES = [
  ['不太可能', 0], ['不可能', 0], ['毫无疑问', 0], ['毋庸置疑', 0],
  ['可以确定', 0], ['一定是', 0], ['必然会', 0], ['必定', 0],
  ['肯定', 0], ['一定', 0], ['必然', 0], ['绝对', 0], ['显然', 0],
  ['确定', 0], ['明确', 0], ['没错', 0],
  ['definitely', 0], ['certainly', 0], ['absolutely', 0], ['clearly', 0],
  ['undoubtedly', 0], ['obviously', 0],
]

/** Source-like hints: links, citations, or a named document/authority. */
const SOURCE_HINT_PATTERN = [
  'https?://[^\\s)\\]}>]+',
  'www\\.[^\\s)\\]}>]+',
  '\\[[^\\]]*\\]\\([^)]*\\)',
  '\\[\\d+\\]',
  '【\\d+】',
  '(?:来源|参考|依据|出处)\\s*[:：]',
  '(?:根据|据)[^。；\\n]{0,30}(?:官方|文档|报告|数据|统计|源码|手册|规范|论文|资料|官网|白皮书)',
  '(?:官方文档|官方资料|官网|源码|手册|论文|白皮书|doi\\s*[:：]?\\s*10\\.)',
].join('|')

function buildLexicon() {
  const entries = new Map()
  const add = (group, list) => {
    for (const [phrase, weight] of list) {
      if (typeof phrase !== 'string' || phrase === '' || entries.has(phrase)) continue
      entries.set(phrase, { phrase, group, weight })
    }
  }
  add('hedge', HEDGE_PHRASES)
  add('claim', CLAIM_PHRASES)
  add('certainty', CERTAINTY_PHRASES)
  return [...entries.values()].sort((a, b) => b.phrase.length - a.phrase.length || b.weight - a.weight)
}

const LEXICON = buildLexicon()

const ASCII_ONLY = /^[ -~]+$/
const WORD_CHAR = /[A-Za-z0-9_]/
const NEGATION_SUFFIX = /(?:不|没|没有|并非|绝非|未必|不太|并不|从不|绝不|决不会|不大|不能|无法)$/

/** Lowercase ASCII letters only, keeping string length/indexes intact. */
function preserveLengthLower(text) {
  return text.replace(/[A-Z]/g, char => char.toLowerCase())
}

/** Replace fenced/inline code with same-length placeholders so it is not scanned. */
function stripCode(text) {
  let codeBlocks = 0
  let out = text.replace(/```[\s\S]*?(?:```|$)/g, match => {
    codeBlocks += 1
    return '\u0000'.repeat(match.length)
  })
  out = out.replace(/`[^`\n]+`/g, match => '\u0000'.repeat(match.length))
  return { text: out, codeBlocks }
}

/** Count source-like hints (links, bracketed citations, named sources). */
export function countSourceHints(text) {
  if (typeof text !== 'string' || text === '') return 0
  const re = new RegExp(SOURCE_HINT_PATTERN, 'gi')
  const matched = text.match(re)
  return matched === null ? 0 : matched.length
}

/** Map a 0–100 score to one of the five playful levels. */
export function levelForScore(score) {
  const value = Number.isFinite(score) ? score : 0
  if (value >= 80) return 'panic'
  if (value >= 60) return 'nervous'
  if (value >= 40) return 'wobbly'
  if (value >= 20) return 'slight'
  return 'steady'
}

function addHit(hits, phrase, group, weight) {
  const key = `${group}\u0000${phrase}`
  const previous = hits.get(key)
  if (previous === undefined) {
    hits.set(key, { phrase, group, count: 1, weight })
  } else {
    previous.count += 1
  }
}

function matchLexicon(text, hasSourceHint) {
  let work = preserveLengthLower(text)
  const hits = new Map()
  let hedgeWeight = 0
  let claimWeight = 0
  let hedgeCount = 0
  let claimCount = 0
  let certaintyCount = 0

  for (const entry of LEXICON) {
    const phrase = preserveLengthLower(entry.phrase)
    const ascii = ASCII_ONLY.test(phrase)
    let from = 0
    while (from < work.length) {
      const index = work.indexOf(phrase, from)
      if (index === -1) break
      if (ascii) {
        const before = index > 0 ? work[index - 1] : ''
        const after = work[index + phrase.length] ?? ''
        if (WORD_CHAR.test(before) || WORD_CHAR.test(after)) {
          from = index + 1
          continue
        }
      }

      const prefix = work.slice(Math.max(0, index - 6), index)
      let group = entry.group
      let weight = entry.weight
      let display = entry.phrase

      if (group === 'hedge') {
        const negation = NEGATION_SUFFIX.exec(prefix)
        if (negation !== null) {
          group = 'certainty'
          weight = 0
          display = negation[0] + entry.phrase
          certaintyCount += 1
        } else {
          hedgeWeight += weight
          hedgeCount += 1
        }
      } else if (group === 'claim') {
        if (hasSourceHint) {
          weight = 0
        } else {
          claimWeight += weight
          claimCount += 1
        }
      } else {
        certaintyCount += 1
      }

      if (weight > 0 || group === 'certainty') addHit(hits, display, group, weight)

      const mask = '\u0000'.repeat(phrase.length)
      work = work.slice(0, index) + mask + work.slice(index + phrase.length)
      from = index + phrase.length
    }
  }

  const ranked = [...hits.values()]
    .sort((a, b) => (b.count * Math.max(1, b.weight)) - (a.count * Math.max(1, a.weight)) || a.phrase.localeCompare(b.phrase))
    .slice(0, 8)
    .map(hit => ({ phrase: hit.phrase, group: hit.group, count: hit.count }))

  return { hedgeWeight, claimWeight, hedgeCount, claimCount, certaintyCount, hits: ranked }
}

/**
 * Scan one answer.
 * @param {string} text - the final answer text.
 * @param {{ minChars?: number }} [options]
 * @returns {{
 *   score: number, level: string, chars: number, eligible: boolean,
 *   hedgeCount: number, claimCount: number, certaintyCount: number,
 *   sourceCount: number, codeBlocks: number,
 *   hits: Array<{ phrase: string, group: string, count: number }>
 * }}
 */
export function scanAnswer(text, options = {}) {
  const raw = typeof text === 'string' ? text : ''
  const trimmed = raw.trim()
  const chars = Array.from(trimmed).length
  const minChars = Number.isInteger(options.minChars) && options.minChars >= 0
    ? options.minChars
    : DEFAULT_MIN_CHARS

  if (trimmed === '') {
    return {
      score: 0, level: 'steady', chars: 0, eligible: false,
      hedgeCount: 0, claimCount: 0, certaintyCount: 0,
      sourceCount: 0, codeBlocks: 0, hits: [],
    }
  }

  const stripped = stripCode(trimmed)
  const sourceCount = countSourceHints(stripped.text)
  const hasSourceHint = sourceCount > 0
  const matched = matchLexicon(stripped.text, hasSourceHint)

  // Longer answers need proportionally more hedging to move the needle;
  // a modest amount of hedging in a long, detailed answer is less alarming.
  const damping = Math.sqrt(Math.max(1, chars / 220))
  const effectiveWeight = (matched.hedgeWeight + matched.claimWeight * 1.3) / damping
  let score = 100 * (1 - Math.exp(-effectiveWeight / 10))
  score -= Math.min(18, matched.certaintyCount * 2.5)
  score -= Math.min(16, sourceCount * 6 + stripped.codeBlocks * 2)
  score = Math.round(Math.min(100, Math.max(0, score)))

  return {
    score,
    level: levelForScore(score),
    chars,
    eligible: chars >= minChars,
    hedgeCount: matched.hedgeCount,
    claimCount: matched.claimCount,
    certaintyCount: matched.certaintyCount,
    sourceCount,
    codeBlocks: stripped.codeBlocks,
    hits: matched.hits,
  }
}

/** Plain-text report used by the `/guilt` command. */
export function formatGuiltReport(turn, summary) {
  if (summary === null || typeof summary !== 'object') {
    return `😰 第 ${turn} 回合没有可扫描的最终回答。`
  }
  if (summary.eligible !== true) {
    return `😰 第 ${turn} 回合回答太短（${Number(summary.chars) || 0} 字），心虚指数懒得扫。`
  }
  const levelLabel = LEVEL_LABELS_ZH[summary.level] ?? '未知'
  const lines = [
    `😰 鲸鱼娘心虚指数 · 第 ${turn} 回合`,
    `得分：${summary.score}/100 · ${levelLabel}`,
    `鲸鱼娘扫了 ${summary.chars} 字：模糊词 ${summary.hedgeCount} 处，未注明来源的说法 ${summary.claimCount} 处，来源线索 ${summary.sourceCount} 处。`,
    `鲸鱼娘点评：${LEVEL_QUIPS_ZH[summary.level] ?? '鲸鱼娘不语，只是一味冒汗。'}`,
  ]
  const hits = Array.isArray(summary.hits) ? summary.hits : []
  if (hits.length > 0) {
    lines.push('命中明细：')
    for (const hit of hits) {
      const groupLabel = GROUP_LABELS_ZH[hit.group] ?? '其他'
      lines.push(`- 「${hit.phrase}」×${hit.count}（${groupLabel}）`)
    }
  }
  if (summary.claimCount > 0) {
    lines.push('鲸鱼娘翻译：「据说」= 我朋友的朋友说的；「研究表明」= 我梦里研究的。')
    lines.push('鲸鱼娘提醒：看到这类说法，记得顺手核实来源。')
  } else if (summary.hedgeCount > 0) {
    lines.push('鲸鱼娘翻译：「可能」= 我还没想好；「取决于」= 这锅我不背。')
  }
  lines.push('说明：鲸鱼娘只负责扫字，不负责判案；分数图一乐，关键信息记得自己核实。')
  return lines.join('\n')
}
