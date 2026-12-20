import {parseIntent} from './intent.mjs'

// The original classifier is frozen for reproducible evaluation. This layer
// binds composite financial phrases to documented, typed engine fields.
const defaults = {
  growth2: ['>', 0, '连续正增'],
  cash: ['>=', 100, '营现覆盖'],
  cashDelta: ['>', 0, '覆盖率改善'],
  peer: ['<', 0, '同行中位'],
  hist: ['<=', 50, '近41日'],
  events: ['=', 0, '近20日']
}
const valuation = ['pe', 'peer']
const blankScope = () => ({include: [], exclude: [], operation: 'keep'})
const allIndustries = ['白酒', '家电', '银行', '保险', '电力', '煤炭', '证券', '医药', '有色金属',
  '乳制品', '汽车', '动力电池', '化工', '石油石化', '钢铁', '安防', '显示面板', '地产']
const synonyms = {房地产: '地产', 券商: '证券', 家用电器: '家电', 制药: '医药', 乳业: '乳制品'}
const unique = values => [...new Set(values)]
const intro = /^(?:请|帮我|麻烦|给我|我希望|我想要?|我要|需要|想要?|希望|挑选|筛选出?|找找|找出|选出|看看|找|挑|选|一[些批下只]|优先|那些|要求|符合|条件是|最好是?)+/
const tail = /(?:的?(?:股票|标的|个股|上市公司|公司|企业|A股)|吧|即可|就好|的)$/
function trim(s) {return s.replace(intro, '').replace(tail, '')}
const repeated = /^(?:再|还|另|继续|同时|另外|也|顺便)/
const explicitAdd = /^(?:再|还|另|继续|同时|另外|也|顺便)?(?:增加|加上|加个|加一个|添加|加入|新增|叠加|加(?!权))/
const remove = /^(?:去掉|删除|删掉|移除|取消|不用看|不再看|不看|不考虑|不限制|不要再看|不要看|删)/
const modify = /(?:改为|改成|改到|调为|调到|调至|调整到|调整为|放宽|收紧|降低到|提高到|设置为|设为|换为|换成|替换成)/
const removeSuffix = /(?:去掉|删除|删掉|移除|取消)$/
const keepRest = /^(?:其余|其他|其它)(?:条件|指标|要求)?(?:保持)?不变$/
const change = s => explicitAdd.test(s) || remove.test(s) || removeSuffix.test(s) || modify.test(s) || keepRest.test(s)

function scopeReader(industries, scope) {
  const actual = new Set(Array.from(industries || [], i => typeof i === 'string' ? i : i?.industry)
    .filter(x => typeof x === 'string' && x.length > 0))
  const names = unique([...actual, ...allIndustries, ...Object.keys(synonyms)]).sort((a, b) => b.length - a.length)
  const realName = name => actual.has(name) ? name :
    (name === '地产' && actual.has('房地产') ? '房地产' : synonyms[name] || name)
  // Industry names come from data. Match literal prefixes, not dynamic regex.
  const clear = /^(?:恢复(?:默认|原来|全部|所有|初始)?(?:样本|股票池|行业范围|行业|范围|全范围)|(?:行业|范围|行业范围)?不限(?:制)?(?:行业|范围)?|全(?:部|部样本)?行业|所有行业|(?:移除|清空|取消|去掉|解除)(?:全部)?(?:行业|范围)(?:限制|筛选|条件|过滤|限定)?)$/
  const exclude = /^(?:排除掉?|剔除|不要|不选|不看|去掉|不含|不包括|不考虑|过滤掉|排掉|除了?)/
  const only = /^(?:只看|只选|只保留|仅限于?|仅看|只要|限定(?:为|在)?|限定范围为|范围(?:改为|改成|设为|限定为)|行业(?:改为|改成|设为|限定为)|改看)/
  let additive = false
  function read(raw) {
    let s = trim(raw).replace(/^(?:把|将)/, '').replace(/(?:即可|吧)$/, '')
    if (clear.test(s)) {
      Object.assign(scope, blankScope(), {operation: 'clear'})
      additive = false
      return ''
    }
    const more = repeated.test(s) || explicitAdd.test(s) || /^(?:扩大到|加入|纳入|包括)/.test(s)
    s = s.replace(repeated, '')
    const negative = exclude.test(s)
    const specified = negative || only.test(s) || more
    s = s.replace(exclude, '').replace(only, '').replace(explicitAdd, '').replace(/^(?:范围内|扩大到|纳入|包括|在|从)/, '')
    const list = []
    while (s.length) {
      const name = names.find(n => s.startsWith(n))
      if (!name) break
      list.push(realName(name))
      s = s.slice(name.length).replace(/^(?:行业|板块|类股|股(?!价)|类|个股|业(?!绩))/, '')
      const rest = s.replace(/^(?:以及|或者|和|与|及|或|还有|\/|\+|、)/, '')
      if (rest === s || !names.some(n => rest.startsWith(n))) break
      s = rest
    }
    if (!list.length) return raw
    const neg = negative || /^(?:以外|之外|除外|排除|也?不要|不看)/.test(s)
    const marker = /^(?:以外|之外|除外|排除掉?|也?不要|不看|当中|里面|之中|范围内|中|里|的)/.test(s)
    if (!specified && !marker && s && !/^(?:且|和|并且|同时|还要|与|、)/.test(s)) return raw
    const remaining = s.replace(/^(?:以外|之外|除外|外|排除掉?|也?不要|不看|当中|里面|之中|范围内|中|里|的)/, '')
      .replace(/^(?:的|且|同时|并且|还要|、)/, '')
    if (scope.operation === 'keep') scope.operation = more ? 'add' : 'replace'
    if (scope.operation === 'clear') scope.operation = 'replace'
    additive ||= more
    const where = neg ? 'exclude' : 'include'
    scope[where] = unique([...scope[where], ...list])
    return remaining
  }
  return {read, adds: () => additive}
}

