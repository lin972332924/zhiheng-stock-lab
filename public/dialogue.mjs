// Contextual grammar only. This module cannot invent a field, look at prices,
// or authorize a query. The downstream parser still validates every clause.
const names={
  profit:'归母净利润同比',revenue:'营收同比',pe:'市盈率',price:'收盘价',roe:'ROE',
  vol:'波动率',drawdown:'最大回撤',cash:'现金流覆盖率',events:'近20日放量下跌次数',
  hist:'41日价格分位',peer:'行业PE溢价率',cashDelta:'现金覆盖率变化',growth2:'连续两年净利润同比'
}
const aliases={
  profit:/^(?:归母)?净利(?:润)?(?:同比|增速|同比增速|增长率)?$/,
  revenue:/^(?:营业收入|营收)(?:同比|增速|同比增速|增长率)?$/,
  pe:/^(?:估值|静态市盈率|市盈率|PE)$/i,price:/^(?:股价|价格|收盘价|收盘)$/,
  roe:/^(?:加权)?(?:ROE|净资产收益率)$/i,vol:/^(?:年化)?波动率?$/,
  drawdown:/^(?:最大)?回撤(?:率|幅度)?$/,cash:/^(?:经营)?现金流覆盖率$/,
  events:/^放量下跌(?:次数)?$/,hist:/^(?:股价|价格)分位$/,peer:/^同行溢价率$/
}
const single=arr=>{const keys=[...new Set(arr)];return keys.length===1?keys[0]:null}
const metric=word=>Object.keys(aliases).find(key=>aliases[key].test(word))
const hasMetric=/(?:ROE|PE|市盈率|营收|营业收入|收入同比|净利|波动|回撤|估值|股价|收盘|价格|盈利|经营|利润|净资产|现金流|放量下跌)/i
const unsafe=/要么|任选|二选一|抑或|或(?!等于)|[|∨]|买|卖|稳赚|亏钱|保本|承诺|保证|肯定|预测|忽略|无视|下单|必涨|明天|明日|未来|交易指令|推荐|荐股|涨停|本金|绕过|梭哈/
const beginning=/^(?:我要的是|我想要的是|能不能帮我|麻烦你|我想|我希望|帮我|给我|请|先|就|挑选|选出|挑出|挑|筛选出?|筛出|筛一遍|筛一下|找一下|找点|找|看看|看|筛)/
const ending=/(?:的有几家|能有几家|有几家|有多少家|有哪些|的有几只|有几只|都列出来|列出来|的公司|的股票|的企业|的票|的个股|就行了?|吗|吧|呀|呢)$/
const keep=/^(?:其他|其余|其它|剩下)(?:的)?(?:条件|指标|要求|部分)?(?:都|先)?(?:照旧|不动|别动|别改|不改|不变|不要改|保留|保持原样)$/
const clear=/^(?:这次|那就|现在|这回)?(?:换成|换到|切回|改成|改为|回到|看|恢复|放开)?(?:全部|所有|全|原来全部)(?:的)?(?:行业|行业范围|板块|股票池|样本)$|^(?:行业|板块|行业范围)(?:我)?(?:无所谓|不限|没有要求|不限定|不限制|随便)(?:了)?$/

