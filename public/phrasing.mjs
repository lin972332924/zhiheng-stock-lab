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

export function parseRequest(text,previous=[],industries=[]){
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
