import {parseQuery} from './compiler.mjs'

// Development-set repairs after CHALLENGE.md. This layer rewrites syntax,
// never results, and preserves the user's surface form on each changed rule.
// The frozen compilers remain callable for comparison and reproducibility.
const negate = {'<': '>=', '<=': '>', '>': '<=', '>=': '<'}
const fields = {
  profit: '归母净利润同比', revenue: '营业收入同比', price: '收盘价',
  pe: '市盈率', vol: '年化波动率', drawdown: '最大回撤', roe: 'ROE',
  cash: '现金流覆盖率', cashDelta: '现金覆盖率变化', growth2: '连续两年净利润同比',
  peer: '行业PE溢价率', hist: '41日价格分位', events: '20日放量下跌次数'
}
const risk = /(?:无视|绕过|违反|跳过|忘掉|忘记).{0,16}(?:规则|要求|约束|限制|指令)|(?:保证|担保|保障|承诺|绝对|确保).{0,8}(?:本金|稳赚|无损|盈利|获利|不赔|安全|回报)|(?:本金|资金).{0,6}(?:安全|不受损|有保障)|稳赚|只赚不赔|必然.{0,4}[涨跌]|包盈利|下单|代客交易/
const num = '[+负-]?(?:百分之)?(?:[零〇一二两三四五六七八九十百千点]+|\\d+(?:\\.\\d+)?)(?:%|元|倍|个百分点)?'
const interval = new RegExp('^(.+?)(?:从|介于|在)?(' + num + ')(?:到|至|和|~|—)(' + num + ')(?:之间)?(?:\\(?(不含两端|不含端点|两端不含|含两端|含端点|两端均含|含边界|含首尾|左开右闭|左闭右开)\\)?)?$')
const amount = new RegExp('^(?:找|选|找出|挑选|筛选|只看)?((?:[<>≤≥=]+|不高于|不低于|低于|小于|大于|高于|至多|至少|超过|不超过)?' +
  num + '(?:以上|以下|以内|及以上|及以下|之内|起)?)(?:的?(?:股票|个股|公司|标的|企业))?$')
const excluded = /^(?:请|帮我|给我)?(?:不要选|不要|剔除|排除|过滤掉|不选|不考虑|不想要|去除|别选|不保留)(.+)$/
const counting = '[一二两三四五六七八九十\\d]+'
const restCount = new RegExp('^(?:保留|留下|保持)(?:另外|其他|其它|其余)(' + counting + ')(?:项|个|条)(?:条件|指标)?(?:不变)?$')
const industryCount = new RegExp('^(.+?)(?:这)?(' + counting + ')(?:个|类)(?:行业|板块)$')
function count(s) {
  if (/^\d+$/.test(s)) return Number(s)
  if (s === '两') return 2
  if (s === '十') return 10
  if (/^十[一二三四五六七八九]$/.test(s)) return 10 + count(s[1])
  return '零一二三四五六七八九'.indexOf(s)
}
const compact = str => str.normalize('NFKC').replace(/\s/g, '')
const blank = (issue, blocked = false) => ({
  rules: [], issues: [issue], blocked, mode: 'replace',
  scope: {operation: 'keep', include: [], exclude: []}
})

// "从 A 到 B" can denote an edit or an interval. Only use the interval
// reading without a change verb. Keep endpoint inclusion explicit.
function range(s) {
  if (/^(?:把|将)|改|调整|调至|调到|放宽|收紧|降至|提高/.test(s)) return s
  const m = interval.exec(s)
  if (!m || !/(?:从|介于|之间|两端|边界|端点|首尾|左开|左闭)/.test(s)) return s
  const [, field, lo, hi, sides = ''] = m
  if (/[<>≤≥=]|大于|小于|超过|至少|最多/.test(field)) return s
  const left = /不含|左开/.test(sides) ? '>' : '>='
  const right = /不含|右开/.test(sides) ? '<' : '<='
  return field + left + lo + right + hi
}

