import {understand} from './refine.mjs'

// Only the existing compiler may produce rules. This adapter consumes
// conversational syntax, keeping unsupported qualifiers in the input.
const flat = s => s.normalize('NFKC').replace(/\s+/g, '')
const stop = (message, blocked = false) => ({
  rules: [], issues: [message], mode: 'replace', blocked,
  scope: {operation: 'keep', include: [], exclude: []}
})
const intro = /^(?:那个|就是想|麻烦您?|劳驾|拜托|请问|请你?|我这边|我个人|咱们|咱|帮忙|帮我|替我|给我|给咱|可不可以|能不能|能否|可以帮|能帮|我想要?|我希望|我只想|我需要|我打算|我想让你|想要?|希望|最好是?|我比较喜欢|我比较偏好|我偏好|我比较看重|对我来说|从(?:这些|这个|现有|当前|这批)?样本(?:里|中)|你帮我|先帮我|你先|你能|帮着|帮我把|也得|还得|还要|另外还要|另外|然后|并且|同时|而且|顺便|再来|要求是|条件是|条件为|有没有|有哪些|筛出来|筛选出?|筛一筛|筛一下|筛点|筛些|找一下|找一找|找找|找出|找点|找些|挑出来|挑选|挑一挑|挑些|选一下|找|挑|选|筛|点儿|一些|几个|几只|那些|那种|这种|有没)/
const outro = /(?:就好了|就行了?|就可以了?|就够了?|即可|可以吗|行不行|好不好|行吗|好了|可以不|成不成|有没有|有哪些|给我看看|的那种|的那类|呢|嘛|啦|呗|吧|哈|啊|呀|哦|嘛|吗|喔|谢谢你?|就好)$/
const lead = /^(?:嗯+|呃+|诶|哦|你好|您好|喂|那|好的?|对了|麻烦了|可以的话|有空的话|谢谢了?|拜托了|谢啦|帮忙看看|我说一下|给我看看|最好满足以下条件)$/
function clean(s) {
  s = s.replace(/^(?:我就想|我主要想|先麻烦你|能否请你|麻烦你啊?|麻烦您|请你帮我|我这回想|最好帮我|能帮忙|能帮我|我想请你|可否)/, '')
    .replace(/^(?:先把|先将)/, '把')
  for (let i = 0; i < 12; i++) {
    const next = s.replace(intro, '').replace(outro, '')
    if (next === s) break
    s = next
  }
  return s.replace(/^(?:只想看|就看|单看|只挑)/, '只看')
    .replace(/(?:的|这类|这一类|这类的|之类的)(?:上市公司|企业|公司|标的|股票|个股|票|股)$/, '')
    .replace(/^(?:偏好|看重|倾向于|尽量是|最好能)/, '')
}

function names(s) {
  return s
    .replace(/归属于(?:上市公司|母公司|公司)股东的?(?:净利润|净利)/g, '归母净利润')
    .replace(/(?:归母|归属母公司)净利(?!润)|归母利润/g, '归母净利润')
    .replace(/(?:营业收入|营收|净利润)的?(?:同比)?(?:增长速度|增长幅度|增长百分比)/g, m =>
      (m.startsWith('净') ? '净利润' : '营收') + '同比')
    .replace(/(?:按年|同比的|同比的?增长率|同比的?增幅|同比的?增速)/g, '同比')
    .replace(/(?:加权平均|加权)?(?:净资产收益率|净资产回报率|股东权益报酬率|股东权益收益率)(?:\(ROE\)|ROE)?/gi, 'ROE')
    .replace(/ROE\((?:加权)?净资产收益率\)|ROE\(ROE\)/gi, 'ROE')
    .replace(/(?:静态)?P\/E/gi, 'PE')
    .replace(/市盈率\(静态\)|市盈率\(PE\)|PE\(静态\)|PE\(市盈率\)|静态PE|PE值/gi, '市盈率')
    .replace(/(?:经营活动产生的|经营活动的?|经营性?)现金(?:流量净额|净流量|流净额)/g, '经营现金流净额')
    .replace(/净现比|经营现金流量覆盖率|营现覆盖比率/g, '经营现金流覆盖率')
    .replace(/每股收盘(?:价格|价)|收市(?:价格|价)|收盘价格/g, '收盘价')
    .replace(/(?:股价|价格)(?:的)?(?:年化)?波动率/g, '波动率')
    .replace(/(?:最大的?回撤)(?:幅度|比例|率)?/g, '最大回撤')
    .replace(/(?:过去|最近|近)(?:二十|20)(?:个)?(?:交易日|交易天|交易日内|日|天)(?:里|之内|内|的)?/g, '近20日')
    .replace(/(?:近|最近|过去)(?:两|二|2)(?:个)?(?:完整)?(?:财年|会计年度|年报期)/g, '近两年')
    .replace(/(市盈率|PE|ROE|营收|收入|净利润|波动率|收盘价|股价|回撤|覆盖率|增速|同比|估值)(?:这个指标|这一指标|这项指标|这一块|这块|这方面|方面|这项|这一条|这条|的话|呢|嘛|啊|哈)/gi, '$1')
}