const cmp = '(?:大于等于|小于等于|大于或等于|小于或等于|高于或等于|低于或等于|不低于|不小于|不超过|不高于|不大于|不少于|至少|至多|最多|大于|高于|超过|低于|小于|少于|等于|>=|<=|≥|≤|>|<|=)'
const positive = /^(?:大于|高于|超过|>)$/
const negative = /^(?:小于|低于|少于|<)$/
function opFor(word) {
  if (positive.test(word)) return '>'
  if (negative.test(word)) return '<'
  if (/^(?:至少|不低于|不小于|不少于|大于等于|大于或等于|高于或等于|>=|≥)$/.test(word)) return '>='
  if (/^(?:至多|最多|不超过|不高于|不大于|小于等于|小于或等于|低于或等于|<=|≤)$/.test(word)) return '<='
  return '='
}
const ratio = /(?:经营活动产生的?|经营性?|营运)?现金(?:净流量|流量净额|流净额|流量|流|(?=覆盖))|营现/
const profit = /(?:归属于上市公司股东的|归母)?(?:净利润|净利|利润)/
const industryPE = /(?:样本)?(?:同行业|同业|行业|同行)(?:样本)?(?:的)?(?:静态)?(?:PE|估值|市盈率)?(?:的)?(?:中位数|中位值|中位)/
const valName = /(?:静态)?(?:市盈率|估值|PE)/
const growthPeriod = /(?<![\d一二三四五六七八九十百])(?:最近|连续|过去|近|这)?(?:两|二|2)(?:个)?(?:年度|年)/
const month = /(?<![\d一二三四五六七八九十百])(?:(?:过去|最近|近)?(?:[一1]个月|(?:20|二十)(?:个)?(?:交易日|日|天))|(?:过去|最近|近)[一1]月)/
const histWindow = /(?<![\d一二三四五六七八九十百])(?:过去|最近|近)?(?:41|四十一)(?:个)?(?:交易日|日|天)/
const unavailable = /行业均值|平均市盈率|行业平均|滚动|TTM|动态|预测|扣非|自由现金|经营性?现金流入量|净利润率|股息|市净率|PB|实时|最新|今年|去年|全市场|环比|季度|年报披露后/
const period = /(?:上|本|这|下|前|后|半|两|过去|近|最近|[一二三四五六七八九十百\d])(?:个)?(?:年|月|天|日|周|季度|交易日)/
const coreDrawdown = /^(?:股价)?(?:从|自)?(?:高位|高点|峰值|最高点)(?:的)?(?:回落|下跌|跌下来|回撤)(?:的)?(?:幅度|幅)?(?:较|很|比较|要)?(?:小|小些|低|浅|少|不大|不深|别太多|别太深)(?:的?有哪些)?$/

