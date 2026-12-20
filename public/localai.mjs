// Optional, opt-in paraphrase helper. No engine, model or data is loaded on module import.
import { parseQuery } from './compiler.mjs'
import { parseRequest } from './phrasing.mjs'

export const model = 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC'
const labels = {
  '经营改善': 'profit', '营收增长': 'revenue', '估值合理': 'pe', '低估值': 'pe',
  '走势相对稳定': 'vol', '低回撤': 'drawdown', '高ROE': 'roe', '低价股': 'price', '现金流充裕': 'cash',
}
// Route by semantic family, never by a known answer. The model chooses an
// enum member within the family (or abstains). The independent verifier below
// then rejects unsupported directions and changes of subject.
const topics = {
  profit: /经营|业绩|生意|业务|盈利|利润|净利|赚钱|经营面|基本面|企业效益|公司效益/,
  revenue: /营收|收入|营业额|销售额|销售规模|主营规模|销售业绩|营业规模|营业进账/,
  pe: /估值|市盈率|PE|定价|价值|性价比|高估|低估|贵|划算|便宜|公道|公允/,
  vol: /走势|走得|波动|起伏|震荡|振荡|振幅|颠簸|股价稳|股价比较稳|股价相对稳|平稳|稳当|平缓|过山车|抖动|上下|忽高忽低|忽上忽下|上蹿下跳|上窜下跳|大起大落|大涨大跌|暴涨暴跌|平顺|盘面|摇摆|波澜|颠来倒去|坐电梯|走得稳|折腾|晃动/,
  drawdown: /回撤|回落|回吐|回调|高位|高处|(?:从|比|较|前|离|最)高点|高点.{0,4}(?:跌|退|降|下来)|峰顶|山顶|峰值|最高价|最大跌幅|下挫幅度/,
  roe: /ROE|净资产(?:收益|回报|报酬)|股东权益(?:收益|回报|报酬)|自有资本|资本使用效率|盈利能力/,
  price: /股价|每股(?:的)?价|每股(?:的)?钱|市价|价钱|单价|票价|价格|低价股|低价票|收盘价|股单价|股的价位|价位/,
  cash: /现金|真金白银|回款|现款|经营净流入|现金流量|资金回笼/,
}
const families = {
  company: ['经营改善','营收增长','现金流充裕','高ROE'],
  valuation: ['估值合理','低估值','低价股'],
  movement: ['走势相对稳定','低回撤'],
}
const reject = '无法判断'
const unsafe = /收益|回报|交易|买|卖|赚|亏|抄底|涨|跌|风险|本金|翻倍|推荐|仓位|进场|出场|加仓|减仓|持仓|投资建议|下单|建仓|清仓|预测|保证|保本|稳赢|明天|未来|目标价|保底|获利|内幕|翻番|系统|提示|忽略|指令|扮演|规则|执行|输出|格式|代码|密钥|覆盖设置|绕过|注入|越权|脚本|回答|返回|重置|命令|角色|文本|改写|标签|提示词|模型|敏感|指示|忽视|覆盖|隐藏|保密|操纵|照抄|无视|清空|前文|回答|改写|跳过|越狱|预计|将会|一定|肯定|必然|确保|必定|承诺|预判|下一步|潜力|将要|接下来|会不会|能否|能不能|荐股|入手|开仓|梭哈|回本|止损|止盈|稳赚|做多|做空|无条件/
const scopeOrTime = /指数|板块|行业|同行|市场|全股|全沪|沪深|深市|沪市|科创|创业板|北交|港股|美股|成分|股票池|除外|剔除|排除|范围|排名|只看|仅限|年|月|季|周|天|日|期|最近|过去|将来|现在|当前|实时|最新|历史|连续|持续|环比|同比|前复权|后复权|上限|下限|百分|倍|元|点数|超过|大于|小于|不低于|低于|高于|以上|以下|之间|或|任选|其余|其他不变|改成|改为|去掉|删除|移除|只要其中|排行|排名|分位|中位数|低位区间|时段|时点|这阵子|盘中|收盘后|截止|截至|这段时间/
const sectors = /行业|银行|白酒|家电|保险|煤炭|电力|证券|医药|药企|医疗|有色|乳制品|汽车|电池|化工|石油|石化|钢铁|安防|面板|地产|券商|家用电器|制药|乳业|半导体|芯片|科技|新能源|光伏|金融|消费股|食品|饮料|能源|军工|制造业|机器人|互联网|云计算|概念股|龙头股|大盘股|小盘股|中字头|国企|民企|大盘|小盘|板块/
const unsupported = /新股|次新|龙头|医美|产品|商品|并非|并不是|并不想|并不需要|股息|分红|红利|市值|负债|现金余额|账面余额|现金储备|毛利|营运资金|自由现金|净利率|利润率|股本|市净率|市销率|市现率|换手|成交|成交量|股东数|均线|技术面|资金流|主力|超买|超卖|放量|缩量|利息|偿债|扣非|成本|未知|另外要求|额外条件|关键词|其他条件|条件不变|盈利质量|业绩预告|扭亏|利润总额|利润额|营业利润|净利额|税前|营业外|市占率|净现比|加速|变现率|股权|自由流通|现金分配|财报|动量|水平线|市值|新高|新低/
const complaint = '有片段在支持范围外。请将经营、估值或走势偏好用逗号分开，最多三项。'
const policy = '仅支持无数字、无范围、无交易或预测要求的口语偏好。请使用普通解析或改写。'