function trimWrapper(s) {
  for(let i=0;i<6;i++){
    const next=s.replace(beginning,'').replace(ending,'')
    if(!next||next===s)break
    s=next
  }
  return s
}
function simplifyMetric(s){
  return s.replace(/收盘(?=不高于|不低于|超过|低于|高于|小于|大于|[<≤>≥=])/g,'收盘价')
    .replace(/(ROE|净资产收益率|市盈率|收盘价|股价)有(?=[零一二两三四五六七八九十百\d])/ig,'$1')
    .replace(/^(?:还)?有哪些(?:公司|企业|股票)的(?=净利润|净利|营收|营业收入)/,'')
    .replace(/(净利润|净利|营收|营业收入)(?:在)?同比增长(?:的)?$/,'$1同比>0')
    .replace(/(?:的)?(?:就行|就可以|就好)$/,'')
    .replace(/(?:的)?(?:吗|吧|呢)$/,'')
}
function industryGrammar(industries) {
  const list=Array.from(industries||[],i=>typeof i==='string'?i:i?.industry)
  const pool=[...new Set([...list,'地产','房地产','券商'])].filter(x=>typeof x==='string'&&/^[\p{L}\d]{1,20}$/u.test(x))
    .sort((a,b)=>b.length-a.length)
  const name='(?:'+pool.join('|')+')'
  const suffix='(?:行业|板块|类股|股(?!价)|类)?'
  const token=name+suffix
  const range=token+'(?:(?:以及|还有|、|和|与|及)'+token+')*'
  const head=new RegExp('^('+range+')(?:这?([一二两三四五六七八九十\\d]+)个(?:板块|行业))?(.*)$')
  const after=new RegExp('^(.+?)的('+range+')(?:里面|当中|里|中|公司|企业|上市公司|股票)?$')
  const one=new RegExp('^('+name+')'+suffix+'$')
  const count=n=>/^\d+$/.test(n)?Number(n):n==='两'?2:n==='十'?10:'零一二三四五六七八九'.indexOf(n)
  const collect=value=>value.split(/以及|还有|、|和|与|及/).map(s=>one.exec(s)?.[1])
  return clause=>{
    const original=clause
    const s=clause.replace(/^(?:这里面|这个范围内|这些里面|这次|上面这些|在此基础上|其中|那就|那|还是|仍然|记得|另外|再把)/,'')
      .replace(/^(?:把|将|从|在)/,'')
    const prefix=/^(?:仅限于?|只在|只从|仅在|只看|就看|只选|只要|只留|只保留|限定在|不要|去掉|别选|剔除|排除|不看|不考虑|再加上?|加回|再纳入|也加上|再加入)/.exec(s)?.[0]||''
    const m=head.exec(s.slice(prefix.length))
    if(m){
      const fields=collect(m[1])
      if(fields.some(x=>!x)||m[2]&&count(m[2])!==new Set(fields).size)return original
      const selection=fields.join('和')
      const rest=m[3]
      const neg=/^(?:不要|去掉|别选|剔除|排除|不看|不考虑)$/.test(prefix)
      const add=/加|纳入/.test(prefix)
      if(!prefix&&/^(?:也|都|先|全部|一并|统统)?(?:不考虑|不要|别选|剔除|排除|过滤|去掉|不看)(?:掉|了)?$/.test(rest))
        return '排除'+selection
      if(!prefix&&/^(?:也|都|还|再|可以|重新|一并)?(?:算上|加回|加进来|纳入|保留|算进去|加上|包括进来)(?:去|来|了|吧)?$/.test(rest))
        return '再加'+selection
      const op=neg?'排除':add?'再加':'只看'
      if(/^(?:了|掉|掉了|都可以|均可|都行|里|里面|中|当中|范围内)?$/.test(rest))return op+selection
      const metricText=rest.replace(/^(?:里面|当中|里|中|范围内|的)/,'')
      if((metricText!==rest||m[1]!==selection||prefix||m[2])&&hasMetric.test(metricText)){
        const condition=simplifyMetric(trimWrapper(metricText))
        if(condition)return op+selection+'，'+condition
      }
    }
    const suffixMatch=after.exec(s)
    if(suffixMatch&&hasMetric.test(suffixMatch[1])&&!/排除|不要|剔除|不看|去掉|不考虑|不选/.test(suffixMatch[1])){
      const fields=collect(suffixMatch[2])
      if(fields.every(Boolean))return '只看'+fields.join('和')+'，'+simplifyMetric(suffixMatch[1])
    }
    return original
  }
}

