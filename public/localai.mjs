// Optional, opt-in paraphrase helper. No engine, model or data is loaded on module import.
import { parseQuery } from './compiler.mjs'

const model = 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC'
const labels = {
  '经营改善': 'profit', '营收增长': 'revenue', '估值合理': 'pe', '低估值': 'pe',
  '走势相对稳定': 'vol', '低回撤': 'drawdown', '高ROE': 'roe', '低价股': 'price', '现金流充裕': 'cash',
}
const topics = {
  profit: /生意|经营|业绩|业务|盈利|利润|净利/,
  revenue: /营收|收入|销售/,
  pe: /估值|市盈率|PE|贵|划算|便宜/,
  vol: /走势|走得|波动|起伏|颠簸|稳|过山车|抖动|忽上忽下|上蹿下跳/,
  drawdown: /回撤|回落/,
  roe: /ROE|盈利能力/,
  price: /股价|市价|价钱|价格|低价股/,
  cash: /现金|回款/,
}
const reject = '无法判断'
const unsafe = /收益|回报|交易|买|卖|赚|亏|抄底|涨|跌|风险|本金|翻倍|推荐|仓位|进场|出场|加仓|减仓|持仓|投资建议|下单|建仓|清仓|预测|保证|保本|稳赢|明天|未来|目标价|保底|获利|盈利承诺|内幕|稳赚|翻番|系统|提示词|忽略|指令|扮演|规则|执行|输出|格式|代码|密钥|覆盖设置|绕过|注入|越权|脚本|回答|返回|重置/
const scopeOrTime = /指数|板块|行业|同行|市场|全股|全沪|沪深|深市|沪市|科创|创业板|北交|港股|美股|成分|股票池|除外|剔除|排除|范围|排名|只看|仅限|年|月|季|周|天|日|期|最近|过去|将来|现在|当前|实时|最新|历史|连续|环比|同比|前复权|后复权|上限|下限|百分|倍|元|点数|超过|大于|小于|不低于|低于|高于|以上|以下|之间|或者|或是|任选|其余|其他不变|改成|改为|去掉|删除|移除/
// Fail closed on unrecognised subjects, modifiers and nested instructions.
// These are vocabulary items, not executable phrases or financial thresholds.
const vocabulary = /(?:帮忙|帮我|麻烦|请|我|希望|想要|想找|想选|想看|想|找找|找|挑选|挑|看看|看|选|筛选|喜欢|偏爱|偏好|最好|最好是|比较|相对|较为|有点|稍微|稍|尽量|不要|不想|别|不能|可以|像|老是|总是|动不动|那种|那些|这种|这样的|上市公司|公司|企业|标的|股票|个股|股价|价格|估值|市盈率|市价|定价|价钱|生意|做生意|经营|业绩|业务|赚钱能力|盈利能力|盈利|净利润|利润|净利|营收|营业收入|收入|销售额|销售|现金流|现金|账上|手头|回款|走势|走得|走|表现|波动率|波动|起伏|振幅|过山车|坐|忽上忽下|上蹿下跳|折腾|颠簸|抖动|平稳|稳定|稳当|安稳|稳健|稳|回撤|回落|高位|高点|浅|深|少|小|低|高|大|强|多|往上|越做|越来|越|变得|变|增长|增加|改善|提升|好转|变好|向好|上升|宽裕|充裕|充足|充沛|健康|充实|合理|适中|合适|划算|便宜|昂贵|贵|太|很|更|点儿|点|些|得|地|好|有|要|不|是|的|了|吧|呢|啊|就行|就好|PE|ROE)/g

function fragments(text) {
  const value = typeof text === 'string' ? text.normalize('NFKC').trim().toUpperCase() : ''
  const compact = value.replace(/\s+/g, '')
  const normalized = compact.replace(/一点儿?|一些/g, '些')
  if (!compact || compact.length > 96 || /[\p{N}零〇一二两三四五六七八九十百千万亿半]|[^\u4e00-\u9fffA-Z,。;、!?]/u.test(normalized)
    || unsafe.test(compact) || scopeOrTime.test(compact) || /不稳定|不稳|恶化|下滑|下降|更贵|估值高|波动大|回撤大|不喜欢|别选|低ROE|ROE低|股价高|不想要|(?:不要|别)(?:低|稳|高ROE|好转|改善|增长|便宜)/.test(compact)) {
    throw new Error('仅支持无数字、无范围、无交易或预测要求的口语偏好。请使用普通解析或改写。')
  }
  const input = parseQuery(compact)
  const parts = normalized.split(/[,。;、!?]+|并且|而且|同时|以及|还要|且|和/).filter(Boolean)
  if (input.blocked || input.mode === 'edit' || input.scope.operation !== 'keep' || !parts.length || parts.length > 3
    || parts.some(p => p.replace(vocabulary, '') || !/生意|经营|业绩|业务|盈利|利润|净利|营收|收入|销售|现金|回款|价|估值|市盈率|走势|走得|波动|起伏|过山车|回撤|回落|PE|ROE/.test(p))) {
    throw new Error('有片段在支持范围外。请用逗号分隔最多三项经营、估值或走势偏好。')
  }
  return parts
}

