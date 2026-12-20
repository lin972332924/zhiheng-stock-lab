// The interface accepts everyday Chinese. Only a fully parsed plan can
// replace the draft. Never remove a failed clause to obtain more matches.
import {parseRequest} from './phrasing.mjs'
import {normalizeFinance} from './diction.mjs'
import {contextualize} from './dialogue.mjs'

const guard=(issue,blocked=false)=>({issues:[issue],rules:[],blocked,mode:'replace',scope:{operation:'keep',include:[],exclude:[]}})
const queryLead=/^(?:你好|请问|请|麻烦你?|能不能|可以|能|帮忙|帮我|给我|先|我想要?|我希望|我比较喜欢|我偏爱|我喜欢|我想找|想|就|要的是|查一下|查找|查询|筛选?出?|找出?|挑选?出?|选出|看看|看一下|看下|捞|列出|列一下|一批|一些|那些|点儿?|几个|几只|几家|有哪几家(?:公司|企业)|有哪几只(?:股票|票)|有没有)/
const queryTail=/(?:的(?:上市)?(?:公司|企业|股票|个股|票|标的)|(?:都)?有哪些|有几家|有几只|有多少家|筛到哪些|都列出来|有吗|有没有|都?给我列一下|(?:都)?筛出(?:来)?|就可以|就行了?|即可|吗|呢|吧|呀|呗|一下|出来|的)$/
const promptOnly=/^(?:先|再)?(?:能否|可以|能)?(?:帮忙|帮我|给我|麻烦)?(?:先)?(?:看一下|看看|筛一下|筛选一下|查一下|列一下|列出来|捞几个出来|挑几个出来|能筛到哪些|筛到哪些|有几家|有多少家|有哪些|给我看看|谢谢了?)$/
function tidy(part){
  if(promptOnly.test(part))return ''
  let s=part
  for(let i=0;i<9;i++){
    const next=s.replace(queryLead,'').replace(queryTail,'')
    if(!next||next===s)break
    s=next
  }
  return s.replace(/^(?:最近|近来|近期)(?=(?:公司)?(?:业绩|经营|盈利)(?:状况)?(?:有|在|有所)?(?:增长|改善|好转|起色))/,'')
    .replace(/^(?:这阵子|近期|最近这段时间|最近|近来)(?=回撤|波动|走势|股价波动)/,'')
    .replace(/^(?:同时|并且|而且|还要|也要|还得|另外还要|以及)(?=.+)/,'')
    .replace(/(回撤|波动率?|估值|市盈率|股价|走势|净资产收益率|ROE)(?:也要|要|也|又|得|希望)?(?:比较|相对|稍微|有点|偏|更)?(小|低|高|稳|平稳|稳定|便宜)(?:一?点儿?|一?些)?$/i,'$1$2')
    .replace(/^(?:波动率?|起伏|股价波动|走势)(?:不要|别|不宜|不能|不想)(?:太|很|过于)?(?:大|高|剧烈|夸张)$/,'低波动')
    .replace(/^(?:股价|每股价格|收盘价|价格)(?:不要|别|不宜|不能)(?:太|很|过于)?(?:贵|高)$/,'低价股')
    .replace(/^(?:走势|股价走势|股价)(?:稳|平稳|稳定|稳健|稳当)$/,'低波动')
    .replace(/^(?:股价|每股价格|收盘价)(?:低|便宜)$/,'低价股')
    .replace(/^(?:公司)?(?:经营|业绩|生意|经营状况|盈利状况)(?:比以前|比过去|比之前|在|有|有所|越来越|逐渐|明显)?(?:更好|好|好点|变好|起色|好转|改善)(?:了|些)?$/,'经营改善')
    .replace(/^(?:估值|市盈率)(?:不太贵|不贵|别太高|别太贵|适中|公道)$/,'估值合理')
    .replace(/^(?:净资产收益率|ROE)高$/i,'高ROE')
    .replace(/^(?:年化)?波动率?[低小]$/,'低波动')
    .replace(/^(?:最大)?回撤[低小]$/,'低回撤')
    .replace(/^(?:市盈率|估值)低$/,'低估值')
    .replace(/^(?:还是|剩下的?|其余的?)(?:筛选?|挑|看|选|找)(?=.+)/,'')
    .replace(/^(?:把|将)?(.+?)的(?:要求|条件|限制)(?:给)?(?:去掉|取消|删除|移除)$/,'去掉$1')
    .replace(/(同比|增速|增长|增幅)(?:要|得)?超(?=[\d百分之一二两三四五六七八九十])/g,'$1超过')
    .replace(/(回撤|波动率|年化波动率)控制在(?=[\d一二三四五六七八九十]+%以内)/g,'$1')
}

