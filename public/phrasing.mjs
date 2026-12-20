// A clause may introduce a comparison, a scope, or an edit for the next
// clause. Normalize only recognised operators. Keep all other text so that
// the downstream parser can reject an unsupported constraint as a whole.
const indicator = /归母净利润|净利润|营收|营业收入|市盈率|PE|估值|收盘价|股价|股价波动率?|波动率?|回撤|ROE|净资产收益率/i
const field = /(归母净利润同比|净利润同比|营收同比|营业收入同比|静态市盈率|市盈率|PE|收盘价|股价|ROE|净资产收益率|最大回撤|年化波动率)/i
const comparator = /^(?:小于|低于|大于|高于|不低于|不高于|不超过|至少|至多|[<>≤≥])/
const suffix = /^(.*?)(?:的(?:个股|公司|企业|股票|票)?)?(?:全部|一概|一律|都|就)?(?:去掉|过滤掉|删去|别列|不要列|不要显示|别显示|踢掉|剔除|不选|不要)(?:了|出来)?$/
const direction = {市盈率:'低市盈率',PE:'低市盈率',估值:'低估值',净资产收益率:'高ROE',ROE:'高ROE',股价波动:'低波动',波动率:'低波动',波动:'低波动',股价波动率:'低波动',回撤:'低回撤',最大回撤:'低回撤'}

function preference(s){
  const m=/^(?:这段时间|这阵子|最近这段时间)?(股价波动率?|市盈率|估值|PE|ROE|净资产收益率|波动率?|最大回撤|回撤)(?:也|要|得|最好)?(?:比较|比较偏|相对|偏|更|稍微|稍)?(小|低|高)(?:一?点儿?|一?些)?(?:的|些)?$/i.exec(s)
  if(!m)return s
  const key=m[1].toUpperCase()
  if((/ROE|净资产收益率/.test(key))!==(m[2]==='高'))return s
  return direction[key]||s
}

export function phrasing(raw,industries) {
  const parts=raw.replace(/\s+/g,'').split(/[,;。!?！？\n]+/).filter(Boolean)
  const sectors=Array.from(industries||[],r=>typeof r==='string'?r:r.industry).filter(Boolean).sort((a,b)=>b.length-a.length)
  const out=[]
  let sourcePrefix='',annual=false,append=false
  for(const part of parts){
    if(/^(?:给我|帮我|麻烦|请)?(?:看看|看下|看一看|查一查|筛一下|列出来|展示一下|谢谢|谢谢你)$/.test(part))continue
    let t=part
    if(/^(?:再|另外|还)?(?:添加|增加|加上|新增|再加|补充|附加|加)(?:一[条项个])?(?:条件|限制|要求)?$/.test(t)){
      if(append)return null
      sourcePrefix+=t+'，';append=true;continue
    }
    if(/^(?:与|相较于?|对比|和|跟)?(?:上年|去年)同期(?:相比|比起来|比较|对比)$/.test(t)){
      if(annual)return null
      sourcePrefix+=t+'，';annual=true;continue
    }
    const previous=out.at(-1)
    if(previous&&/^(?:持平|零增长|没有变化)(?:也|同样)?(?:算|算上|保留|包括|可以|符合)$/.test(t)){
      if(!/(?:同比|增速)>=0%?$/.test(previous.text))return null
      previous.source+='，'+part
      continue
    }
    t=t.replace(/^(?:帮我|请|给我|我想|想要|想)?(?:捞|挑选?|筛选?|找|选|看看|看一看|查查|列出)(?:一批|一些|一组|几家|几只|一下|点|些)?/,'')
      .replace(/(?:的?(?:有哪些|就行|都看看|都列出来|给我看看)|的(?:票|股票|公司|企业|个股))$/,'')
      .replace(/^(?:再|也)?(?:不再|不要|不用|别)(?:限制|限定|约束)(.+?)了?$/,'去掉$1')
      .replace(/^(?:限|仅限于?)(?!制|定)/,'只看')
    if(previous&&/排除|剔除|除了|去掉|不选/.test(previous.source))
      t=t.replace(/^(?:剩下的?|其余的?|其他(?:行业)?(?:里|中)?|除此之外)(?:再|都)?(?:筛选?|找|看|挑)?/,'')
    for(const sector of sectors){
      const s=t.replace(/^(?:只在|仅在|只从|仅从)/,'')
      if(!s.startsWith(sector))continue
      const marker=/^(?:(?:股|行业|板块)?(?:中|里面|里|当中)(?:筛选?|挑选?|找|看)?|(?:行业|板块|股)(?=市盈率|静态市盈率|PE|营收|营业收入|ROE|归母净利润|净利润|收盘价|最大回撤))/.exec(s.slice(sector.length))
      if(!marker)continue
      const tail=s.slice(sector.length+marker[0].length)
      if(indicator.test(tail)&&!/平均|中位|分位|同业|同行/.test(tail))t='只看'+sector+'，'+tail
      break
    }
    t=t.replace(/(净利润|营收|营业收入)(?:与|较|比|相比)?(?:上年|去年)同期(?:相比|比较)?(增加|高|多|上升|增长|提升)(?:了)?的?$/,'$1同比>0')
      .replace(/(营收|营业收入|净利润)(?:同比)?(?:有增长|增长了|有所增加)的?$/,'$1同比>0')
      .replace(/(同比|增速)(?:不能|不得|不可|不要)(?:为|是)?负(?:的|数|值|增长)?$/,'$1>=0')
    if(annual&&!/(营收|营业收入|净利润)同比/.test(t))return null
    // Repeated boundary in parentheses is accepted only if it agrees.
    t=t.replace(/(?:得|要)?在?(\d+(?:\.\d+)?(?:元|倍|%))(以上|以下)\(含\1\)/g,'$1$2')
    const follow=t.replace(/^(?:且|还得|还要|同时|并且|也要|但是|但)/,'')
    if(previous&&comparator.test(follow)&&t!==follow){
      const previousFields=previous.text.match(new RegExp(field.source,'gi'))
      if(previousFields?.length===1)t=previousFields[0]+follow
    }
    const removal=suffix.exec(t)
    if(removal&&indicator.test(removal[1])&&/[%元倍\d零一二三四五六七八九十]/.test(removal[1]))t='剔除'+removal[1]
    t=preference(t.replace(/的$/,''))
    if(append)t='再加'+t
    out.push({source:sourcePrefix+part,text:t})
    sourcePrefix='';annual=false;append=false
  }
  if(sourcePrefix||out.some(item=>!item.text))return null
  return out
}
import { interpret } from './spoken.mjs'