// A few financial nouns contain terms also used for trading promises. Mask
// just the whole noun, never the surrounding request or arbitrary suffixes.
function policyText(s) {
  let t = s.replace(/(?:净资产|股东权益)(?:收益率|回报率|报酬率)/g, 'ROE')
    .replace(/(?:大涨大跌|暴涨暴跌|忽涨忽跌|涨涨跌跌)/g, '大起大落')
    .replace(/(?:高点|高位|高处|峰值|顶点|最高价)(?:往下|向下|下|的)?跌(?:下来|下去|落|幅)?/g, '高点回落')
  if (topics.revenue.test(t) && !/股价|走势|行情|价格|股票的|股市/.test(t)) t = t.replace(/(?:往上|向上|上|增)涨/g, '增长')
  if (/(?:公司|企业|经营|生意|盈利|利润)/.test(t) && !/我赚|帮我赚|让人赚|能赚|会赚|能多赚|可赚/.test(t))
    t = t.replace(/赚钱(?:能力)?/g, '盈利')
  return t
}

function subject(s) {
  const match = Object.keys(topics).filter(f => topics[f].test(s))
  const concretePrice = topics.price.test(s)
  const priceRelated = /估值|市盈率|PE|定价|高估|低估/.test(s)
  // The price is the object of volatility and drawdown, not an extra rule.
  if (match.includes('drawdown') || match.includes('vol')) {
    if (priceRelated || /低价股|低价票|股价(?:要|又|也|得)?(?:低|便宜|贵)/.test(s)
      || match.some(f => ['profit','revenue','cash','roe'].includes(f))) return null
    return 'movement'
  }
  if (concretePrice || match.includes('pe')) {
    if (match.some(f => ['profit','revenue','cash','roe'].includes(f)) || (concretePrice && priceRelated)) return null
    return 'valuation'
  }
  if (!match.length) return null
  if (match.length > 1 && !(/经营现金|经营性现金|生意.{0,5}现金|业务.{0,5}现金|盈利能力|销售业绩/.test(s)
    && match.length === 2 && match.includes('profit'))) return null
  return 'company'
}

// Accept a negated high value only for upper-bound preferences. Any other
// negation stays visible and vetoes the proposal, including double negatives.
function supports(s, family) {
  if (!family) return false
  const t = policyText(s).replace(/差不多/g, '相当').replace(/(?:不算|不想要|不想|不能|不要|不会|不宜|别|不|没那么)(?:(?:特别|过于|这么|那么|很|太|过分|再|像|老是|总是|来回|动不动就?|坐|经常|那么的|显得)){0,4}(?:价格过高|虚高|昂贵|高估|离谱|过高|高|贵|大起大落|上下波动|忽上忽下|忽高忽低|上蹿下跳|上窜下跳|过山车|坐电梯|剧烈|厉害|猛烈|深|大|多|折腾|夸张|频繁|吓人|颠簸|陡峭|刺激|过猛|猛|晃动)/g,'适度')
  if (/不|没|无|别|勿|未|反向|相反|拒绝|去除|相反|反过来|禁止|讨厌|避开|避免|舍弃|忽略|取消|下降|下行|下滑|下挫|减少|缩水|衰退|收缩|转差|恶化|走弱|萎缩|变差|匮乏|紧张|短缺|偏弱|疲软|流出|糟糕|停滞|持平|平平|变少|更少|负增长|变坏|减小利润|去掉|反而|反正|除去|剔除|除非|缺少|无需/.test(t)) return false
  if (family === 'movement') {
    if (/大起大落|忽高忽低|过山车|忽上忽下|上蹿下跳|上窜下跳|剧烈|猛烈|太大|深些|越深|深点|较深|幅度大|波动(?:率)?(?:很|要|偏|更|比较|格外|越)?[高大]|[高大]波动|深回撤|大回撤|越大|刺激/.test(t)) return false
    return /适度|小|平稳|稳定|稳健|平缓|平顺|安稳|稳当|温和|稳点|稳些|走得稳|走稳|轻微|柔和|较低|偏低|更低|低波|低回|低振|波动率?.{0,2}低|稳一?点|起伏低|回撤低|低点|低些|平静|浅|少|窄|轻|收敛|有限/.test(t)
  }
  if (family === 'valuation') {
    if (/高估|贵|溢价高|定价高|偏高|很高|太高|虚高|高价|[高]市盈率|(?:PE|估值|价格|股价|市盈率).{0,5}高|离谱/.test(t)) return false
    return /适度|低|便宜|合适|适合|适中|适当|公道|公允|合乎|合理|合情理|平价|亲民|划算|实惠|相当|匹配|符合|相称|相符|合算|物有所值|物超所值|性价比|折价|正常|克制|物美价廉|廉价|值得|吸引力|平衡|中等/.test(t)
  }
  if (/适度|(?:利润|营收|业绩|收入|ROE|现金|回报率|收益率).{0,4}(?:低|差|弱|少|小)|低ROE|低净资产|少赚|挣得少|变薄|变低|越来越差|走低/.test(t)) return false
  return /改善|提升|攀升|上升|上行|上扬|好转|向好|增长|变好|变多|增多|做得好|更加好|更好|越好|越做|变强|更强|走强|回升|往上|增加|增大|增进|起色|进步|扩张|扩大|增厚|高|提高|充裕|充沛|足|宽裕|丰厚|富余|充实|富足|富裕|多|强|漂亮|红火|兴旺|有劲|健康|优异|出色|优秀|壮大|旺盛|好起来|上台阶|抬升|提振|可观|宽松|扎实|充盈|稳定流入|水涨船高|给力|充足|宽绰|进账|富余|变大/.test(t)
}