function values(s) {
  return s.replace(/(?:人民币)?([零〇一二两三四五六七八九十百千点\d.]+)(?:块钱|块|元钱|元人民币)/g, '$1元')
    .replace(/(?<![零〇一二两三四五六七八九十百千点.\d])([一二两三四五六七八九十\d])成(半|[一二三四五六七八九\d])?(?!长|本|交|分)/g, (_, a, b) => {
      const digit = x => /\d/.test(x) ? Number(x) : '零一二三四五六七八九十'.indexOf(x.replace('两', '二'))
      return String(10 * digit(a) + (b === '半' ? 5 : b ? digit(b) : 0)) + '%'
    })
    .replace(/([一二两三四五六七八九十\d]+)个(?:百分)?点(?!几)/g, '$1个百分点')
    .replace(/(?:不能|不要|别|不许|不得|不可以|不能够)(?:再|比)?(?:高过|超出|超过|大过|高于|大于|超)(?!或等于|等于)/g, '<=')
    .replace(/(?:不能|不要|别|不许|不得|不可以)(?:再)?(?:小于|低于|少于|跌破|低过)(?!或等于|等于)/g, '>=')
    .replace(/最多(?:只能|能|只|也就|到|为)?|至多(?:只能|能|到|为)?|顶多(?:能|到|为)?|上限(?:控制|卡|放|定)在|封顶(?:在|为)?(?=[\d一二三四五六七八九十百])/g, '<=')
    .replace(/起码(?:得有|要有|得|要|有)?|至少(?:得有|要有|也得|得|要|有)?|最少(?:得有|要有|得|要|有)?|下限(?:控制|卡|放|定)在/g, '>=')
    .replace(/(?<!不)(?:高过|大过|超出|多过|得超过|要超过)/g, '>')
    .replace(/(?<!不)(?:低过|小过|要低于|得低于)/g, '<')
    .replace(/(?<=[%元倍一二两三四五六七八九十\d])(?:封顶|为上限|以内就好|以下含本数)$/, '以下')
    .replace(/(?<=[%元倍一二两三四五六七八九十\d])(?:打底|起步|为下限|以上含本数)$/, '以上')
    .replace(/([>=<≤≥])(?:有|到|为|在|是|达到)(?=[百分之一二三四五六七八九十\d])/g, '$1')
    .replace(/(同比|PE|市盈率|ROE|回撤|增速|波动率|收盘价|股价|覆盖率|估值)(?:最好是?|我希望|希望|要求|要|得|能|应该|给我|请|的)(?=[<>≤≥=不小大高低至少])/gi, '$1')
    .replace(/(同比|增速)(?:别|不能|不要|不许|不得)(?:是|为)?(?:负数|负值|下降|下滑|负增长|负)$/, '$1>=0')
}

