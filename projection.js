/**
 * Durable, log-derived state for 心虚指数 (Guilt Index).
 *
 * The projection scores the latest non-empty assistant text of each turn as
 * `assistant/message` events arrive, then publishes it to the client view when
 * the turn ends. No second store exists: reload, resume and fork rebuild the
 * same per-turn scores from committed session events.
 */

import { DEFAULT_MIN_CHARS, GUILT_LEVELS, scanAnswer } from './guilt.js'

export const PROJECTION_KEY = 'guiltIndex'

const MAX_HITS = 8
const HIT_GROUPS = ['hedge', 'claim', 'certainty']

const isRecord = value => typeof value === 'object' && value !== null && !Array.isArray(value)
const count = value => Number.isInteger(value) && value >= 0
const turnKey = turn => String(turn)

/** Extract the plain text of one assistant message, ignoring reasoning/tool blocks. */
export function textOfMessage(message) {
  if (message === null || typeof message !== 'object') return ''
  const content = message.content
  if (typeof content === 'string') return content.trim()
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string' && block.text !== '') {
      parts.push(block.text)
    }
  }
  return parts.join('\n').trim()
}

function validHit(value) {
  return isRecord(value)
    && typeof value.phrase === 'string' && value.phrase !== ''
    && HIT_GROUPS.includes(value.group)
    && Number.isInteger(value.count) && value.count >= 1
}

function validSummary(value) {
  return isRecord(value)
    && Number.isInteger(value.score) && value.score >= 0 && value.score <= 100
    && GUILT_LEVELS.includes(value.level)
    && count(value.chars)
    && typeof value.eligible === 'boolean'
    && count(value.hedgeCount)
    && count(value.claimCount)
    && count(value.certaintyCount)
    && count(value.sourceCount)
    && count(value.codeBlocks)
    && Array.isArray(value.hits) && value.hits.length <= MAX_HITS && value.hits.every(validHit)
}

const stateSchema = {
  parse(value) {
    if (!isRecord(value)
      || !(value.lastTurn === null || (Number.isInteger(value.lastTurn) && value.lastTurn >= 0))
      || !isRecord(value.turns) || !Object.values(value.turns).every(validSummary)
      || !isRecord(value.pending) || !Object.values(value.pending).every(validSummary)) {
      throw new TypeError('invalid guiltIndex projection state')
    }
    return value
  },
}

const viewSchema = {
  parse(value) {
    if (!isRecord(value)
      || !(value.lastTurn === null || (Number.isInteger(value.lastTurn) && value.lastTurn >= 0))
      || !isRecord(value.turns) || !Object.values(value.turns).every(validSummary)) {
      throw new TypeError('invalid guiltIndex projection view')
    }
    return value
  },
}

function emptyState() {
  return { lastTurn: null, turns: {}, pending: {} }
}

function foldTurnStart(state, event) {
  const turn = event.data.turn
  if (!Number.isInteger(turn) || !Object.hasOwn(state.pending, turnKey(turn))) return state
  const pending = { ...state.pending }
  delete pending[turnKey(turn)]
  return { ...state, pending }
}

function foldAssistantMessage(state, event, config) {
  const turn = event.data.turn
  if (!Number.isInteger(turn) || turn < 0) return state
  const text = textOfMessage(event.data.message)
  if (text === '') return state
  const summary = scanAnswer(text, { minChars: config.minChars })
  return { ...state, pending: { ...state.pending, [turnKey(turn)]: summary } }
}

function foldTurnEnd(state, event) {
  const turn = event.data.turn
  if (!Number.isInteger(turn) || turn < 0) return state
  const key = turnKey(turn)
  const pending = state.pending[key]
  if (pending === undefined) {
    return state.lastTurn === turn ? state : { ...state, lastTurn: turn }
  }
  const pendingNext = { ...state.pending }
  delete pendingNext[key]
  return {
    ...state,
    lastTurn: turn,
    turns: { ...state.turns, [key]: pending },
    pending: pendingNext,
  }
}

/**
 * Build the Session projection definition for one validated plugin config.
 * @param {{ minChars: number }} config
 */
export function createGuiltProjection(config) {
  const minChars = Number.isInteger(config?.minChars) ? config.minChars : DEFAULT_MIN_CHARS
  // View identity is tied to the `turns` object and `lastTurn`: pending
  // assistant messages change state without changing the published view.
  const viewCache = new WeakMap()

  const viewOf = (state) => {
    const cached = viewCache.get(state.turns)
    if (cached !== undefined && cached.lastTurn === state.lastTurn) return cached.view
    const turns = Object.fromEntries(
      Object.entries(state.turns).map(([key, summary]) => [key, {
        ...summary,
        hits: summary.hits.map(hit => ({ ...hit })),
      }]),
    )
    const view = { lastTurn: state.lastTurn, turns }
    viewCache.set(state.turns, { lastTurn: state.lastTurn, view })
    return view
  }

  return {
    key: PROJECTION_KEY,
    stateVersion: 1,
    stateSchema,
    init: () => emptyState(),
    apply(state, event) {
      switch (event.type) {
        case 'turn/start':
          return foldTurnStart(state, event)
        case 'assistant/message':
          return foldAssistantMessage(state, event, { minChars })
        case 'turn/end':
          return foldTurnEnd(state, event)
        default:
          return state
      }
    },
    wire: {
      viewSchema,
      view: viewOf,
      summary: false,
    },
  }
}