// Reuse the base compiler for numbers only. The placeholder field never
// enters the output. Ratio multiples are converted to percentage points.
function numbers(expr, field) {
  const count = field === 'events'
  const multiple = expr.includes('倍')
  if (multiple && (field !== 'cash' || expr.includes('%'))) return null
  if (count && /%|倍|元|个点|百分/.test(expr)) return null
  if (!count && /次|元/.test(expr)) return null
  const normalized = expr.replace(/(?:个)?百分点/g, '%').replace(/次|倍/g, '')
    .replace(/^(?:为|是|达到的?)?$/, '').replace(/^(?:至|到)(?=[\d一二三四五六七八九十])/, '')
  if (!normalized || /[A-Z]|收入|净利|净资|波动|回撤|股价|估值|行业|ROE/i.test(normalized)) return null
  const data = parseIntent('ROE' + normalized)
  if (data.issues.length || !data.rules.length || data.rules.some(r => r.field !== 'roe' || r.implicit)) return null
  if (count && data.rules.some(r => !Number.isInteger(r.value) || r.value < 0)) return null
  return data.rules.map(r => ({
    op: r.ambiguous ? (count ? '=' : defaults[field][0].includes('<') ? '<=' : '>=') : r.op,
    value: multiple ? Number((r.value * 100).toFixed(10)) : r.value
  }))
}