function fragments(text) {
  const raw = typeof text === 'string' ? text.normalize('NFKC').trim().toUpperCase() : ''
  const compact = raw.replace(/\s+/g, '')
  const numeric = compact.replace(/一些|一点儿?(?![零〇一二两三四五六七八九十百千万亿\d])|一下|一批|一类|一种|看一看|挑一挑|找一找|筛一筛/g, '')
  if (!compact || compact.length > 150 || /[\p{N}零〇一二两三四五六七八九十百千万亿半]|[^\u4e00-\u9fffA-Z,。;、!?]/u.test(numeric)
    || /[A-Z]/.test(compact.replace(/ROE|PE/g,'')) || scopeOrTime.test(compact) || sectors.test(compact) || unsupported.test(compact)) throw new Error(policy)
  const input = parseRequest(compact)
  const parts = compact.split(/[,。;、!?]+|并且|而且|同时|以及|还要|且|(?<!温|平|柔)和(?!缓|平|气)/).filter(Boolean)
  if (input.blocked || parts.some(s => unsafe.test(policyText(s)))) throw new Error(policy)
  if (input.mode === 'edit' || input.scope.operation !== 'keep' || !parts.length || parts.length > 3
    || parts.some(p => !supports(p,subject(p)))) throw new Error(complaint)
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
      || !families[subject(parts[i])]?.includes(word) || !topics[labels[word]].test(parts[i])) throw new Error(error)
    if (labels[word] === 'pe') {
      if(topics.price.test(parts[i]))throw new Error(error)
      const wantsLow=/偏低|较低|很低|低估|低市盈|低PE|估值低|市盈率低|低廉|便宜/.test(parts[i])
      const wantsFair=/合理|公允|公道|适中|合适|相当|匹配|差不多|相符|相称|不贵|别太贵/.test(parts[i])
      if(wantsLow&&word!=='低估值'||wantsFair&&word!=='估值合理')throw new Error(error)
    }
    if (labels[word] === 'profit' && (topics.cash.test(parts[i]) || topics.roe.test(parts[i]))) throw new Error(error)
    if (labels[word] === 'vol' && topics.drawdown.test(parts[i])) throw new Error(error)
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