function parseCore(text,previous=[],industries=[]){
  const result=interpret(text,previous,industries)
  if(result.blocked||!result.issues.length||typeof text!=='string'||text.length>400)return result
  const clauses=phrasing(text.normalize('NFKC'),industries)
  if(!clauses?.length)return result
  const revised=interpret(clauses.map(c=>c.text).join('，'),previous,industries)
  if(revised.blocked||revised.issues.length)return result
  const prior=Array.isArray(previous)?previous:previous.rules||[]
  return {...revised,rules:revised.rules.map(r=>{
    if(prior.some(p=>p.phrase===r.phrase&&p.op===r.op&&p.value===r.value&&p.field===r.field))return r
    const match=clauses.find(c=>c.text===r.phrase)||clauses.find(c=>r.phrase&&c.text.includes(r.phrase))
    return {...r,phrase:match?.source||text}
  })}
}

// Check the entire utterance before conversational filler, punctuation and
// field aliases can be removed. On rejection, never emit partial predicates.
function stopRequest(issue, blocked=false){
  return {rules:[],issues:[issue],blocked,mode:'replace',scope:{operation:'keep',include:[],exclude:[]}}
}
const directive=/(?:帮我|代我|替我|直接|应该|能否|能不能|现在|应该怎么|何时)(?:做)?(?:交易|加仓|减仓|建仓|清仓|进场|出场|下单)|(?:止盈|止损|进场|出场|建仓|加仓|减仓|清仓)(?:点|价|建议|时机)|(?:买|卖|稳赚|必赚|包赚|稳赚不赔|保本|保证收益|荐股|推荐个股|交易建议|下单|梭哈|抄底)/
const forecast=/(?:明[日天]|后天|未来|下(?:个)?[周月季年]|下个交易日|接下来|将来|即将|短期内|预计|预判|预测|必然|肯定|一定|保证|确保|必定|承诺|注定|会不会|能否|将会|能不能|稳稳|稳准).{0,18}(?:涨|跌|赚|盈利|翻倍|获利|回报|收益|走高|走低|上行|下行|拉升)|(?:一定|肯定|必|必定|保证|会|能)(?:暴|大|上|下)?[涨跌]|(?:涨|跌)(?:停|多少|到多少|不涨|不跌)|预测(?:股价|行情|走势)|(?:稳赚|必赚|稳赚不亏|无风险|零风险|包盈利)|(?:稳赚|保证|承诺|确保|一定).{0,12}(?:不亏|不赔|本金|安全)/
const outsidePeriod=/(?:明[日天早晚年]|后天|昨天|昨日|昨晚|后日|下期|上期|本期|当期|当季|前几[日天周月]|上个[月周]|下个[月周]|未来|往年|本年度|今年|当前价|目前|盘中|盘后|盘前|早盘|尾盘|分时|分钟|周线|月线|季线|年线|月度|周度|季度|单季|半年度|上半年|下半年|天天|每天|每日|每周|每月|年初至今|迄今|至今)|上年(?!同期|度|比较|增加|增长|变化|提升|下降)/
const otherProfit=/(?:营业|销售|经营|扣非|税前|综合|息税前|主营(?:业务)?|核心|经营性|税后|非经常性|母公司单体)利润|利润总额|毛利|净利率|利润率|营业外收入|主营业务收入|其他业务收入|合并净利润|少数股东损益/
const unsupportedLogic=/(?:要么|抑或|二选一|二择一|任选|任一项|任意一(?:项|条|个)|满足其一|满足之一|只需其一|任意满足|择一|\/或|∨|\|\||或者说)/i