function advanced(raw) {
  const phrase = raw
  let s = trim(raw.toUpperCase().replace(/\s/g, '')).replace(/^(?:把|将)/, '').replace(explicitAdd, '')
    .replace(/^(?:再|也|并|还|要)/, '')
  const rule = (field, op = defaults[field][0], value = defaults[field][1], basis = defaults[field][2]) =>
    ({field, op, value, basis, ambiguous: true, phrase})
  const explain = msg => ({error: '“' + raw.slice(0, 36) + '”' + msg})
  const numeric = (expr, field) => {
    const parsed = numbers(expr, field)
    if (!parsed) return explain('请明确比较方向、数字与单位，不支持的口径不会自动替换')
    return {rules: parsed.map(({op, value}) => rule(field, op, value))}
  }
  if (coreDrawdown.test(s))
    return {rules: [{field: 'drawdown', op: '<=', value: 10, ambiguous: true, implicit: true, phrase}]}
  if (/^(?:我喜欢|我想要|希望)?价格波动(?:小|低|较小|不大|平稳)$/.test(s))
    return {rules: [{field: 'vol', op: '<=', value: 30, ambiguous: true, implicit: true, phrase}]}
  if (/^(?:归母)?净利润(?:为正|为负|大于零|小于零|[<>]=?0)$/.test(s))
    return explain('净利润金额与净利润同比不同。请明确是否要筛选“净利润同比正增长”')
  const relevant = /现金|营现|盈利质量|利润质量|放量|(?:同行|行业|同业)|分位|历史|(?:连续|近|两|二|2)年|连增|增长.*年|(?:两|二|2)个年度/.test(s) || histWindow.test(s)
  const editing = modify.test(s)
  if (remove.test(s) || removeSuffix.test(s)) {
    const key = s.replace(remove, '').replace(removeSuffix, '').replace(/(?:这个|这项|这条|的|条件|限制|要求|筛选|指标)/g, '')
    if (/^(?:估值|估值相关)$/.test(key)) return {drop: valuation}
    if (/^(?:现金流|经营现金流|现金流覆盖率|营现覆盖|现金覆盖率|现金流充裕)$/.test(key)) return {drop: ['cash']}
    if (/^(?:现金流相关|所有现金流)$/.test(key)) return {drop: ['cash', 'cashDelta']}
    if (/^(?:盈利质量|盈利质量改善|利润质量)$/.test(key)) return {drop: ['cashDelta'], quality: true}
    if (/^(?:现金覆盖率变化|现金流改善|现金覆盖率改善|现金覆盖改善|现金流覆盖率提升)$/.test(key)) return {drop: ['cashDelta']}
    if (/^(?:放量下跌|放量下跌次数|放量跌|量价)$/.test(key)) return {drop: ['events']}
    if (/^(?:行业估值|行业中位数|同行中位数?|同行估值|行业市盈率|同行溢价|行业溢价)$/.test(key)) return {drop: ['peer']}
    if (/^(?:近?41日)?(?:历史)?(?:股价|价格|收盘价)?分位数?$/.test(key)) return {drop: ['hist']}
    if (/^(?:连续两年增长|两年增长|利润连续增长|两年净利润增长|连续增长|两年利润增长)$/.test(key)) return {drop: ['growth2']}
    return relevant ? explain('请明确要移除的指标，无法安全判断删除范围') : null
  }
  if (!relevant) return null
  if (unavailable.test(s)) return explain('含未提供的口径，请确认数据来源和可用时点')
  const result = compile()
  if (result?.rules?.some(r => valuation.includes(r.field)) && editing) result.switchValue = true
  return result

  function compile() {
    s = s.replace(/条件(?=改|换|调|设)/g, '').replace(/^(?:估值|PE|市盈率)(?:条件)?(?:改成|改为|换成|换为|调整为)(?=(?:市盈率|PE|估值))/, '')
      .replace(modify, '').replace(/(?:的)?(?:上限|下限)(?=[\d一二三四五六七八九十])/g, m => m.includes('上') ? '<=' : '>=')
    if (/放量/.test(s)) {
      let t = s.replace(month, '').replace(/^(?:的|内)/, '').replace(/(?:的)?(?:明显|显著)的?/g, '')
      if (period.test(t)) return explain('放量下跌仅覆盖近 20 个交易日')
      if (/^(?:(?:没有|未|无|没|不|避免|不要|排除|从未)(?:出现过?|发生过?|有过?)?|零)(?:放量下跌|放量跌)$/.test(t))
        return {rules: [rule('events')]}
      t = t.replace(/^(?:出现过?|发生过?)?(?:放量下跌|放量跌)(?:的)?(?:次数|天数)?/, '')
      if (!t || /放量/.test(t)) return explain('请说明允许的放量下跌次数，如“近20日放量下跌不超过1次”')
      return numeric(t, 'events')
    }
    if (/盈利质量|利润质量/.test(s)) {
      const t = s.replace(growthPeriod, '').replace(/(?:持续|连续|逐年|均|都|在)/g, '')
      if (!/^(?:盈利质量|利润质量)(?:有所)?(?:改善|提升|提高|好转|变好)$/.test(t))
        return explain('盈利质量可用相邻两期的营现覆盖率变化近似，请明确年份与口径')
      return {rules: [rule('cashDelta', '>', 0, '盈利质量代理'), rule('growth2', '>', 0, '盈利质量代理')]}
    }
    if (ratio.test(s)) {
      const t = s.replace(ratio, '@').replace(profit, '#').replace(/的/g, '')
      if (period.test(t)) return explain('仅支持年度营现覆盖率与相邻两期的覆盖率变化')
      if (/^@(?:较为|相对|很|比较|要)?(?:充足|充裕|充沛|健康|良好|好|强劲|富余|宽裕|充分)$/.test(t) ||
          /^@(?:能|可以|足以|能够|完全|足够|至少)*(?:覆盖|覆盖住)#?$/.test(t))
        return {rules: [rule('cash')]}
      if (/^@(?:覆盖率|覆盖比|覆盖|比率)?(?:持续)?(?:改善|提高|提升|上升|增长)$/.test(t))
        return {rules: [rule('cashDelta')]}
      const delta = t.match(/^@(?:覆盖率|覆盖比|覆盖|比率)?(?:变化|变化量|差值|增加|提升|改善|提高|上升)(.+)$/)
      if (delta) {
        if (/%|百分之/.test(delta[1])) return explain('覆盖率变化以百分点计，请用“提升至少5个百分点”等表述')
        return numeric(delta[1], 'cashDelta')
      }
      const vs = new RegExp('^@(' + cmp + ')#$').exec(t)
      if (vs) return {rules: [rule('cash', opFor(vs[1]), 100)]}
      const f = t.match(/^@(?:(?:\/|比|占|是|为|覆盖)#(?:比率|比例)?|(?:覆盖率|覆盖比例|覆盖比|比率|覆盖))(.+)$/)
      if (f) return numeric(f[1], 'cash')
      const factor = t.match(/^@(.+)#(.+倍(?:以上|以下)?)$/)
      if (factor && new RegExp('^' + cmp + '$').test(factor[1])) return numeric(factor[1] + factor[2], 'cash')
      return explain('仅支持经营现金流净额与归母净利的比率及其变化，不能替代其他现金流指标')
    }
    if (/同行|行业|同业/.test(s)) {
      const norm = s.replace(industryPE, '#').replace(valName, '@').replace(/的/g, '').replace('@要比', '@比')
      if (/^(?:@)?#(?:以下|之下|更低)$/.test(norm)) return {rules: [rule('peer')]}
      const peer = new RegExp('^@(?:要)?(' + cmp + ')#(.*)$').exec(norm)
      if (peer) {
        const op = opFor(peer[1])
        if (!peer[2]) return {rules: [rule('peer', op)]}
        if (/中位(?:数|值)?的/.test(s) && /^\d+(?:\.\d+)?%$/.test(peer[2]))
          return {rules: [rule('peer', op, Number((parseFloat(peer[2]) - 100).toFixed(8)))]}
        if (/^\d+(?:\.\d+)?%$/.test(peer[2]) && (op === '<' || op === '>'))
          return {rules: [rule('peer', op, (op === '<' ? -1 : 1) * parseFloat(peer[2]))]}
      }
      const spread = /^@(?:比|较|相对)#(低|高)(\d+(?:\.\d+)?%)?$/.exec(norm)
      if (spread) {
        if (!spread[2]) return {rules: [rule('peer', spread[1] === '低' ? '<' : '>')]}
        return {rules: [rule('peer', spread[1] === '低' ? '<=' : '>=', parseFloat(spread[2]) * (spread[1] === '低' ? -1 : 1))]}
      }
      const premium = /^(?:@(?:相对|较)?(?:同行|行业|同业)|(?:同行|行业|同业)@?)溢价(?:率)?(.+)$/.exec(norm)
      if (premium) return numeric(premium[1], 'peer')
      return explain('只支持样本同行静态市盈率中位数，如“市盈率低于行业中位数”')
    }
    if (/分位|历史/.test(s) || histWindow.test(s)) {
      if (valName.test(s)) return explain('仅提供近 41 个交易日的收盘价分位，无法替代历史市盈率或估值分位')
      const t = s.replace(histWindow, '').replace(/(?:股价|收盘价|价格)/, '@').replace(/历史|处于|处在|位于|的|在/g, '')
      if (period.test(t)) return explain('价格分位仅覆盖近 41 个交易日')
      if (!t.includes('@')) return explain('请明示价格分位，例如“41日股价分位低于30%”')
      if (/^@(?:百分位|分位数?|中位数?)?(?:偏低|较低|低位|低|以下|之下|下方|下半区)$/.test(t))
        return {rules: [rule('hist')]}
      if (!/分位/.test(s)) return explain('请明确价格分位值，如“股价分位不高于30%”')
      return numeric(t.replace('@', '').replace(/百分位数?|分位数?/, ''), 'hist')
    }
    if (growthPeriod.test(s) || /连增|连续增长/.test(s)) {
      const t = s.replace(growthPeriod, '').replace(profit, '@').replace(/逐年|连续|持续|均|都|每年|每期|在|维持/g, '')
        .replace(/(?:同比)?(?:增长率|正增长|增长|连增|增速|上升|提升|改善|为正)/, '')
      if (!growthPeriod.test(s) || !t.includes('@') || period.test(t))
        return explain('仅支持最近两个年度归母净利润同比均增长，不能推断其他周期')
      if (t === '@' && /增长|连增|上升|提升|改善|同比为正/.test(s)) return {rules: [rule('growth2')]}
      return numeric(t.replace('@', '').replace('同比', ''), 'growth2')
    }
    return explain('目前无法把整段要求转换成可核验的字段')
  }
}

export function parseQuery(text, previous = [], industries = []) {
  const prior = Array.isArray(previous) ? previous : Array.isArray(previous?.rules) ? previous.rules : []
  const scope = blankScope()
  const input = typeof text === 'string' ? text.normalize('NFKC').trim() : ''
  const base = parseIntent(input, prior)
  if (!input || input.length > 400 || base.blocked) return {...base, scope}
  const scopeParser = scopeReader(industries, scope)
  const fragments = input.replace(/(?<=[\u4e00-\u9fff\d%])(?=排除|剔除|不要(?:银行|地产|房地产))(?<!并|且|再|和|也|另|要|请)/g, ',')
    .split(/[,;。!?！？\n]+/).map(t => t.trim()).filter(Boolean)
  const clauses = []
  for (const fragment of fragments) {
    const original = fragment.replace(/\s+/g, '')
    const part = scopeParser.read(original)
    if (!part) continue
    const use = part === original ? fragment : part
    for (const item of use.split(/、|并且|而且|同时|还要|以及|且|&&|\bAND\b|(?:并|和)(?=排除|剔除|不要|走势|盈利|估值|市盈率|经营|现金|放量|净利|PE|营收)/i).map(t => t.trim()).filter(Boolean)) {
      const compact = item.replace(/\s/g, '')
      const rest = compact === original ? compact : scopeParser.read(compact)
      if (rest) clauses.push(rest === compact ? item : rest)
    }
  }
  const issues = []
  if (scope.include.some(x => scope.exclude.includes(x))) issues.push('同一行业不能同时纳入和排除，请调整行业范围')
  if (clauses.some(c => /或(?!等于)|任选|二选一|\|\||\bOR\b/i.test(c))) issues.push('条件间仅支持同时满足。请将“或”拆成两个独立策略')
  if (clauses.length > 20) issues.push('一次最多解析 20 个条件')
  if (issues.length) return {rules: [], issues, blocked: false, mode: 'replace', scope}
  const legacy = [], added = []
  let editing = clauses.some(s => change(trim(s.replace(/\s/g, '')))) || scopeParser.adds()
  if (!clauses.length && scope.operation !== 'keep') {
    editing = true
    if (!scope.include.length && scope.exclude.length) scope.operation = 'add'
  }
  for (const clause of clauses) {
    if (keepRest.test(clause)) continue
    const parsed = advanced(clause)
    if (!parsed) legacy.push(clause)
    else if (parsed.error) issues.push(parsed.error)
    else added.push({...parsed, phrase: clause, additive: explicitAdd.test(clause)})
  }
  const backToPE = /(?:把|将)?估值(?:条件)?(?:改为|改成|换为|换成)/.test(input) &&
    legacy.some(c => /估值/.test(c) && modify.test(c)) && base.rules.some(r => r.field === 'pe')
  if (!added.length && !issues.length && scope.operation === 'keep' && !backToPE) return {...base, scope}
  const historic = legacy.length ? parseIntent(legacy.join('，'), prior) : null
  if (historic?.blocked) return {...historic, scope: blankScope()}
  if (historic) issues.push(...historic.issues)
  editing ||= historic?.mode === 'edit'
  let rules = historic?.mode === 'edit' ? historic.rules : editing ? prior.map(r => ({...r})) : []
  if (backToPE && historic?.mode === 'edit') rules = rules.filter(r => r.field !== 'peer')
  const originals = new Set(rules)
  const discard = fn => {rules = rules.filter(r => !originals.has(r) || !fn(r))}
  if (historic?.mode === 'replace') {
    if (editing) discard(r => historic.rules.some(n => r.field === n.field &&
      (n.op === '=' || r.op === '=' || r.op[0] === n.op[0])))
    rules.push(...historic.rules)
  }
  for (const item of added) {
    if (item.drop) {
      const n = rules.length
      discard(r => item.drop.includes(r.field) || (item.quality && r.field === 'growth2' && /盈利质量|利润质量/.test(r.phrase)))
      if (rules.length === n) issues.push('“' + item.phrase + '”未找到对应的原条件')
      continue
    }
    if (editing && !item.additive) {
      if (item.switchValue) discard(r => valuation.includes(r.field))
      else discard(r => item.rules.some(n => r.field === n.field &&
        (n.op === '=' || r.op === '=' || r.op[0] === n.op[0])))
    }
    for (const r of item.rules) {
      if (!rules.some(x => x.field === r.field && x.op === r.op && x.value === r.value)) rules.push(r)
    }
  }
  if (!rules.length && !issues.length && scope.operation === 'keep') issues.push('请至少保留一项条件')
  if (!editing) rules.sort((a, b) => input.indexOf(a.phrase) - input.indexOf(b.phrase))
  return {rules, issues, blocked: false, mode: editing ? 'edit' : 'replace', scope}
}