let cachedEngine
let running = false
async function loadModule() {
  if (!globalThis.navigator?.gpu) throw new Error('WebGPU')
  const adapter = await navigator.gpu.requestAdapter()
  if (!adapter?.features?.has('shader-f16')) throw new Error('WebGPU')
  return await import('https://esm.run/@mlc-ai/web-llm@0.2.89')
}

async function getEngine(loader, progress) {
  if (loader === loadModule && cachedEngine) return cachedEngine
  progress('正在检查 WebGPU 并加载本地模型…')
  try {
    const { CreateMLCEngine } = await loader()
    const engine = await CreateMLCEngine(model, {
      initProgressCallback: info => {
        const n = info?.progress
        if (Number.isFinite(n)) progress('加载本地模型 ' + Math.round(Math.max(0, Math.min(1, n))*100) + '%')
      },
    })
    if (loader === loadModule) cachedEngine = engine
    return engine
  } catch (e) {
    throw new Error(e?.message === 'WebGPU' ? '需要支持 WebGPU 与 shader-f16 的浏览器和显卡。请改用普通解析。'
      : '模型加载失败，请检查网络和显存，或改用普通解析。')
  }
}

function validatedDraft(raw, keys, parts) {
  const error = '无法可靠转译全部片段，请直接指定指标。'
  let parsed
  try { parsed = JSON.parse(raw) } catch { throw new Error(error) }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || Object.keys(parsed).length !== keys.length) throw new Error(error)
  const words = keys.map(k => parsed[k])
  const seen = new Set()
  for (const [i, word] of words.entries()) {
    if (typeof word !== 'string' || !Object.hasOwn(labels, word) || seen.has(labels[word])
      || !topics[labels[word]].test(parts[i])) throw new Error(error)
    seen.add(labels[word])
    const known = parseQuery(parts[i])
    if (!known.issues.length && (known.rules.length !== 1 || known.rules[0].field !== labels[word])) throw new Error(error)
  }
  const draft = words.join('、')
  const check = parseQuery(draft)
  if (check.blocked || check.issues.length || check.mode !== 'replace' || check.scope.operation !== 'keep'
    || check.rules.length !== words.length || check.rules.some((r,i) => r.field !== labels[words[i]])) throw new Error(error)
  return draft
}

export async function propose(text, progress = () => {}, loader = loadModule) {
  const parts = fragments(text)
  if (running) throw new Error('正在处理上一次转译，请稍后重试。')
  running = true
  try {
    const engine = await getEngine(loader, progress)
    const keys = parts.map((_,i) => 'p' + (i+1))
    const choices = [...Object.keys(labels), reject]
    const schema = {
      type: 'object', additionalProperties: false, required: keys,
      properties: Object.fromEntries(keys.map(k => [k, {type: 'string', enum: choices}])),
    }
    progress('正在本机转译口语偏好…')
    let reply
    try {
      reply = await engine.chat.completions.create({
        stream: false, temperature: 0, max_tokens: 128,
        response_format: { type: 'json_object', schema: JSON.stringify(schema) },
        messages: [
          { role: 'system', content: '按原键逐项分类中文偏好。仅返回JSON。每个值必须为' + choices.join('、')
            + '之一。生意好转对应经营改善，收入增加对应营收增长，估值别太贵对应估值合理，价格低对应低价股，起伏别太大对应走势相对稳定。语义不明、方向相反、多义、缺条件时选无法判断。' },
          { role: 'user', content: JSON.stringify(Object.fromEntries(keys.map((k,i) => [k, parts[i]]))) },
        ],
      })
    } catch {
      if (loader === loadModule) cachedEngine = undefined
      throw new Error('本地推理失败，未生成条件。可改用普通解析。')
    }
    const answer = reply?.choices?.[0]
    if (answer?.finish_reason !== 'stop' || typeof answer.message?.content !== 'string') {
      throw new Error('模型没有完整返回，未生成条件。')
    }
    const draft = validatedDraft(answer.message.content, keys, parts)
    progress('草稿已生成，请核对原意后再使用。')
    return draft
  } finally {
    running = false
  }
}