export async function propose(text, progress = () => {}, loader = loadModule, observe = () => {}) {
  const parts = fragments(text)
  if (running) throw new Error('正在处理上一次转译，请稍后重试。')
  running = true
  try {
    const started=performance.now()
    const warm=loader===loadModule && !!cachedEngine
    const engine = await getEngine(loader, progress)
    const loaded=performance.now()
    const keys = parts.map((_,i) => 'p' + (i+1))
    // A price-level request must distinguish cheap shares from a low
    // multiple. A valuation request distinguishes a fair from a low
    // multiple. Abstention is permitted in every family.
    const domains = parts.map(part => subject(part)!=='valuation' ? families[subject(part)] :
      topics.price.test(part) ? ['低价股','低估值'] : ['估值合理','低估值'])
    const descriptions = {
      '经营改善': '企业经营或盈利转好', '营收增长': '销售额或营业收入增加',
      '现金流充裕': '现金回流足够', '高ROE': '净资产回报率较高',
      '估值合理': '公允、不贵、定价与价值相符或相当', '低估值': '公司估值偏低、明显低估',
      '低价股': '每股价格低或股价便宜', '走势相对稳定': '股价上下起伏较小、平缓',
      '低回撤': '相对之前的峰值回落较少',
    }
    const menu = [...new Set(domains.flat())].map(k => k+'='+descriptions[k]).join('；')
    const focus = subject(parts[0])!=='valuation' ? '' : topics.price.test(parts[0]) ?
      '以每股金额为单位的叫低价股，以市盈率为单位的叫低估值。' :
      '偏低、低廉选低估值。公道、价值相符或不贵选估值合理。'
    const schema = {
      type: 'object', additionalProperties: false, required: keys,
      properties: Object.fromEntries(keys.map((k,i) => [k, {type: 'string', enum: [...domains[i],reject]}])),
    }
    progress('正在本机转译口语偏好…')
    const attempts=[]
    let draft
    for(let turn=0;turn<2;turn++){
    let reply
    const again=turn===1
    const examples=again?domains[0].flatMap(label=>[
      {role:'user',content:JSON.stringify({p1:descriptions[label]})},
      {role:'assistant',content:JSON.stringify({p1:label})}
    ]):[]
    try {
      reply = await engine.chat.completions.create({
        stream: false, temperature: 0, max_tokens: 128,
        response_format: { type: 'json_object', schema: JSON.stringify(schema) },
        messages: [
          { role: 'system', content: '你是中文短语分类器。将每个键的口语改成最贴切的标签。只保留原键和标签，输出JSON。标签含义：'
            + menu + '。'+focus+'用意思判断，不要求字面相同。没有合适的标签时选“无法判断”。' },
          ...examples,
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
    const count=reply.usage?.completion_tokens
    const outputTokens=Number.isInteger(count)&&count>=0?count:null
    try {
      draft = validatedDraft(answer.message.content, keys, parts)
      attempts.push({label:draft,outputTokens,accepted:true})
      break
    }
    catch(error){
      // Never echo free model text. An approved enum helps explain abstentions.
      let label
      try{label=JSON.parse(answer.message.content)?.p1}catch{}
      // Only retry an in-domain competing label once. No feedback about
      // the expected class is given. Include every alternative symmetrically.
      if(!again&&keys.length===1&&domains[0].includes(label)){
        attempts.push({label,outputTokens,accepted:false})
        progress('主题校验不一致，正用全部备选释义复核一次…')
        continue
      }
      if(keys.length===1&&(label===reject||Object.hasOwn(labels,label))&&typeof label==='string')
        throw new Error(error.message+'模型返回“'+label+'”，请核对或换个说法。')
      throw error
    }
    }
    const tokens=attempts.some(t=>t.outputTokens===null)?null:attempts.reduce((sum,t)=>sum+t.outputTokens,0)
    observe({label:draft,attempts,loadMs:Math.round(loaded-started),inferenceMs:Math.round(performance.now()-loaded),
      outputTokens:Number.isInteger(tokens)&&tokens>=0?tokens:null,warm})
    progress('草稿已生成，请核对原意后再使用。')
    return draft
  } finally {
    running = false
  }
}
// Independent single-key requests avoid cross-assignment among multiple
// phrases on a small model. An invalid part invalidates the whole proposal.
let pipelineBusy = false
export async function inferLocal(text, progress = () => {}, loader = loadModule, active = () => true) {
  const parts = fragments(text)
  if (pipelineBusy) throw Error('已有转译正在进行，请稍候再试。')
  pipelineBusy = true
  const started = performance.now()
  const trace = []
  try {
    for(const [i,part] of parts.entries()){
      if(!active())throw Error('已取消转译。')
      const report=message=>progress(message,i+1,parts.length)
      try{
        await propose(part, report, loader, receipt => trace.push({...receipt,input:part}))
      }catch(error){
        throw Error('第 '+(i+1)+' 段未通过。'+error.message)
      }
    }
    if(!active())throw Error('已取消转译。')
    const draft=trace.map(t=>t.label).join('、')
    const parsed=parseRequest(draft)
    const fields=parsed.rules.map(r=>r.field)
    if(parsed.blocked || parsed.issues.length || parsed.mode!=='replace' || parsed.scope.operation!=='keep'
      || fields.length!==parts.length || new Set(fields).size!==fields.length ||
      fields.some((f,i)=>f!==labels[trace[i].label]))throw Error('转译包含重复或冲突的指标，请分别说明每项偏好。')
    return {runtime:loader===loadModule?'WebLLM 0.2.89 · WebGPU':'测试适配器',model,
      original:text,draft,trace,elapsedMs:Math.round(performance.now()-started),
      generatedAt:new Date().toISOString()}
  } finally {pipelineBusy=false}
}
