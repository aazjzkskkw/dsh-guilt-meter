import assert from 'node:assert/strict';
import {
  scanAnswer,
  levelForScore,
  formatGuiltReport,
  GUILT_LEVELS,
  countSourceHints,
} from '../guilt.js';
import {
  createGuiltProjection,
  PROJECTION_KEY,
  textOfMessage,
} from '../projection.js';
import { apply, Config, parseGuiltArgs, normalizeConfig } from '../index.js';

// ---------------------------------------------------------------- scoring
{
  const confident = scanAnswer('把配置里的 debug 改成 false，然后运行 node index.js 就能启动。这个方案肯定有效。');
  assert.ok(confident.score < 20, `confident score was ${confident.score}`);
  assert.equal(confident.level, 'steady');
  assert.equal(confident.hedgeCount, 0);
  assert.ok(confident.certaintyCount >= 1);

  const hedgy = scanAnswer('这个可能要看你具体环境，一般来说取决于版本，建议先查文档，有可能需要重装，不过也可能只是配置问题。');
  assert.ok(hedgy.score >= 60, `hedgy score was ${hedgy.score}`);
  assert.equal(hedgy.level, 'nervous');
  assert.ok(hedgy.hedgeCount >= 4);
  assert.ok(hedgy.hits.some(hit => hit.phrase === '可能' && hit.group === 'hedge'));
  assert.ok(hedgy.hits.some(hit => hit.phrase === '取决于' && hit.group === 'hedge'));

  const claim = scanAnswer('据说这个库明年会停止维护，业内专家表示社区已经准备接盘，研究表明它的使用率下降了 40%。');
  assert.equal(claim.claimCount, 3);
  assert.ok(claim.score >= 60, `claim score was ${claim.score}`);
  assert.ok(claim.hits.some(hit => hit.group === 'claim'));

  const sourced = scanAnswer('根据官方文档，这个参数默认是 false：[文档](https://example.com/docs)。另外可以参考 issue #123。');
  assert.equal(sourced.claimCount, 0);
  assert.ok(sourced.sourceCount >= 1);
  assert.ok(sourced.score < 20, `sourced score was ${sourced.score}`);

  const negated = scanAnswer('这个方案不可能出错，肯定没问题，绝对可行。');
  assert.equal(negated.hedgeCount, 0);
  assert.ok(negated.certaintyCount >= 2);
  assert.ok(negated.score < 20);

  const code = scanAnswer('看这段代码：\n```js\n// 可能大概也许需要这样做\nconst x = Math.random()\n```\n直接运行即可。');
  assert.equal(code.hedgeCount, 0, 'code comments should not be scanned');
  assert.equal(code.codeBlocks, 1);
  assert.equal(code.score, 0);

  const english = scanAnswer('This might work, but it depends on your setup. Studies show that maybe it is probably fine.');
  assert.ok(english.hedgeCount >= 3, `english hedgeCount was ${english.hedgeCount}`);
  assert.equal(english.claimCount, 1);

  const short = scanAnswer('好的');
  assert.equal(short.eligible, false);
  assert.equal(scanAnswer('好的', { minChars: 2 }).eligible, true);

  assert.deepEqual(scanAnswer(hedgy.raw ?? '这个可能要看你具体环境，一般来说取决于版本。'), scanAnswer('这个可能要看你具体环境，一般来说取决于版本。'));
  assert.equal(levelForScore(0), 'steady');
  assert.equal(levelForScore(20), 'slight');
  assert.equal(levelForScore(40), 'wobbly');
  assert.equal(levelForScore(60), 'nervous');
  assert.equal(levelForScore(80), 'panic');
  assert.ok(GUILT_LEVELS.includes(levelForScore(100)));
  assert.ok(countSourceHints('见 https://example.com 和 [1]') >= 2);

  const report = formatGuiltReport(3, hedgy);
  assert.match(report, /心虚指数 · 第 3 回合/);
  assert.match(report, /开始打太极|心虚冒汗/);
  assert.match(report, /鲸鱼娘点评/);
  assert.match(formatGuiltReport(2, { eligible: false, chars: 2 }), /太短/);
}