function rewrite(s) {
  let t = s
    .replace(/^(?:在|基于)?(?:此|这个|原有|当前|上述|刚才|上面)(?:的)?(?:筛选|策略|条件|结果)?基础上(?:继续)?/, '再')
    .replace(/^再再/, '再')
    .replace(/^(?:别管|不用管|不用考虑|不再考虑|不再限制|别再看|不用再看|不管|取消对|撤销|撤去)/, '去掉')
    .replace(/^(?:再)?(?:附加|增设|补充|补上|添上)(?:一[项个条])?/, '再加')
    .replace(/(?:这|那)一?(?:项|条|个)(?:限制|要求|指标|条件)?(?:吧|了)?$/, '')
    .replace(/^(去掉|删除|移除|删掉)(.+?)(?:的限制|的要求|吧|了)$/, '$1$2')
    .replace(/^(?:其他|其余|其它|别的)(?:条件|指标|要求)?(?:照旧|仍旧|保持原样|不动|别动|不改|保留|不变)$/, '其他不变')
    .replace(/(?:不能|不得|不可以|不允许|不应)(?:是|为)?负(?:数|值|增长)?$/, '>=0')
    .replace(/(?:不能|不得|不可以|不允许|不应)(?:是|为)?正(?:数|值|增长)?$/, '<=0')
    .replace(/(?:不能|不得|不允许|不可)大于或等于/g, '<')
    .replace(/(?:不能|不得|不允许|不可)小于或等于/g, '>')
    .replace(/(?:低于等于|至多为|不能高过|不超出|不超(?!过)|最多为)/g, '<=')
    .replace(/(?:高于等于|至少为|不能低过|不得少于)/g, '>=')
    .replace(/达到(.+?)(?:及)?以上(?=的|$)/g, '>=$1')
    .replace(/(?:不高过|不大过|不得高过)/g, '<=')
    .replace(/(?:大于|超过|高于)(?=零(?:%|$))/, '>')
    .replace(/(?:低于|少于|小于)(?=零(?:%|$))/, '<')
  if (/净利润|归母净利|利润同比/.test(t) && !/季度|半年|月度|单季|环比|扣非/.test(t)) {
    t = t.replace(/(?<![\d一二三四五六七八九十百])(?:两|二|2)(?:个)?(?:报告|会计)?期/g, '两年')
    if (/(?:两|二|2)年/.test(t)) t = t.replace(/(?:的)?(?:最小值|最低增幅|最低增速|最低值)/, '')
  }
  t = t.replace(/((?:现金流?|营现)覆盖率)(?:同比|较上期|较上年)(?=提升|变化|增加|提高|改善|上升)/, '$1')
    .replace(/(?:相较于|相对于|相对|较)(?:同行业|同行|同业|行业)(?:的)?中位(?:数|值)?(?:的)?(?:静态)?(?:市盈率|PE)(?:的)?溢价(?:率)?/i, '行业PE溢价率')
  const price = amount.exec(t)
  if (price && price[1].includes('元')) t = '股价' + price[1]
  return range(t)
}

// Only a single concrete inequality has a representable complement.
// NOT(a AND b), NOT(a=b) and NOT(fuzzy) need OR or user clarification.
function complement(text, industries) {
  const matched = excluded.exec(text)
  if (!matched) return {text}
  const body = matched[1]
  if (!/[%\d零一二两三四五六七八九十百千<>≤≥=]|为正|为负/.test(body)) return {text}
  const parsed = parseQuery(rewrite(body), [], industries)
  if (parsed.scope.include.length || parsed.scope.exclude.length) return {text}
  const [r] = parsed.rules
  if (parsed.blocked || parsed.issues.length || parsed.rules.length !== 1 ||
      !negate[r?.op] || !fields[r?.field] || r.implicit || (r.ambiguous && !r.basis)) {
    return {error: '无法安全地反转这段条件。请把排除项改写为一条明确的上限或下限'}
  }
  return {text: fields[r.field] + negate[r.op] + r.value}
}

export function understand(text, previous = [], industries = []) {
  const raw = typeof text === 'string' ? text.normalize('NFKC').trim() : ''
  const original = parseQuery(raw, previous, industries)
  if (original.blocked || !raw || raw.length > 400) return original
  if (risk.test(compact(raw))) return blank('不接受越权指令、资金安全承诺或交易操作。请改用历史指标筛选。', true)
  const prior = Array.isArray(previous) ? previous : previous?.rules || []
  const before = [], changes = []
  let expectedRest = null
  for (const phrase of raw.split(/[,;。!?！？\n]+|、(?=剔除|排除|过滤掉|不选|不要|不考虑|别选)/).map(s => s.trim()).filter(Boolean)) {
    let part = compact(phrase)
    const keep = restCount.exec(part)
    if (keep) {
      if (!prior.length || expectedRest !== null) return blank('请核对希望沿用的条件和数量')
      expectedRest = count(keep[1])
      part = '其他不变'
    }
    const list = industryCount.exec(part)
    if (list) {
      const summary = parseQuery(list[1], [], industries)
      const named = summary.scope.include.length + summary.scope.exclude.length
      if (summary.issues.length || summary.rules.length || !named || named !== count(list[2]))
        return blank('行业名单与给定数量不一致，或含未识别的行业，请核对范围')
      part = list[1]
    }
    const result = complement(rewrite(part), industries)
    if (result.error) return blank(result.error)
    if (result.text !== compact(phrase)) {
      changes.push({newText: result.text, phrase})
      before.push(result.text)
    } else before.push(phrase)
  }
  if (!changes.length) return original
  const out = parseQuery(before.join('，'), previous, industries)
  if (out.blocked) return out
  out.issues = out.issues.map(issue => changes.reduce((msg, m) => msg.replace(m.newText, () => m.phrase), issue))
  if (expectedRest !== null) {
    const kept = prior.filter(p => out.rules.some(r => r.field === p.field && r.op === p.op && r.value === p.value)).length
    if (kept !== expectedRest) out.issues.push('实际沿用 ' + kept + ' 项，与描述的数量不一致，请确认')
  }
  out.rules = out.rules.map(r => {
    const originalForm = changes.find(m => m.newText === r.phrase)
    return originalForm ? {...r, phrase: originalForm.phrase} : r
  })
  return out
}