export function compileIntent(text,previous=[],industries=[]){
  if(typeof text!=='string'||!text.trim()||text.length>400)return parseRequest(text,previous,industries)
  const raw=text.normalize('NFKC').replace(/[\s\u200B-\u200F\uFEFF]/g,'')
  if(/(?:肯定|必定|保证|确保|一定|绝对|承诺|稳稳|包你|决不|完全不会).{0,12}(?:亏|赔|套牢|损失|回本|赚钱|挣钱|盈利|翻番|翻倍)|(?:给|帮|替).{0,6}(?:定|配|建议|分配).{0,6}仓位|(?:推荐|给出|告诉我).{0,8}(?:进场|出场|建仓|止盈|清仓|止损)/.test(raw))
    return guard('不提供交易建议、涨跌预测或收益承诺，请改用可核验的历史条件。',true)
  const prior=Array.isArray(previous)?previous:previous?.rules||[]
  const finance=normalizeFinance(raw.replace(/([元倍%\d])[,;](?:含|包括|包含)(?:两头|两端|两个端点|两边)(?=[,;。!?]|$)/g,'$1,两个端点都算'))
  const answer=parseRequest(text,previous,industries)
  if(answer.blocked&&!(raw.includes('涨多少')&&!finance.includes('涨多少')))return answer
  // Ensure a short industry name inside a longer one does not count twice.
  // An understood stock condition must not silently broaden the industry.
  const sectors=[...new Set([...industries].map(i=>typeof i==='string'?i:i.industry).concat(['地产','房地产','券商']))]
    .filter(x=>typeof x==='string'&&/^[\p{L}\d]{1,20}$/u.test(x)).sort((a,b)=>b.length-a.length)
  const sectorPattern=new RegExp('(?:'+sectors.join('|')+')','g')
  const mentioned=[...new Set(raw.match(sectorPattern)||[])].map(x=>({房地产:'地产',券商:'证券'}[x]||x))
  const covered=result=>mentioned.every(name=>[...result.scope.include,...result.scope.exclude].includes(name))||
    (prior.length&&result.scope.operation==='replace'&&/不要.+了,只看/.test(raw)&&result.scope.include.length>0)
  const missingScope=!answer.issues.length&&!covered(answer)
  // A restated metric plus an explicit additional request can refine an
  // existing strategy. Recompile the edit to preserve unrelated rules.
  if(prior.length&&/[,;](?:还要|还得|再加上|还希望)/.test(raw)&&
    !answer.blocked&&!/(?:重新|重来|新策略|清空|换一批|换一组)/.test(raw)){
    const pieces=finance.split(/[,;](?:还要|还得|再加上|还希望)/)
    const first=parseRequest(pieces[0],[],industries)
    if(!first.issues.length&&first.rules.length===1&&prior.some(p=>p.field===first.rules[0].field)&&first.scope.operation==='keep'){
      const edit=parseRequest('把'+pieces[0].replace(/(?:得|要)?(?=超过|低于|高于|不低于|不高于|大于|小于)/,'改成')+'，再加'+pieces.slice(1).join('，再加'),previous,industries)
      if(!edit.blocked&&!edit.issues.length&&edit.mode==='edit'&&covered(edit))return edit
    }
  }
  if(!answer.issues.length&&!missingScope){
    if(answer.mode==='edit'&&!prior.length&&/[,;、]再加/.test(raw))return {...answer,mode:'replace'}
    return answer
  }
  if(/或者|要么|二选一|任一|任选|择一|至少一条|满足其一|[|∨]|或(?!等于)/.test(raw))return answer
  const split=finance
    .replace(/(营收|营业收入|净利润|归母净利润)在(?:增长|上升)(?=、|[,。!?]|的|$)/g,'$1同比>0%')
    .replace(/^(?:这里面|其中|这些里|在这之中|上面这些)(?:再)?(?=剔除|排除|去掉|只看|去除)/,'')
    .replace(/(市盈率|股价|收盘价|波动率|回撤|ROE|PE)上限(?:改成|改为|调为|调整到)(?=不超过|低于|不高于|小于|至多|<|≤)/gi,'$1改成')
    .replace(/(市盈率|股价|收盘价|波动率|回撤|ROE|PE)下限(?:改成|改为|调为|调整到)(?=不低于|高于|不小于|大于|至少|>|≥)/gi,'$1改成')
    .replace(/(营收|营业收入|归母净利润|净利润)(?:和|与|以及|及)(营收|营业收入|归母净利润|净利润)(?:同比)?(?:均|都)(?:有|在|是)?(?:同比)?(?:增长|上升|正增长)(?:的)?(?=[,;。!?]|(?:公司|股票|个股|企业)?(?:都)?(?:有哪|有吗|有几|有多少)|$)/g,'$1同比>0%,$2同比>0%')
    .replace(/(净利润|归母净利润|利润)(?:最近|过去)?连续(?:两|2|二)年(?:都|均)(?:在|有)?(?:增长|上涨|涨|上升)(?:的)?(?=[,;。!?]|$)/g,'连续两年净利润同比>0%')
    .replace(/(股价|市盈率|PE|收盘价|波动率|ROE)(?:还得|还要|也要|也得|得)(?=高于|低于|不超|大于|小于|至少|不高|不低)/gi,'$1')
    .replace(new RegExp('('+sectors.join('|')+')(股|行业|板块)?(?:就|先)?(?:算了|不考虑了|不要了|不要啦)(?=[,;。!?]|$)','g'),'排除$1')
    .replace(new RegExp('('+sectors.join('|')+')(股|行业|板块)?(?:有|中有|有没有|里有)(?=股价|价格|估值|净资产|营业|现金流|营收|业绩|盈利|回撤|年化|走势|波动|市盈率|PE|ROE)','gi'),'只看$1,')
    .replace(/((?:最近|过去|近)?(?:20|二十)(?:个)?(?:交易日|天|日))[,;](?=最大回撤|回撤|年化波动率|波动率|放量下跌)/g,'$1')
    .replace(/(排除|剔除|不要|不选|不考虑)所有的?/g,'$1')
    .replace(/^(?:在)?(?:原来|上述|之前|刚才|以上)的?基础上[,;](?=再加|剔除|排除|去掉|增加|只看)/,'')
    .replace(/^(?:改为|改成|换成)(?=只看|只选|只要|仅限)/,'')
    .replace(/^(?:不要|去掉)(.+?)(?:的)?(?:条件|要求|限制)了?(?=[,;。]|$)/,'去掉$1')
    .replace(/(?:低PE|低估值|高ROE|高净资产收益率|低价股|低回撤|低波动)(?=低PE|低估值|高ROE|高净资产收益率|低价股|低回撤|低波动)/gi,'$&,')
    .replace(/(股|行业|板块)?(里面|里|中)(?:帮我)?(?:看一下|查一下|看下|查下|看看|选出|找出|筛一下|筛选出|挑一下)/g,'$1$2')
    .replace(/这(?:一)?块(?:儿)?(?=[,;。]|$)/g,'板块')
    .replace(/、(?=(?:加权|年化|静态|市盈率|营收|净资产|ROE|回撤|走势|波动|估值|归母|股价|收盘|最大回撤|经营|现金流|PE))/ig,',')
  const cleaned=split.split(/[,;!?。]+/).filter(Boolean).map(tidy).filter(Boolean).join('，')
  const attempts=[contextualize(finance,previous,industries),contextualize(cleaned,previous,industries),cleaned,finance]
  for(const sentence of new Set(attempts)){
    if(!sentence||sentence===raw)continue
    const result=parseRequest(sentence,previous,industries)
    if(result.blocked)return result
    if(result.issues.length||!covered(result))continue
    // A low price or low volatility in another clause must never change
    // a neutral PE calibration from P75 to P50. Only use its own words.
    const originalParts=raw.split(/[,;!?。、]+/).filter(Boolean)
    const rules=result.rules.map(r=>prior.some(p=>p.field===r.field&&p.op===r.op&&p.value===r.value&&p.phrase===r.phrase)
      ||(r.phrase&&raw.includes(r.phrase))?r:{...r,phrase:(r.field==='pe'&&r.implicit?
        originalParts.find(p=>/估值|市盈率|PE/i.test(p))||r.phrase:text)})
    return {...result,rules,mode:!prior.length&&/[,;、]再加/.test(raw)?'replace':result.mode}
  }
  if(missingScope)return guard('行业范围可能不完整，请分开写明要纳入或排除的行业，以及需要的指标。')
  return answer
}
