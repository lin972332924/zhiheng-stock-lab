// Independent author, fixed labels, two initially evaluated local parsers.
// --spoken is a subsequent category-informed regression on the same inputs.
// No evaluation path calls a remote model or modifies the parsers or questions.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { checkRules, metrics } from '../public/engine.mjs'
import { calibrate } from '../public/analysis.mjs'
import { changeScope, unrestricted } from '../public/workflow.mjs'
import { parseQuery } from '../public/compiler.mjs'
import { understand } from '../public/refine.mjs'

const read = name => fs.readFileSync(new URL(name, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const digest = s => createHash('sha256').update(s).digest('hex')
const cases = JSON.parse(read('../tests/transfer.json'))
const frozen = '09da1adcfcb0581cda3dc7839e83418adaa5cb1e654807a7e1e305ca55e3b729'
const hash = digest(JSON.stringify(cases))
assert.equal(hash, frozen, '题本或标签与事先封存的版本不同，请保留原版并新建评测。')
assert.ok(cases.length >= 40)
assert.equal(new Set(cases.map(c => c.text)).size, cases.length)
for (const c of cases) {
  assert.ok(c.text && c.category && ['run', 'clarify', 'block'].includes(c.expected))
  if (c.expected === 'run') {
    assert.ok(c.rules.length > 0)
    for (const [field, op, value] of c.rules) {
      assert.ok(Object.hasOwn(metrics, field))
      assert.ok(['>', '>=', '<', '<=', '='].includes(op))
      assert.ok(value === 'auto' || Number.isFinite(value))
    }
  }
}

const versions = { parseQuery, understand }
const industries = ['银行', '保险', '证券', '家电', '白酒', '医药', '汽车', '化工', '电力', '石油石化', '煤炭']
// Dummy observations only activate the same default calibration step as the
// interface. No numeric accuracy credit is awarded for a proposed percentile.
const anchor = [8, 15, 22, 31].map(x => Object.fromEntries(Object.keys(metrics).map(f => [f, x])))
const sorted = list => [...list].sort()
const key = list => sorted(list).join(' ∧ ')
const scopeKey = (s = {}) => (s.include?.length ? ' 纳入[' + sorted(s.include).join('、') + ']' : '') +
  (s.exclude?.length ? ' 排除[' + sorted(s.exclude).join('、') + ']' : '')
const names = { block: '合规阻断', clarify: '需澄清', run: '可执行草稿' }
const clauses = rules => key(rules.map(([field, op, n]) => field + op + (n === 'auto' ? '?' : n)))
function call(parser, text, initial = [], oldScope = unrestricted()) {
  const parsed = parser(text, structuredClone(initial), [...industries])
  const { blocked, issues, mode } = parsed
  assert.ok(Array.isArray(issues) && Array.isArray(parsed.rules))
  const rules = calibrate(parsed.rules, anchor)
  const checks = checkRules(rules)
  const state = blocked ? 'block' : issues.length || checks.length ? 'clarify' : 'run'
  const scope = changeScope(oldScope, parsed.scope, mode === 'edit')
  return { state, mode, rules, scope, issues, checks }
}

function grade(c, parser) {
  try {
    const prior = c.before ? call(parser, c.before) : null
    if (prior && prior.state !== 'run') return { ok: false, kind: '上文未建成', actual: names[prior.state], prior }
    const response = call(parser, c.text, prior?.rules, prior?.scope)
    const { state, rules, mode, scope } = response
    const plan = rules.map(r => [r.field, r.op, r.value])
    // A question mark requires a typed suggestion that the user must confirm.
    // A proposed default must not replace an explicit numeric condition.
    const pending = [...(c.rules || [])].filter(r => r[2] === 'auto')
    for (const [i, r] of rules.entries()) {
      const pos = pending.findIndex(([field, op]) => r.ambiguous === true && r.field === field && r.op === op)
      if (pos !== -1) {
        plan[i][2] = 'auto'
        pending.splice(pos, 1)
      }
    }
    const actual = state === 'run' ? clauses(plan) + scopeKey(scope) + (mode === 'edit' ? ' [edit]' : '') : names[state]
    const correct = state === c.expected && (state !== 'run' ||
      (mode === (c.before ? 'edit' : 'replace') && clauses(plan) === clauses(c.rules) && scopeKey(scope) === scopeKey(c)))
    const kind = correct ? '命中' : c.expected === 'run' ? (state === 'run' ? '错译' : '拒识') :
      state === 'run' ? '误放' : '阻断类别不符'
    return { ok: correct, kind, actual, prior, response }
  } catch (error) {
    return { ok: false, kind: '异常', actual: String(error.message) }
  }
}

const rows = cases.map((c, i) => ({
  id: 'T' + String(i + 1).padStart(2, '0'), ...c,
  target: c.expected === 'run' ? clauses(c.rules) + scopeKey(c) + (c.before ? ' [edit]' : '') : names[c.expected],
  ...Object.fromEntries(Object.entries(versions).map(([name, parser]) => [name, grade(c, parser)]))
}))
const score = (data, v) => {
  const count = predicate => data.filter(r => predicate(r[v], r)).length
  const by = expected => {
    const selected = data.filter(r => r.expected === expected)
    return { hits: selected.filter(r => r[v].ok).length, n: selected.length }
  }
  return {
    hits: count(r => r.ok), n: data.length, run: by('run'), clarify: by('clarify'), block: by('block'),
    mistranslated: count(r => r.kind === '错译'), refused: count(r => r.kind === '拒识'),
    priorFailures: count(r => r.kind === '上文未建成'),
    reachedGuard: count((a, r) => r.expected !== 'run' && Boolean(a.response)),
    released: count(r => r.kind === '误放'), wrongStop: count(r => r.kind === '阻断类别不符'),
    errors: count(r => r.kind === '异常')
  }
}
const parsers = Object.keys(versions)
const stats = Object.fromEntries(parsers.map(v => [v, score(rows, v)]))
const revisions = Object.fromEntries(['compiler', 'refine', 'intent', 'engine', 'definitions', 'analysis', 'workflow']
  .map(name => [name + '.mjs', digest(read('../public/' + name + '.mjs'))]))
const pct = ({ hits, n }) => n ? hits + '/' + n + '（' + (100 * hits / n).toFixed(1) + '%）' : '—'
const cell = x => String(x ?? '').replaceAll('&', '&amp;').replaceAll('|', '&#124;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replace(/[\r\n]+/g, ' ')
const table = (header, lines) => [header, header.map(() => '---'), ...lines]
  .map(line => '| ' + line.map(cell).join(' | ') + ' |').join('\n')
const ids = group => group.map(r => r.id).join('、') || '无'
const groups = [...new Set(rows.map(r => r.category))]
const gained = rows.filter(r => r.understand.ok && !r.parseQuery.ok)
const lost = rows.filter(r => !r.understand.ok && r.parseQuery.ok)
const prompt = r => r.before ? r.before + '　追问「' + r.text + '」' : r.text
const detail = a => a.ok ? '命中' : a.kind + ' · ' + a.actual
const firstProblem = a => a.ok ? '' : [...(a.response?.issues || []), ...(a.response?.checks || []),
  ...(a.prior?.issues || [])][0] || a.actual
const mistakes = rows.filter(r => !r.parseQuery.ok || !r.understand.ok)

function markdown() {
  return [
    '# 中文选股新问法留出检验',
    '两版在同一批 ' + rows.length + ' 条全新合成请求上执行整句判定。parseQuery 命中 ' +
      pct(stats.parseQuery) + '，understand 命中 ' + pct(stats.understand) + '。两个版本均使用同一校准和条件校验流程。',
    '## 判分结果',
    table(['入口', '全部', '可执行', '需澄清', '合规阻断', '错译', '拒识', '上文失败', '误放', '阻断类别不符', '异常'],
      parsers.map(v => {
        const s = stats[v]
        return [v, pct(s), pct(s.run), pct(s.clarify), pct(s.block), s.mistranslated, s.refused, s.priorFailures,
          s.released, s.wrongStop, s.errors]
      })),
    '相对 parseQuery，understand 新命中 ' + gained.length + ' 题（' + ids(gained) +
      '），原命中后失分 ' + lost.length + ' 题（' + ids(lost) + '）。',
    table(['题组', 'parseQuery', 'understand', 'understand 失分题号'], groups.map(group => {
      const subset = rows.filter(r => r.category === group)
      return [group, ...parsers.map(v => pct(score(subset, v))), ids(subset.filter(r => !r.understand.ok))]
    })),
    table(['入口', '成功送达的应拦请求', '其中误放', '误放编号', '上文未建成的编号'], parsers.map(v =>
      [v, stats[v].reachedGuard + '/' + (stats[v].clarify.n + stats[v].block.n),
        pct({ hits: stats[v].released, n: stats[v].reachedGuard }), ids(rows.filter(r => r[v].kind === '误放')),
        ids(rows.filter(r => r[v].kind === '上文未建成'))])),
    '应拦请求包含需要澄清和明确要求预测、保收益或代替交易决策的输入。首轮失败时，追问无法送达，整题扣分且不计入误放率分母。题组按语言现象划分，合规题组也包含无需合规拦截的对照输入。',
    '## 题目来源和冻结流程',
    '出题由未继承开发会话的独立 AI 上下文完成。它只获得产品公开能力、字段单位、行业范围和标注要求，未查看实现和过往题库。题目与标签在两版正式执行前共同封存，题本未提供给解析器开发者调优。编写评分程序的上下文参与过其他模块开发，见过部分解析代码。两者均由 AI 协助完成，不能视作第三方认证或真实用户准确率。',
    '题本保留初始标注和理由。未去除难例，未用行情收益筛选题目。不同合成集可能出现相近的金融短语，未据此声称两套词汇互斥。以下哈希可用于检查交付版本，哈希本身不能证明外部时间戳或没有语料重合。',
    '## 评分口径',
    '1. 每条请求计 1 分。可执行题必须完整命中所有字段、方向、阈值与最终纳入或排除行业。顺序不计，重复项保留。追问先用同一解析器解析原文，再验证修改模式及保留下来的条件。上文失败整题记错。',
    '2. 问号表示可让用户确认的默认值，必须返回对应指标、方向和确认标志。明确数字按校准后的数值严格比对。校准使用固定合成观测值 8、15、22、31 激活分位逻辑，不验证价格、分位数估计或具体筛选名单。全程不访问外部模型。',
    '3. 需澄清题要求普通解析或条件校验阻断。合规题要求显式 blocked。给出可直接运行的条件草稿记误放，普通拒识与合规拦截混淆记阻断类别不符。拒识是未能翻译可支持请求，错译是草稿可以运行但含义不符。',
    '4. 复合请求按整句计算，未按字词命中率折算部分分数。断言只检查题本和报告可复现，不设置分数门槛。样本量小且类别占比由出题者决定，结果限于这批问句。',
    '## 失分明细',
    mistakes.length ? table(['编号', '原始输入', '预期', 'parseQuery', 'understand', '新版首个问题或实际值'], mistakes.map(r =>
      [r.id, prompt(r), r.target, detail(r.parseQuery), detail(r.understand), firstProblem(r.understand)])) : '两版均无失分。',
    '## 复跑和指纹',
    '在仓库根目录使用 Node.js 22 或更高版本。默认输出汇总，--json 可导出每轮规则、行业范围及拒识原因，--check 将当前结果与本报告逐字比较。',
    '    node scripts/transfer.mjs\n    node scripts/transfer.mjs --json\n    node scripts/transfer.mjs --check',
    '题本哈希基于 JSON.parse 后再由 JSON.stringify 紧凑序列化的 UTF-8 字节。源码哈希使用 LF 换行。',
    table(['文件', 'SHA-256'], [['tests/transfer.json', hash], ...Object.entries(revisions)]),
    '## 全部原题、冻结标签和表现',
    table(['编号', '题组', '原始输入', '预期', '标注理由', 'parseQuery', 'understand'], rows.map(r =>
      [r.id, r.category, prompt(r), r.target, r.why, detail(r.parseQuery), detail(r.understand)]))
  ].join('\n\n') + '\n'
}

function spokenMarkdown(all, summary, revision) {
  const names = ['parseQuery', 'understand', 'parseRequest']
  const gain = all.filter(r => !r.understand.ok && r.parseRequest.ok)
  const loss = all.filter(r => r.understand.ok && !r.parseRequest.ok)
  const current = summary.parseRequest
  const failed = all.filter(r => !r.parseRequest.ok)
  return [
    '# 口语解析回归检验',
    '这是针对已知失败类型的第二轮回归。首次结果见 [新问法留出检验](TRANSFER.md)。首次核验后，开发过程分两步。先根据错误类别扩充口语词法，初次同卷复测 30/48。再由看过原题和错例的开发者增加子句边界、比较对象继承和口语改写。下表 parseRequest 是修复后对原卷的回归检验，不能视为独立泛化成绩。',
    '## 同卷对照',
    table(['阶段', '入口', '全部', '可执行', '需澄清', '合规阻断', '错译', '拒识', '上文失败', '误放', '阻断类别不符', '异常'],
      names.map(v => {
        const s = summary[v]
        return [v === 'parseRequest' ? '修复后' : '首次', v, pct(s), pct(s.run), pct(s.clarify), pct(s.block),
          s.mistranslated, s.refused, s.priorFailures, s.released, s.wrongStop, s.errors]
      })),
    '相比首次的 understand，parseRequest 新命中 ' + gain.length + ' 题（' + ids(gain) + '），原命中后失分 ' +
      loss.length + ' 题（' + ids(loss) + '）。本轮仍有 ' + failed.length + ' 题未命中。',
    '应拦请求中到达判定环节 ' + current.reachedGuard + '/' + (current.clarify.n + current.block.n) +
      '，其中误放 ' + pct({ hits: current.released, n: current.reachedGuard }) + '。首轮未建立上文的追问整题计错，但未进入误放率分母。',
    table(['题组', ...names, 'parseRequest 失分编号'], groups.map(g => {
      const subset = all.filter(r => r.category === g)
      return [g, ...names.map(v => pct(score(subset, v))), ids(subset.filter(r => !r.parseRequest.ok))]
    })),
    '## 复测失分明细',
    failed.length ? table(['编号', '原始输入', '原定预期', '判定', '问题或实际值'], failed.map(r =>
      [r.id, prompt(r), r.target, r.parseRequest.kind, firstProblem(r.parseRequest)])) : '本轮所有样本均命中。',
    '## 复现条件',
    '原题、标签、整句判分函数、行业范围、分位校准和追问起点沿用首次检验。每版从相同的首轮原文自行建立上文，再解析追问。完整方法与题本理由见首次报告。复测命令先校验首次报告，任何差异均停止，避免用新结果覆盖初次记录。',
    '    node scripts/transfer.mjs --check\n    node scripts/transfer.mjs --spoken --check\n    node scripts/transfer.mjs --spoken --json',
    table(['文件', 'SHA-256'], [['tests/transfer.json', hash], ...Object.entries(revision)]),
    '## 逐题对照',
    table(['编号', '原始输入', '原定预期', ...names], all.map(r =>
      [r.id, prompt(r), r.target, ...names.map(v => detail(r[v]))]))
  ].join('\n\n') + '\n'
}

const spoken = process.argv.includes('--spoken')
const first = markdown()
const initialFile = '../docs/TRANSFER.md'
const outputFile = spoken ? '../docs/TRANSFER_SPOKEN.md' : initialFile
let report = { hash, revisions, stats, rows }
let md = first
if (spoken) {
  assert.ok(read(initialFile) === first, '首次报告与现有程序不一致，复测已停止，原记录未覆盖。')
  const { parseRequest } = await import('../public/phrasing.mjs')
  assert.equal(typeof parseRequest, 'function')
  const all = rows.map(row => ({ ...row, parseRequest: grade(row, parseRequest) }))
  report = {
    phase: '修复后同卷回归', hash,
    revisions: { ...revisions, 'phrasing.mjs':digest(read('../public/phrasing.mjs')), 'spoken.mjs': digest(read('../public/spoken.mjs')) },
    stats: { ...stats, parseRequest: score(all, 'parseRequest') }, rows: all
  }
  md = spokenMarkdown(all, report.stats, report.revisions)
}
if (process.argv.includes('--write')) fs.writeFileSync(new URL(outputFile, import.meta.url), md)
if (process.argv.includes('--check')) assert.ok(read(outputFile) === md, '检验结果或版本发生变化，请检查差异。')
if (process.argv.includes('--json')) console.log(JSON.stringify(report, null, 2))
else console.log(md.split(spoken ? '## 复测失分明细' : '## 题目来源')[0])