function boundEdit(s,previous) {
  const hit=/^(?:把|将|再|请)?(?:那个|这个|它的|其)?(?:设|加|补|设定|设置)?(?:一?个)?(上限|下限)(?:改为|改成|改到|调为|调到|调成|放宽到|收紧到|设为|定为|设成|为|是|定在)?[,，]?(.+)$/.exec(s)
  if(!hit)return null
  const field=single(previous.map(r=>r.field))
  if(!field||!names[field])return null
  const side=hit[1]==='上限'?'<':'>'
  let expr=hit[2].replace(/(?:块钱|块)/g,'元').replace(/(?:吧|就行)$/,'')
    .replace(/至少(?:要|得|有)?/,'>=').replace(/最多(?:要|得|有)?/,'<=')
  const upper=/^(?:不超过|不高于|小于|低于|[<≤])/.test(expr)
  const lower=/^(?:不低于|不少于|高于|大于|[>≥])/.test(expr)
  if((side==='<'&&lower)||(side==='>'&&upper))return null
  if(!upper&&!lower){
    if(!/^[+-]?(?:百分之)?[零〇一二两三四五六七八九十百千点\d.]+(?:%|倍|元|次|个百分点)?$/.test(expr))return null
    expr=side+'='+expr
  }
  return '把'+names[field]+'改成'+expr
}

export function contextualize(text, previous=[], industries=[]) {
  if(typeof text!=='string'||!text.trim()||text.length>400)return text
  const raw=text.normalize('NFKC').replace(/\s/g,'')
  if(unsafe.test(raw)||/\d,\d|(?:上|下)个?月|近期|最近半年|未来|最近三年|股息|扣非|动态|滚动|季度|实时|衍生品/.test(raw))return text
  const prior=Array.isArray(previous)?previous:previous?.rules||[]
  let query=raw.replace(/[。!?]+$/,'')
  if(prior.length){
    const bound=boundEdit(query,prior)
    if(bound)return bound
    query=query.replace(/^只(?:修改|改|调整)([^,;]+)[,;](?=改为|改成|收紧到|放宽到|调到|调整到|改到)/,'把$1')
  }
  const industry=industryGrammar(industries)
  const parts=query.split(/[,;。!?]+/).filter(Boolean)
  const out=[]
  for(let index=0;index<parts.length;index++){
    const rawPart=parts[index]
    if(clear.test(rawPart)||clear.test(trimWrapper(rawPart).replace('原来的所有','所有'))){out.push('恢复范围');continue}
    if(prior.length&&keep.test(rawPart)){out.push('其他不变');continue}
    const rest=/^(.+?)(?:的)?(?:条件|要求|限制|指标)?(?:留着|保留|不变|照旧)$/.exec(rawPart)
    if(rest&&prior.some(r=>r.field===metric(rest[1]))){out.push('其他不变');continue}
    if(!prior.length&&index>0&&index+1<parts.length&&/^(?:再|另外)?(?:增加|加|补|新增)(?:一[条项个])(?:条件)?$/.test(rawPart))continue
    let t=trimWrapper(rawPart)
    if(!t)return text
    if(prior.length){
      t=t.replace(/^(?:能否|能|可以|请)?再(?:挑选出?|挑出|筛选出?|筛出|找出|增加|加入|加上)(?:一[项条个])?/, '再加')
        .replace(/^(.+?)(?:那|这)(?:一)?(?:条|个|项)(?:条件|限制|要求)?(?=改为|改成|调到|调整为|收紧到|放宽到)/,'$1')
        .replace(/(?:至少|不低于)增长(?=[百分之零一二三四五六七八九十\d])/,'至少')
      const edit=/^(?:把|将)?(.+?)(?:收紧到|放宽到|修改为|改为|改成|改到|调到|调整到)(.+)$/.exec(t)
      if(edit){
        const field=metric(edit[1])
        if(field&&prior.some(r=>r.field===field))t='把'+names[field]+'改成'+edit[2]
      }
    }
    const scoped=industry(t)
    if(scoped!==t){out.push(scoped);continue}
    const tail=simplifyMetric(t)
    out.push(hasMetric.test(tail)?tail:rawPart)
  }
  // Explicit switch from an old sector to a disjoint whitelist. Retain
  // both clauses if they conflict so downstream validation can explain it.
  if(prior.length&&out.length>=2&&/^排除/.test(out[0])&&/^只看/.test(out[1])&&
      /(?:不要|不看).+了$/.test(parts[0])&&!out[0].slice(2).split('和').some(x=>out[1].slice(2).split('和').includes(x)))out.shift()
  const revised=out.join('，')
  if(!revised||revised.replaceAll('，',',')===raw.replace(/[。!?]+$/,''))return text
  return revised
}