function edits(s) {
  if (/^(?:其他|其余|其它|剩下的?)(?:部分|要求|指标|条件)?(?:都|先|暂时)?(?:不动|不要动|别变|别改|照旧|保持原样|保留|不变|不改)$/.test(s))
    return '其他不变'
  return s.replace(/^(?:原有|原来|当前|上面|刚才|之前)(?:的|那些|这些)?(?:条件|要求|筛选)?(?:都)?(?:不动|不变|保留)$/, '其他不变')
    .replace(/^(?:再|另外)?(?:帮我|给我)?(?:多加|补充|再加|加上|加|附加|增加|新增|多设|顺带加)(?:一[条个项道])?(?:条件|限制|要求)?(?!(?:权|速))/, '再加')
    .replace(/^(?:把|将)?(.+?)(?:这(?:一)?[条项个]|那(?:一)?[条项个])?(?:限制|要求|条件|筛选)?(?:先|暂时|给我|就)?(?:删了|删掉|删除|拿掉|撤掉|去掉|取消掉|取消|去除|不看了|不要了|不用了|不用管了|不限制了|别管了|别看了|不用考虑了)$/, '去掉$1')
    .replace(/^(?:先|暂时|现在)?(?:不再看|不再要求|别看|不用看|不用考虑|先不考虑|撤下|拿掉|取消掉|删去|不想看|去掉对|取消对)/, '去掉')
    .replace(/^(?:把|将)?(.+?)(?:的)?(?:这一项|这条|这项|这个条件|这个限制|这一条|的限制|条件|限制)?(?:给我|帮我|先|再)?(?:改一下到|调整成|调整至|修改成|改一下为|放松至|放松到|改到|设成|变成|换成|压到|放到|卡在|提到|降为|改成|调成|收紧到|放宽到|调到)/, '把$1改成')
}

function industry(s, list) {
  const pool = new Set([...list, '家电', '白酒', '银行', '地产', '房地产', '券商', '保险', '医药', '汽车', '证券'])
  const looksLikeSectors = names => names.split(/、|和|及|与|还有|以及|或者|或/).every(x =>
    pool.has(x.replace(/(?:板块|行业|股|类股|类|板块的|行业的)$/, '')))
  if (/^(?:把|将)?(?:行业|行业范围|板块|范围)(?:条件|限制|筛选)?(?:先|都)?(?:放开|恢复|清空|取消|去掉|不限制|不再限制|不限|别限制|别管了|不限定)(?:了)?$/.test(s) ||
      /^(?:恢复|切回|回到|换回|改回|放开)(?:所有|全部|原来|整个|默认)?(?:的)?(?:行业|样本|股票池|行业范围|范围)$/.test(s))
    return '恢复范围'
  const stripped = s.replace(/^(?:把|将|在|从|行业上|行业方面|行业范围|行业里|范围上)/, '')
  const patterns = [
    [/^(.+?)(?:这几个行业|这几类|这些|的|股)?(?:全部|统统|一律|都|也|先)?(?:不考虑|不要了?|拿掉|剔除掉?|排除掉?|过滤掉|去掉|别选|不看了?|不要选|不选|不包括|踢掉|先跳过|跳过)$/, '排除'],
    [/^(.+?)(?:也|再|都|一并)?(?:加进去|加进来|算上|加上|包括进来|纳入|纳进来|加入范围|放进来)$/, '再加'],
    [/^(?:仅从|只从|只在|仅在|只限于?|只保留|只留|限定在|聚焦|局限在|只考虑|就要|就看|只看)(.+?)(?:中|里|里面|范围内)?(?:挑选?|筛选?|找|选)?$/, '只看'],
    [/^(?:别碰|不要选|别看|先不看|不考虑|不想看|不要|不含|跳过|剔除掉?|排除掉?|过滤掉|去除|刨掉|踢掉)(.+)$/, '排除']
  ]
  for (const [pattern, action] of patterns) {
    const match = stripped.match(pattern)
    if (match && looksLikeSectors(match[1])) return action + match[1].replaceAll('还有', '和')
  }
  return s
}

// d = (median - PE) / median, but the engine expects premium = -d.
// Multiplying by -1 reverses the order and preserves closed endpoints.
function discount(s) {
  if (!/同行|同业|行业/.test(s) || /平均|均值|动态|TTM|市净率|历史|预期|分位/.test(s)) return s
  let economic = s.replace(/静态|的/g, '').replace(/(?:市盈率|PE|估值)/gi, '@')
    .replace(/(?:同行业|同行|行业|同业)(?:@)?(?:中位数|中位值|中位)/, '#')
  let match = /^(?:@)?(?:相对|相较|相比|较|比|对)?#(?:@)?(?:折价率?|折让率?)(.+)$/.exec(economic)
  if (!match) match = /^@(?:比|较|相对)#(?:要)?(?:便宜|低)(.+)$/.exec(economic)
  if (!match) {
    const alt = /^@([≥≤<>]=?)(?:比|较)#(?:低|便宜)(.+)$/.exec(economic)
    if (alt) match = [alt[0], alt[1] + alt[2]]
  }
  if (!match) return s
  const result = understand('ROE' + match[1])
  const [r] = result.rules
  if (result.blocked || result.issues.length || result.rules.length !== 1 || r.implicit || r.field !== 'roe' ||
      r.value < 0 || r.value > 100) return s
  const op = r.ambiguous ? '<=' : ({'<': '>', '<=': '>=', '>': '<', '>=': '<=', '=': '='})[r.op]
  return '行业PE溢价率' + op + (-r.value) + '%'
}

