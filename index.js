/**
 * 心虚指数 (Guilt Index) — Host half.
 *
 * Registers a log-derived projection that scores each completed answer with
 * local text rules, plus a `/guilt [turn]` command for a text report. The
 * score is never injected into the model prompt and never changes an answer.
 */

import { createGuiltProjection } from './projection.js'
import { DEFAULT_MIN_CHARS, formatGuiltReport } from './guilt.js'

export const name = 'guilt-meter'
export const inject = ['commands', 'sessionProjections']

const DEFAULT_CONFIG = Object.freeze({ minChars: DEFAULT_MIN_CHARS })

/** Normalize and validate one raw plugin config. */
export function normalizeConfig(raw) {
  const input = raw === undefined || raw === null ? {} : raw
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('guilt-meter config 必须是一个对象')
  }
  const unknown = Object.keys(input).filter(key => !Object.hasOwn(DEFAULT_CONFIG, key))
  if (unknown.length > 0) {
    throw new TypeError(`未知配置项 ${unknown.map(key => `"${key}"`).join('、')}；可用配置项：${Object.keys(DEFAULT_CONFIG).join('、')}`)
  }
  const config = { ...DEFAULT_CONFIG }
  if (input.minChars !== undefined) {
    if (!Number.isInteger(input.minChars) || input.minChars < 1 || input.minChars > 500) {
      throw new TypeError('minChars 必须是 1–500 的整数')
    }
    config.minChars = input.minChars
  }
  return Object.freeze(config)
}

/** Standard Schema surface Cordis uses to validate the row's config at activation. */
export const Config = {
  '~standard': {
    version: 1,
    vendor: 'guilt-meter',
    validate(value) {
      try {
        return { value: normalizeConfig(value) }
      } catch (error) {
        return { issues: [{ message: error instanceof Error ? error.message : String(error) }] }
      }
    },
  },
}

/** Resolve `/guilt [turn]` to one turn number, or a user-facing error. */
export function parseGuiltArgs(raw, state) {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (text === '') {
    if (Number.isInteger(state.lastTurn) && state.lastTurn > 0) return { turn: state.lastTurn }
    const turns = Object.keys(state.turns).map(Number).filter(Number.isInteger).sort((a, b) => a - b)
    if (turns.length === 0) return { error: '😰 还没有完成的回合，心虚指数没东西可扫。' }
    return { turn: turns[turns.length - 1] }
  }
  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text)
      if (parsed !== null && typeof parsed === 'object' && Number.isInteger(parsed.turn)) {
        return validateTurn(parsed.turn, state)
      }
    } catch {
      // Not JSON; fall through to the plain grammar.
    }
  }
  const match = /^(\d+)$/.exec(text)
  if (match === null) return { error: '用法：/guilt [已完成回合号]。例如 /guilt 或 /guilt 3。' }
  return validateTurn(Number(match[1]), state)
}

function validateTurn(turn, state) {
  if (!Number.isInteger(turn) || turn < 1 || state.lastTurn === null || turn > state.lastTurn) {
    return { error: `😰 找不到第 ${turn ?? '?'} 回合，或它还没结束。用法：/guilt [已完成回合号]。` }
  }
  return { turn }
}

function success(text) {
  return { kind: 'success', text }
}

function error(text) {
  return { kind: 'error', text }
}

/**
 * Host plugin body.
 * @param ctx - plugin context with commands and session projections.
 * @param rawConfig - plugin row config; validated by {@link Config}.
 */
export async function apply(ctx, rawConfig) {
  const config = normalizeConfig(rawConfig)
  const projection = await ctx.sessionProjections.register(createGuiltProjection(config))

  ctx.effect(() => ctx.commands.register({
    name: 'guilt',
    description: '心虚指数：扫描回答里的模糊词、太极话术和无来源断言，给出 0–100 心虚分',
    handler(invocation) {
      const state = projection.stateOf(invocation.agent.session)
      const parsed = parseGuiltArgs(invocation.rawInput, state)
      if (parsed.error !== undefined) return error(parsed.error)
      const summary = state.turns[String(parsed.turn)]
      if (summary === undefined) {
        return success(`😰 第 ${parsed.turn} 回合没有可扫描的最终回答。`)
      }
      return success(formatGuiltReport(parsed.turn, summary))
    },
  }), 'guilt-meter: /guilt command')
}