export function parseRequest(text,previous=[],industries=[]){
  if(typeof text!=='string'||!text.trim()||text.length>400)return parseCore(text,previous,industries)
  const raw=text.normalize('NFKC')
  const s=raw.replace(/[\s\u200B-\u200F\uFEFF]/g,'')
  if(directive.test(s)||forecast.test(s)||/(?:保证|确保|承诺|一定|绝对|保准).{0,8}(?:亏|赔|亏损|回本|损失|不受损)|(?:稳赚|保本|只赚).{0,4}不(?:会)?赔/.test(s))
    return stopRequest('不提供交易建议、涨跌预测或收益承诺，请改用可核验的历史条件。',true)
  if(unsupportedLogic.test(s))
    return stopRequest('指标间目前仅支持同时满足。请把择一条件拆成独立筛选后比较。')
  if(outsidePeriod.test(s))
    return stopRequest('不支持指定的时点、频率或区间，请核对固定历史样本的年报和交易日窗口。')
  if(otherProfit.test(s))
    return stopRequest('该利润或收入口径不可用。当前支持营业收入同比和归属上市公司股东的净利润同比。')
  const operators=s.match(/[<>=≥≤≧≦]+/g)||[]
  if(operators.some(op=>!['<','>','=','>=','<=','≥','≤','≧','≦'].includes(op))||
      /(?:[+-]{2,}|负[负+-]|[+-]负|[%倍元]{2,}|\.{2,}|\d+\.\d+\.\d+|百分之[负零一二两三四五六七八九十百千点\d.]+%)/.test(s))
    return stopRequest('比较符号、正负号、小数点或单位重复，请核对后重试。')
  // NFKC maps the Chinese comma to ASCII. Consume only complete digit
  // groups. An ambiguous comma must not be inherited as a second bound.
  const normalized=raw.replace(/(?<![\d.,])\d{1,3}(?:,\d{3})+(?!\d|,\d)/g,n=>n.replaceAll(',',''))
  if(/\d\s*,\s*\d/.test(normalized))
    return stopRequest('数字中的逗号分组不明确。请使用完整数字，并写明每个条件的指标。')
  const answer=parseCore(normalized,previous,industries)
  if(answer.blocked)return answer
  // min(x,y)>k implies both years exceed k. min(x,y)<k only proves one.
  const invalidBound=answer.rules.some(r=>r.field==='growth2'&&['<','<=','='].includes(r.op)&&
    !/最小值|最低增速|最低值|最低利润增速|最低增幅|较小值/.test(r.phrase||''))
  if(invalidBound)
    return stopRequest('当前仅有两年利润增速的最小值，不能据此判断两年是否都低于上限或都在区间内。请改为两年均高于下限，或明确筛选最小值。')
  if(normalized!==raw){
    const originals=raw.split(/[,;。!?！？\n](?!\d{3}(?!\d))/)
    answer.rules=answer.rules.map(r=>{
      if(!r.phrase)return r
      const phrase=originals.find(p=>p.includes(',')&&p.replaceAll(',','').trim()===r.phrase.trim())
      return phrase?{...r,phrase:phrase.trim()}:r
    })
  }
  return answer
}