// -------------------------------------------------------------- projection
const config = normalizeConfig({});
const def = createGuiltProjection(config);
let state = def.init({}, 0);
let seq = 0;
const append = (type, data) => {
  const event = { type, seq: seq++, time: 1000 + seq, data };
  state = def.apply(state, event);
  return event;
};
const say = (turn, text, step = 1) => append('assistant/message', {
  turn,
  step,
  message: { content: [{ type: 'text', text }] },
  stream: [],
});

assert.equal(PROJECTION_KEY, 'guiltIndex');
assert.equal(def.key, PROJECTION_KEY);

append('turn/start', { turn: 1 });
say(1, '把配置文件里的 debug 改成 false，然后运行 node index.js 就能启动。肯定有效。');
append('turn/end', { turn: 1, reason: { kind: 'completed' } });
assert.ok(def.wire.view(state).turns['1'].score < 20);

append('turn/start', { turn: 2 });
say(2, '这个可能要看你具体环境，一般来说取决于版本，有可能需要重装，也可能只是配置问题。');
append('turn/end', { turn: 2, reason: { kind: 'completed' } });
assert.ok(def.wire.view(state).turns['2'].score >= 60);

// Multi-step turn: the latest non-empty assistant text is the one scored.
append('turn/start', { turn: 3 });
say(3, '可能也许大概是这样，取决于你的环境。', 1);
say(3, '把第二行改成 true，然后运行测试即可。', 2);
append('turn/end', { turn: 3, reason: { kind: 'completed' } });
assert.equal(def.wire.view(state).turns['3'].hedgeCount, 0);
assert.ok(def.wire.view(state).turns['3'].score < 20);

// Very short answers are stored but not eligible for a badge.
append('turn/start', { turn: 4 });
say(4, '好的');
append('turn/end', { turn: 4, reason: { kind: 'completed' } });
assert.equal(def.wire.view(state).turns['4'].eligible, false);

// Unrelated events keep the same state and view references.
const before = state;
append('tool/call', { turn: 4, step: 1, callId: 'c1', name: 'bash', arguments: '{}' });
assert.equal(state, before);
assert.equal(def.wire.view(state), def.wire.view(before));

const parsedView = def.wire.viewSchema.parse(def.wire.view(state));
assert.equal(parsedView.lastTurn, 4);
assert.doesNotThrow(() => def.stateSchema.parse(state));
assert.deepEqual(textOfMessage({ content: [{ type: 'reasoning', text: 'x' }, { type: 'text', text: ' hi ' }] }), 'hi');

// ------------------------------------------------------------- host command
const commands = new Map();
const ctx = {
  effect(cb) { const d = cb(); return () => { if (typeof d === 'function') d(); }; },
  sessionProjections: { async register() { return { stateOf: () => state }; } },
  commands: { register(definition) { commands.set(definition.name, definition); return () => {}; } },
};
await apply(ctx, {});
assert.deepEqual([...commands.keys()], ['guilt']);
const guilt = commands.get('guilt');
const agent = { session: { header: { origin: undefined } } };
const invocation = rawInput => ({ commandId: 'c', agent, rawInput, attachments: [], signal: new AbortController().signal });

const latest = guilt.handler(invocation(''));
assert.equal(latest.kind, 'success');
assert.match(latest.text, /第 4 回合/);
assert.match(latest.text, /太短/);

const turn2 = guilt.handler(invocation('2'));
assert.equal(turn2.kind, 'success');
assert.match(turn2.text, /得分：\d+\/100/);
assert.match(turn2.text, /命中明细/);

const missing = guilt.handler(invocation('99'));
assert.equal(missing.kind, 'error');
assert.match(missing.text, /找不到第 99 回合/);
assert.equal(guilt.handler(invocation('abc')).kind, 'error');
assert.deepEqual(parseGuiltArgs('2', state), { turn: 2 });
assert.deepEqual(parseGuiltArgs('', state), { turn: 4 });
assert.ok(parseGuiltArgs('999', state).error.includes('找不到'));

// ------------------------------------------------------------------ config
assert.equal(Config['~standard'].validate({}).value.minChars, 16);
assert.equal(Config['~standard'].validate({ minChars: 3 }).value.minChars, 3);
assert.ok(Config['~standard'].validate({ minChars: 0 }).issues);
assert.ok(Config['~standard'].validate({ unknown: 1 }).issues);
assert.equal(normalizeConfig(undefined).minChars, 16);

console.log('guilt-meter tests passed');