function canonical(s, sectors) {
  let t = clean(flat(s))
  const range = industry(t, sectors)
  if (range !== t) return range
  t = values(names(t))
  const postfix = /^(?:把|将)?(.+?)(?:的(?:公司|股票|票|个股)?|那种)?(?:都|也|一律|全部|统统|先)?(?:不要|别选|不选|别要|剔除掉?|排除掉?|过滤掉|不要选|不要了|不考虑)$/.exec(t)
  if (postfix && /[%元倍\d零一二两三四五六七八九十]|为正|为负/.test(postfix[1])) t = '剔除' + postfix[1]
  return discount(edits(t))
}

export function interpret(text, previous = [], industries = []) {
  const raw = typeof text === 'string' ? text.normalize('NFKC').trim() : ''
  const baseline = understand(raw, previous, industries)
  if (!raw || raw.length > 400 || baseline.blocked) return baseline
  if (/(?:必定|肯定|确定|保证|确保|一定|承诺).{0,12}(?:获利|涨|赚|盈利|不亏)|代我交易|无脑梭哈|稳赚不赔|明天.{0,8}暴涨/.test(flat(raw)))
    return stop('不提供涨跌预测、收益承诺或交易建议，请改用可核验的历史指标。', true)
  if (!baseline.issues.length && !/(?:折价|折让|便宜[零一二两三四五六七八九十\d]|[\d%倍元](?:的)?(?:都)?(?:不要|不选|剔除|排除))/.test(raw)) return baseline
  const sectors = Array.from(industries || [], i => typeof i === 'string' ? i : i?.industry)
  const parts = raw.replace(/(?:再|另外)?(?:补充|新增|添加|加)(?:一[条个项])(?:条件|要求)?[,：:;]+/g, '再加')
    .replace(/[：:](?=[\u4e00-\u9fffA-Za-z])/g, ',')
    .split(/[,。;!?！？\n]+|(?:另外还要|还得|同时还要|再就是|再一个是|然后还要|还有就是|另外要求|以及还要)|、(?=不要|剔除|排除|还要)/)
    .map(s => s.trim()).filter(Boolean)
  const entries = []
  for (const rawPart of parts) {
    if (lead.test(flat(rawPart))) continue
    const canonicalText = canonical(rawPart, sectors)
    if (!canonicalText) {
      if (/^(?:请|麻烦|能否|帮|给|我|想|希望|你好|谢谢|最好|先|有没|那个|另外|然后|可以|嗯|挑|筛|找)/.test(rawPart)) continue
      return baseline
    }
    entries.push({source: raw.includes(rawPart) ? rawPart : raw, text: canonicalText})
  }
  if (!entries.length) return baseline
  const statement = entries.map(e => e.text).join('，')
  if (flat(statement) === flat(raw)) return baseline
  const result = understand(statement, previous, industries)
  if (result.blocked) return result
  const prior = Array.isArray(previous) ? previous : previous?.rules || []
  const sourceFor = term => entries.find(e => e.text === term) || entries.find(e => term && e.text.includes(term))
  result.rules = result.rules.map(rule => {
    if (prior.some(p => p.field === rule.field && p.phrase === rule.phrase && p.op === rule.op && p.value === rule.value)) return rule
    const entry = sourceFor(rule.phrase)
    return entry && entry.text !== entry.source ? {...rule, phrase: entry.source} : rule
  })
  result.issues = result.issues.map(msg => entries.reduce((x, e) =>
    x.replace('“' + e.text + '”', () => '“' + e.source + '”'), msg))
  return result
}
