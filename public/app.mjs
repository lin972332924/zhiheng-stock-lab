import {metrics,checkRules,loadSnapshot,enrich,evaluate,diff,validateSnapshot} from './engine.mjs'
import {compileIntent} from './language.mjs'
import {mergeSnapshot} from './merge.mjs'
import {enrichUniverse} from './research.mjs'
import {inferLocal} from './localai.mjs'
import {playbackBody} from './playback.mjs'
import {unrestricted,changeScope,cleanScope,inScope,describeScope,recalibrate,scopeBody,historyBody,moreEvidence} from './workflow.mjs'
import {quantile,calibrate,stress} from './analysis.mjs'
import {esc,icon,sym,fmt,label,formatValue,states,candidates,repair,scenario,plot} from './explain.mjs'
import {stockBody,stressBody} from './evidence.mjs'

const $=s=>document.querySelector(s)
const dialog=$('#dialog'), input=$('#intent')
const samples=['经营改善、估值合理、走势相对稳定','高 ROE、低回撤','市盈率上限调到15倍','市盈率大于30倍且小于15倍','帮我找一些最近两年盈利质量持续改善、现金流充裕、估值低于行业中位数，而且最近一个月没有明显放量下跌的公司，排除银行和地产','现金流充裕，估值低于行业中位数，近20日没有放量下跌','只看白酒和家电','排除银行','最近两年净利润连续增长，现金流充裕，排除银行']
const fields=['profit','revenue','pe','vol','drawdown','roe','price','growth2','cash','cashDelta','peer','hist','events'], key='zhiheng.strategies.v1'
const icons={cash:'layers',cashDelta:'chart-column',growth2:'trending-up',events:'activity',hist:'chart-spline',peer:'scale',profit:'trending-up',pe:'scale',vol:'activity',drawdown:'chart-spline',price:'chart-column',revenue:'chart-no-axes-combined',roe:'layers'}
const opts=(arr,val)=>arr.map(([v,t])=>`<option value="${esc(v)}"${String(v)===String(val)?' selected':''}>${esc(t)}</option>`).join('')
const select=(name,attr,html)=>`<label class="select"><select aria-label="${name}" ${attr}>${html}</select>${icon('chevron-down',14)}</label>`
const hits=rs=>rs.filter(r=>r.status==='in')
const names=codes=>codes.map(c=>esc(full.rows.find(r=>r.code===c)?.name||c)).join('、')
const same=(a,b)=>a.length===b.length&&a.every((r,i)=>r.field===b[i].field&&r.value===b[i].value&&r.op===b[i].op)
const getSaved=()=>{try{const list=JSON.parse(localStorage.getItem(key)||'[]');return Array.isArray(list)?list.filter(s=>s&&typeof s.name==='string'&&Array.isArray(s.rules)&&s.rules.length<=12&&!checkRules(s.rules).length&&s.rules.every(r=>['basis','phrase'].every(k=>r[k]==null||typeof r[k]==='string'))):[]}catch{return []}}
let full,all=[],size=new URLSearchParams(location.search).get('pool')==='24'?24:48
let scope=unrestricted(),baseScope=unrestricted(),baseSize=size,log=[],serial=0
let cost=10,eligible=false,proposal=null,modelRequest=0,modelBusy=false
let receipt=null,baseReceipt=null
const scoped=(all,s)=>all.filter(row=>inScope(row,s))
const switched=()=>size!==baseSize||JSON.stringify(scope)!==JSON.stringify(baseScope)
const pool=n=>({...full,rows:full.rows.slice(0,n)})
const baseline=()=>evaluate(scoped(baseSize===size?all:enrichUniverse(pool(baseSize)),baseScope),base)
function syncScope(next=scope,n=size){
  size=n===24?24:48
  scope=cleanScope(next);source=pool(size);all=enrichUniverse(source)
  rows=scoped(all,scope)
  selected=selected.filter(code=>rows.some(r=>r.code===code))
  $('#asof').innerHTML=`${icon('clock-3',15)} 历史快照 · ${source.asOf}<span class="dot"></span>沪深 ${size} 只 ${icon('chevron-down',14)}`
}
function editScope(next,n=size){
  syncScope(next,n);update(recalibrate(rules,rows));choosePool()
}
function choosePool(){if(source)modal('调整筛选范围',scopeBody(all,scope,size,rows))}
function playback(reset=false){
  if(issues.length||mode!=='normal'||!source||input.value.trim()!==text.trim())return toast('请先解析有效条件并恢复真实快照')
  if(reset){cost=10;eligible=false}
  modal('历史回放 · 单窗口',playbackBody(ctx(),cost,eligible),'wide')
}
function openVersion(s){
  if(!source||mode!=='normal')return toast('请先恢复真实快照')
  try{
    syncScope(s.scope||unrestricted(),s.size||24)
    text=input.value=String(s.text||s.name);receipt=copy(s.receipt??null);parsed=[];dismiss();$('#ask').classList.remove('pending')
    update(recalibrate(copy(s.rules),rows),0)
  }catch{toast('版本内容不完整，无法载入')}
}
let beforeDemo=null,requestNumber=0
let saved=getSaved(),source,rows=[],mode='normal',fault='',rules=[],base=[],baseText='',text='',parsed=[],dirty=true,active=1,selected=[],undo=null
let results=[],sensitivity=null,issues=[],tab='in',query='',sortBy='',desc=false,displayCurve=null,change=null,toastTimer
const ctx=()=>({rows,rules,results,sensitivity,source,dirty})
const copy=obj=>structuredClone(obj)
function toast(msg){ const t=$('#toast');t.hidden=false;t.textContent=msg;clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.hidden=true,2800) }
function modal(title,body,cls=''){
  dialog.className=cls
  dialog.innerHTML=`<div class="modalhead"><h2 id="dialog-title">${esc(title)}</h2><button aria-label="关闭" data-act="close" class="iconbtn">${icon('x',21)}</button></div><div class="modalbody">${body}</div>`
  if(!dialog.open)dialog.showModal()
  dialog.querySelector('.modalbody').scrollTop=0
}
function dismiss(){if(dialog.open)dialog.close()}
function clearView(){tab='in';query='';sortBy='';desc=false;change=null}
function parse(value,proof=null){
  if(!source||fault)return toast('请先恢复真实快照')
  receipt=proof
  input.value=value
  $('#ask').classList.remove('pending')
  const out=compileIntent(value,copy(rules.length&&!parsed.length?rules:base),all.map(r=>r.industry))
  if(!out.blocked&&!out.issues.length)syncScope(changeScope(scope,out.scope,out.mode==='edit'))
  text=value;parsed=out.blocked?['超出研究范围。'+out.issues.join(' ')]:out.issues
  rules=recalibrate(calibrate(out.rules,rows),rows)
  active=Math.max(0,rules.findIndex(r=>['pe','peer'].includes(r.field)))
  if(out.mode==='edit'){
    const i=rules.findIndex(r=>!base.some(b=>same([r],[b])))
    if(i>=0)active=i
  }
  dirty=true;clearView();render()
  const idx=rules.findIndex(r=>r.implicit&&['vol','drawdown'].includes(r.field)&&/回落|高点|峰谷|回吐/.test(r.phrase))
  if(idx!==-1&&!issues.length)method(idx)
}
function restore(){
  $('#ask').classList.remove('pending')
  if(!base.length){syncScope(unrestricted());return parse(samples[0])}
  receipt=copy(baseReceipt)
  syncScope(baseScope,baseSize)
  parsed=[];rules=copy(base);text=input.value=baseText;dirty=false
  active=Math.max(0,rules.findIndex(r=>r.field==='pe'))
  clearView();render()
}
function apply(){
  if(issues.length||fault)return
  if(input.value.trim()!==text.trim()){parse(input.value.trim());return toast('描述已改变，请核对新的条件并确认')}
  if(base.length&&(switched()||!same(rules,base))){
    undo={rules:copy(base),text:baseText,receipt:copy(baseReceipt),scope:copy(baseScope),size:baseSize}
    change=diff(baseline(),results)
  }
  base=copy(rules);baseText=text;baseReceipt=copy(receipt);dirty=false
  baseScope=copy(scope);baseSize=size
  if(mode==='normal'){
    log.unshift({id:++serial,text,receipt:copy(receipt),rules:copy(rules),scope:copy(scope),size,codes:hits(results).map(r=>r.code)})
    log.length=Math.min(log.length,12)
  }
  render();toast('已确认条件，入选 '+hits(results).length+' 只')
}
function update(next,index=active){
  rules=next;dirty=true;active=Math.max(0,Math.min(index,rules.length-1))
  clearView();render()
}
function modify(i,attr,value,editing=false){
  const r=rules[i];if(!r)return
  if(attr==='field'){
    const mapped=calibrate([{field:value,implicit:true,phrase:metrics[value].label,ambiguous:true}],rows)[0]
    return update(rules.with(i,mapped),i)
  }
  rules[i]={...r,[attr]:value,implicit:false,ambiguous:false,basis:'手动调整'}
  active=i;dirty=true;clearView()
  if(editing){ const tag=$('[data-act="basis"][data-i="'+i+'"] .basis');if(tag)tag.textContent='手动调整' }
  render(editing)
}
function invalid(msg){return `<div class="empty">${icon('circle-alert',25)}<b>${esc(msg)}</b><span>请核对条件或数据后重试</span></div>`}
function delta(chg){
  if(!chg)return ''
  return `<div class="deltas">${chg.added.length?`<span class="ok">新增 ${chg.added.length} 只 · ${names(chg.added)}</span>`:''}${chg.removed.length?`<span class="warn">退出 ${chg.removed.length} 只 · ${names(chg.removed)}</span>`:''}${!chg.added.length&&!chg.removed.length?'入选名单未变':''}</div>`
}
function notices(){
  const faults=fault?[fault]:issues
  $('#notices').innerHTML=(mode!=='normal'?`<div class="banner warnbg">${icon('triangle-alert')}<div>异常演练 · ${mode==='missing'?'已隐藏美的集团的基本每股收益。':mode==='offline'?'模拟接口不可用。':'模拟行情统计量冲突。'}禁止保存和导出。</div><button data-act="normal">恢复真实快照</button></div>`:'')+
    (!fault&&receipt&&!faults.length?`<div class="banner scopeNotice">${icon('sparkles',18)}<div>已采用本机模型草稿　${esc(receipt.original)}</div><button data-act="trace">查看推理记录</button></div>`:'')+
    (!fault&&(scope.include.length||scope.exclude.length||size===24)?`<div class="banner scopeNotice">${icon('layers',18)}<div>${size} 只样本 · ${esc(describeScope(scope))} · 当前 ${rows.length} 只 ${[...scope.include,...scope.exclude].filter(n=>!all.some(r=>r.industry===n)).map(n=>'　'+esc(n)+'在样本中为 0 只').join('')}</div><button data-act="scope">调整范围</button></div>`:'')+
    (faults.length?`<div class="banner bad">${icon('circle-alert',20)}<div><b>${fault?'无法使用数据':parsed.length?'需要补充说明':'暂不能执行'}</b>　${faults.map(esc).join('　')} ${!fault&&parsed.length&&!parsed[0].startsWith('超出研究范围')?'<button class="action" data-act="clarify">逐句澄清</button>':''}</div><button data-act="${fault?'reload':'cancel'}">${fault?'重新加载':'恢复上次条件'}</button></div>`:'')
}
function rulesPanel(editing){
  const pane=$('#conditions')
  if(!editing){
    const html=rules.map((r,i)=>`<div class="rule">
      <button class="origin" data-act="basis" data-i="${i}" title="查看「${esc(r.phrase)}」的转译依据与备选口径">
      <span class="metricIcon ${r.field}">${icon(icons[r.field],18)}</span><span class="phrase">${esc(r.phrase||'自定义')}</span></button>
      ${select('条件 '+(i+1)+' 指标',`data-prop="field" data-i="${i}"`,opts(fields.map(f=>[f,metrics[f].label]),r.field))}
      ${select('条件 '+(i+1)+' 运算符',`data-prop="op" data-i="${i}"`,opts(['>=','>','<=','<','='].map(op=>[op,sym(op)]),r.op))}
      <label class="number ${r.field==='cashDelta'?'longUnit':''}"><input type="number" step="any" inputmode="decimal" data-prop="value" data-i="${i}" aria-label="条件 ${i+1} 阈值" value="${r.value??''}"><span>${metrics[r.field].unit}</span></label>
      <button data-act="basis" class="why" data-i="${i}" aria-label="条件 ${i+1} 的校准依据"><span class="basis">${esc(r.basis)}</span>${icon('chevron-down',13)}</button>
      <button class="iconbtn remove" aria-label="删除条件 ${i+1}" data-act="remove" data-i="${i}">${icon('x',16)}</button></div>`).join('')
    pane.innerHTML=`<div class="paneltop"><h2>筛选条件 <small>${rules.length}</small></h2><span class="sub">全部满足</span><button data-act="scope" class="scopeLink">${icon('sliders-horizontal',14)} ${rows.length} 只 · 范围</button><div class="spacer"></div><button class="action" data-act="add" ${parsed.length||rules.length>=12?'disabled':''}>${icon('plus',16)} 添加条件</button></div>
    <div class="rulelist">${html||`<div class="empty">${icon('sliders-horizontal',24)}${parsed.length?'请修改上方描述，重新解析':'请添加筛选条件'}</div>`}</div><div id="rulefoot" class="panelbottom"></div>`
  }
  const ambiguous=rules.filter(r=>r.ambiguous).length
  $('#rulefoot').innerHTML=`<button class="method" data-act="method">${icon(dirty?'circle-help':'circle-check',16)}${dirty&&ambiguous?`${ambiguous} 项解释待确认`:dirty?'查看转译依据':'已确认 · 查看依据'}</button><span class="spacer"></span>
    <button class="quiet" data-act="${dirty?'cancel':undo?'undo':'reset'}">${icon('rotate-ccw',15)}${dirty&&base.length?'取消修改':!dirty&&undo?'撤销':'重置'}</button>
    <button class="primary" data-act="${dirty?'apply':'save'}" ${issues.length||!dirty&&mode!=='normal'?'disabled':''}>${icon(dirty?'check':'bookmark',16)}${dirty?'确认筛选':'保存策略'}</button>`
}
function impact(){
  const panel=$('#impact')
  if(issues.length){panel.innerHTML=invalid('条件修正后可查看敏感度');return}
  const r=rules[active]
  const pick=select('敏感度分析指标','id="axisPick"',opts(rules.map((a,i)=>[i,metrics[a.field].label+(rules.filter(b=>b.field===a.field).length>1?' '+sym(a.op)+a.value:'')]),active))
  displayCurve=plot(rows,rules,active)
  const {svg,min,max}=displayCurve||{}
  const equalChoices=r.op==='='?[...new Set(rows.map(a=>a[r.field]).filter(Number.isFinite))].sort((a,b)=>a-b).slice(0,8).map(v=>{
    const trial=scenario(rows,rules,active,v)
    return trial?`<button class="choice ${r.value===v?'selected':''}" data-act="equal" data-k="${v}">${fmt(v,r.field==='events'?0:2)}${metrics[r.field].unit} · ${trial.count} 只</button>`:''
  }).join(''):''
  const robust=sensitivity&&sensitivity.total>1
  const total=hits(results).length
  panel.innerHTML=`<div class="paneltop"><h2>条件敏感度</h2><button class="iconbtn" data-act="stress" aria-label="查看条件敏感度计算方法">${icon('info',16)}</button><span class="spacer"></span>${pick}</div>
    <div class="charthead"><span><b>${total}</b> 只入选</span><span class="hint">${displayCurve?'拖动图表试算':''}</span><span class="tone">${metrics[r.field].label} ${sym(r.op)} ${r.value}${metrics[r.field].unit}</span></div>
    ${displayCurve?`<div class="graph" id="graph">${svg}<input aria-label="移动阈值试算" type="range" id="threshold" min="${min}" max="${max}" step="${r.field==='events'?1:0.01}" value="${r.value}"></div>`:`<div class="empty">${r.op==='='?'等值只命中精确值，点击观测值试算':'其余条件下无可用观测值'}<div class="chips">${equalChoices}</div></div>`}
    <div class="panelbottom"><span class="robust">${icon('shield-check',17)}${robust?`<b>${sensitivity.core.length} 只</b>在 ${sensitivity.total} 种组合下均入选`:rules.length>6?'联合检验最多支持 6 项':'仅有当前一种可行组合'}</span><button data-act="stress" class="action">检验详情${icon('chevron-right',15)}</button></div>`
}
function render(editing=false){
  $('#savedCount').textContent=saved.length?` (${saved.length})`:''
  if(fault||!source){issues=[fault||'数据不可用'];results=[];notices();$('#conditions').innerHTML=invalid('快照未通过校验');$('#impact').innerHTML='';$('#results').innerHTML='';return}
  issues=parsed.length?parsed:!rows.length?['该范围没有样本，请点击「范围」重新选择行业或股票池。']:rules.length>12?['最多支持 12 条条件。']:checkRules(rules)
  results=issues.length?[]:evaluate(rows,rules)
  sensitivity=issues.length||rules.length>6?null:stress(rows,rules)
  notices();rulesPanel(editing);impact();resultPanel()
}
function improvementTrial(){
  const i=rules.findIndex(r=>r.field==='profit'&&r.value===0&&r.op==='>')
  if(i===-1||rules.some(r=>r.field==='growth2'))return null
  const next=rules.with(i,{...rules[i],field:'growth2',basis:'连续正增',implicit:false,ambiguous:false})
  const comparison=evaluate(rows,next)
  const lost=hits(results).filter(a=>!hits(comparison).some(b=>a.code===b.code))
  return {next,i,comparison,lost}
}
function explainPersistence(){
  const trial=improvementTrial()
  if(!trial)return
  const {comparison,lost}=trial
  modal('单年增长能持续两年吗？',`<div class="callout"><b>将利润正增长改为连续两年正增长</b><p>其他条件保持不变，入选 ${hits(results).length} → ${hits(comparison).length} 只。单年增长可能受低基数影响，不能据此断定持续改善。</p></div>
  <h3>会退出的公司</h3><div class="scroll"><table class="mini"><thead><tr><th>公司</th><th>2024 年同比</th><th>2025 年同比</th><th>改后判断</th></tr></thead><tbody>${lost.map(r=>`<tr><td><button class="action" data-act="stock" data-k="${r.code}">${esc(r.name)}</button></td><td>${Number.isFinite(r.growth24)?fmt(r.growth24)+'%':'不可比'}</td><td>${formatValue(r,'profit')}</td><td>${states[comparison.find(s=>s.code===r.code).status]}</td></tr>`).join('')}</tbody></table></div>
  <p class="muted">2024 年同比按同份年报的 2023、2024 年归母净利润重算。双年度检验描述历史，不能判断下一年。</p>
  <div class="end"><button class="secondary" data-act="close">保持原口径</button><button class="primary" data-act="growthTrial">试算连续两年增长</button></div>`)
}
function resultPanel(){
  const panel=$('#results')
  if(issues.length){panel.innerHTML=invalid('本次没有生成筛选结果');return}
  const d=dirty?(base.length&&(switched()||!same(base,rules))?diff(baseline(),results):null):change
  const alt=improvementTrial()
  const tabs=Object.keys(states).map(k=>`<button class="tab ${tab===k?'chosen':''}" data-act="tab" data-k="${k}">${states[k]} <b>${results.filter(r=>r.status===k).length}</b></button>`).join('')
  panel.innerHTML=`<div class="resulttop"><h2>${dirty?'筛选预览':'筛选结果'}</h2>
  <div class="tabs">${tabs}</div><div class="spacer"></div>
  <label class="find">${icon('search',16)}<input id="find" placeholder="查名称或代码" aria-label="查名称或代码" value="${esc(query)}" maxlength="30"></label>
  <button class="secondary" data-act="compare" id="compare">${icon('git-compare-arrows',16)}对比 ${selected.length?`(${selected.length})`:''}</button>
  <button class="iconbtn" data-act="export" aria-label="导出核验记录" title="${dirty?'请先确认筛选':'导出全部判断及来源 JSON'}" ${mode!=='normal'||dirty?'disabled':''}>${icon('download',19)}</button></div>
  ${d?`<div class="changed"><b>相对上次确认</b>${delta(d)}</div>`:''}
  ${!d&&alt?.lost.length?`<div class="changed insight">${icon('chart-no-axes-combined',16)}<span>如果“经营改善”要求连续两年利润增长，入选将从 <b>${hits(results).length}</b> 只变为 <b>${hits(alt.comparison).length}</b> 只。</span><button class="action" data-act="persistence">查看差异 ${icon('chevron-right',14)}</button></div>`:''}
  <div id="table"></div>`
  table()
}
function table(){
  const list=query.trim()?results.filter(r=>(r.code+r.name).toLowerCase().includes(query.trim().toLowerCase())):results.filter(r=>r.status===tab)
  const cols=[...new Set([...rules.map(r=>r.field),'price'])].slice(0,5)
  const passes=r=>r.checks.filter(c=>c.state==='pass').length
  list.sort((a,b)=>{
    if(sortBy){
      const val=r=>sortBy==='stable'?sensitivity.passes[r.code]:r[sortBy]
      if(val(a)==null||val(b)==null)return (val(a)==null)-(val(b)==null)
      return (val(a)-val(b))*(desc?-1:1)
    }
    return passes(b)-passes(a)||a.code.localeCompare(b.code)
  })
  const head=(f,t)=>`<th class="num"><button data-act="sort" data-k="${f}">${t}${sortBy===f?(desc?' ↓':' ↑'):icon('chevrons-up-down',13)}</button></th>`
  const tr=list.map(row=>{
    const checked=selected.includes(row.code)
    const sure=sensitivity?.passes[row.code]
    return `<tr data-code="${row.code}" class="${checked?'checked':''}">
    <td><input type="checkbox" data-stock="${row.code}" aria-label="对比${esc(row.name)}" ${checked?'checked':''}></td>
    <td><button class="stock" data-act="stock" data-k="${row.code}">${esc(row.name)}<small>${row.code}</small></button></td>
    <td class="industry">${esc(row.industry)}</td>
    ${cols.map(f=>{const state=row.checks.find(c=>c.field===f&&c.state!=='pass')?.state
      return `<td class="num ${state||''}">${state?icon(state==='missing'?'circle-help':'circle-x',14):''}${f==='price'?fmt(row.price):formatValue(row,f)}</td>`}).join('')}
    ${sensitivity?`<td class="num"><span class="spark" title="在 ${sensitivity.total} 组邻近阈值中通过 ${sure} 组"><span class="meter"><i style="width:${100*sure/sensitivity.total}%"></i></span>${sure}/${sensitivity.total}</span></td>`:''}
    <td><span class="badge ${row.status}">${icon(row.status==='in'?'circle-check':row.status==='out'?'circle-x':'circle-help',14)}${row.status==='in'?'入选':row.status==='unknown'?'待核实':`${row.checks.filter(c=>c.state==='fail').length} 项未过`}</span></td>
    <td><button data-act="stock" data-k="${row.code}" class="detail">看依据 ${icon('chevron-right',15)}</button></td></tr>`
  }).join('')
  $('#table').innerHTML=(query?`<div class="searchnote">已跨入选、排除和待核实三个分组搜索，共 ${list.length} 只。<button data-act="clear">清空搜索</button></div>`:'')+
    (list.length?`<div class="scroll"><table class="stocklist"><thead><tr><th></th><th>股票名称</th><th>行业</th>${cols.map(f=>head(f,metrics[f].label+(f==='price'?' (元)':''))).join('')}${sensitivity?head('stable','组合通过数'):''}<th>判断</th><th>解释</th></tr></thead><tbody>${tr}</tbody></table></div>`:
    `<div class="empty">${icon('scan-search',26)}<b>${query?'没有匹配的名称或代码':tab==='unknown'?'没有因数据不足而无法判断的样本':tab==='in'?'没有股票同时满足全部条件':'没有被排除的样本'}</b>${tab==='in'&&!query?'<button class="action" data-act="stress">检查限制最强的条件</button>':tab==='unknown'&&!query?'<button class="action" data-act="data">查看缺失值处理或演练异常</button>':''}</div>`)
}
const explanations={
  cash:'100% 代表当年经营净现金流至少覆盖归母净利润。两者合并范围存在差异，金融业不作该比较。',
  cashDelta:'覆盖率上升用于描述现金转化改善。低利润基数会放大变化，需对照两年利润和现金流读数。',
  growth2:'两年较低增速仍大于零，意味着两年均增长。基数非正时不据此认定持续改善。',
  events:'将“明显”具体化为日跌幅至少 2% 且成交量为此前五日均量的 1.5 倍及以上。这是可检验的事件定义，不能推断资金意图。',
  peer:'零代表样本同行的静态 PE 中位数，负值为折价。同行组有效正 PE 少于 3 时不作比较。',
  hist:'衡量近期收盘价相对位置。样本含当天，计入以前与当日相等的收盘价。',
  profit:'用年度归母净利润正增长近似经营改善。一次性损益也能推高利润，可换成营收增速验证。',
  revenue:'营业收入增长对应业务规模扩大，不能单凭收入判断盈利质量。',
  pe:'“合理”暂定排除样本中估值最高的四分之一。选择 P75 是可修改的假设，跨行业市盈率差异较大，不代表内在价值。',
  vol:'用样本中位数区分相对高低。若你关心从峰值下跌的幅度，可换用最大回撤。',
  drawdown:'最大回撤衡量窗口内峰谷损失，数值越小，回撤越浅。它不描述日常波动频率。',
  price:'价格高低仅相对于这批样本，不能推导估值是否便宜。',
  roe:'用高于样本上四分位的年报加权净资产收益率表示较强的盈利能力。杠杆也会影响 ROE。'
}
function method(index=null){
  const body=rules.map((r,i)=>{
    if(index!=null&&index!==i)return ''
    const vals=rows.map(a=>a[r.field]).filter(Number.isFinite).sort((a,b)=>a-b)
    const alt=candidates(rows,rules,i)
    const q=/P(25|50|75)$/.exec(r.basis)
    const h=q?(vals.length-1)*(+q[1]/100):0
    const derived=q&&vals.length?`<p class="math">${vals.length} 个有效值从小到大排列。${esc(q[0])} 的位置为第 ${+(1+h).toFixed(3)} 位，在 ${fmt(vals[Math.floor(h)],5)} 与 ${fmt(vals[Math.ceil(h)],5)} 之间线性插值，结果为 ${fmt(quantile(vals,+q[1]/100),5)}${metrics[r.field].unit}，阈值保留两位小数。</p>`:''
    return `<div class="box"><h3>“${esc(r.phrase)}”　${esc(label(r))}</h3><p>${esc(r.basis)} · ${metrics[r.field].formula}</p><p class="muted">${r.implicit||r.basis==='正增长'||q||['营现覆盖','覆盖率改善','同行中位','近41日','近20日','连续正增'].includes(r.basis)?explanations[r.field]:r.ambiguous?'数字沿用原文，比较方向需要确认。':'按显式指定的比较方向和数值执行。'}</p>${derived}
    <div class="chips">${alt.map((a,j)=>`<button class="choice ${same([a.rule],[r])?'selected':''}" data-act="choice" data-i="${i}" data-k="${j}">${esc(a.basis)} · ${sym(a.rule.op)} ${a.rule.value}${metrics[a.rule.field].unit}　${a.count} 只</button>`).join('')}</div></div>`
  }).join('')
  modal('确认你的意思',`<p class="muted">点击备选口径可立即试算。入选数按其他条件不变计算，P25、P50、P75 使用当前范围内筛选前的有效值。同行中位数按所选股票池计算。</p><div class="stack">${body}</div><div class="end"><button class="secondary" data-act="close">继续编辑</button><button class="primary" data-act="apply" ${issues.length?'disabled':''}>确认筛选</button></div>`)
}
function clarify(){
  const pieces=text.split(/[，,。；;\n]+/).map(t=>t.trim()).filter(Boolean)
  if(!pieces.length)return help()
  const templates=['经营改善','营收增长','最近两年净利润连续增长','现金流充裕','估值合理','低估值','估值低于行业中位数','走势相对稳定','低回撤','高 ROE','近20日没有放量下跌','市盈率低于20倍','只看白酒和家电','排除银行']
  const fragments=pieces.map((p,i)=>{
    const out=compileIntent(p,base,all)
    const reason=out.issues.length?out.issues.join(' '):'单独可解析，仍需检查合并后的语义和范围。'
    return `<div class="box"><h3>第 ${i+1} 段 · ${esc(p)}</h3><p class="${out.issues.length?'warning':'muted'}">${esc(reason)}</p>
      <label class="block">修改表述<input maxlength="240" id="piece${i}" data-fragment value="${esc(p)}"></label>
      ${select('替换第 '+(i+1)+' 段',`data-example="${i}"`,opts([['','选择一种替代表述…'],...templates.map(t=>[t,t])],''))}</div>`
  }).join('')
  modal('逐句澄清',`<p>当前描述未执行。可改写对应句子，或主动选择替代表述。合并后将重新解析所有条件。涉及“或”的条件请分别保存为两个策略。</p><div class="stack">${fragments}</div><p id="fragmentError" role="status"></p><div class="end"><button class="secondary" data-act="close">返回</button><button class="primary" data-act="rewrite">合并并重新解析</button></div>`)
}
const seconds=ms=>(ms/1000).toFixed(2)+' 秒'
function traceBody(record){
  if(!Array.isArray(record?.trace)||record.trace.length>3)return '<p>当前无可用记录。</p>'
  const t=record.trace
  const sum=k=>t.reduce((a,x)=>a+Number(x[k]),0)
  return `<div class="callout"><b>模型草稿　${esc(record.draft)}</b><p>${esc(record.runtime)} · ${esc(record.model)}</p></div>
  <div class="scroll"><table class="mini"><thead><tr><th>原始片段</th><th>模型标签</th><th>生成耗时</th><th>输出 token</th></tr></thead><tbody>${t.map(x=>`<tr><td>${esc(x.input)}</td><td>${esc(x.label)}${x.attempts?.length===2?'<br><small>首次“'+esc(x.attempts[0].label)+'”未通过，已复核</small>':''}</td><td>${seconds(x.inferenceMs)}</td><td>${Number.isInteger(x.outputTokens)?x.outputTokens:'—'}</td></tr>`).join('')}</tbody></table></div>
  <p class="muted">初始化 ${seconds(sum('loadMs'))} · 生成与校验 ${seconds(sum('inferenceMs'))} · 全程 ${seconds(record.elapsedMs)}<br>${esc(record.generatedAt)} · ${t[0]?.warm?'复用页面内模型':'本页首次加载或重新加载，可能命中浏览器缓存'}</p>
  <p>每段均通过标签、主题及整句语法检查。模型只生成初始短语，手动修改以最终条件为准。</p>`
}
function localDraft(){
  if(!source||fault||mode!=='normal')return toast('请先恢复真实快照')
  proposal=null;modelRequest++
  const sample='生意越做越好，估值别太贵，走势别像坐过山车'
  modal('本机模型 · 口语转译',`<div class="callout"><b>Qwen2.5 0.5B · 浏览器本地推理</b><p>用逗号分隔最多三项经营、估值或走势偏好。数字、行业和追问请使用普通解析。</p></div>
  <label class="block">原话<input maxlength="150" autocomplete="off" id="spoken" value="${esc(input.value===samples[0]?sample:input.value)}"></label>
  <div class="chips"><button class="choice" data-act="utter">试用三项口语偏好</button></div>
  <details><summary>运行环境与隐私</summary><p>WebLLM 0.2.89 · Qwen2.5-0.5B-Instruct-q4f16_1-MLC。仅在点击后联网加载第三方程序、WASM 和模型权重。需支持 WebGPU 和 shader-f16，显存占用视设备而异。输入不发送给云端模型。保存策略或导出 JSON 时会保留本次原话及推理记录，请勿输入个人信息。</p></details>
  <p class="muted">首次联网下载数百 MB，初始化与首次推理可能超过 1 分钟。关闭将放弃草稿，已启动的下载或单段推理可能继续。</p>
  <div id="draftStatus" role="status"></div><div class="end"><button class="secondary" data-act="close">返回</button><button data-act="generate" class="primary">加载并转译</button></div>`)
}
async function generateDraft(){
  if(modelBusy)return toast('上一段仍在处理，请稍候再试')
  const status=$('#draftStatus'),btn=$('[data-act="generate"]'),field=$('#spoken')
  const original=field.value,id=++modelRequest
  const requestValid=()=>id===modelRequest&&dialog.open&&status.isConnected
  let phase='检查输入',current=0,total=0
  const start=performance.now()
  const draw=()=>{if(requestValid())status.textContent=(total?'第 '+current+' / '+total+' 段 · ':'')+phase+'　已用 '+seconds(performance.now()-start)}
  const progress=(msg,i,n)=>{phase=msg;current=i;total=n;draw()}
  const timer=setInterval(draw,500)
  modelBusy=true;btn.disabled=true;field.disabled=true
  try{
    const out=await inferLocal(original,progress,undefined,requestValid)
    if(!requestValid())return
    proposal=out
    status.innerHTML=traceBody(out)+`<button class="primary" data-act="proposal">使用草稿预览</button>`
    status.scrollIntoView({block:'nearest'})
  }catch(e){
    if(requestValid()){
      proposal=null
      status.innerHTML='<p class="warning">'+esc(e.message)+'　当前筛选未变。</p><button class="secondary" data-act="normalDraft">用普通解析检查原话</button>'
    }
  }
  finally{clearInterval(timer);modelBusy=false;btn.disabled=false;field.disabled=false}
}
function info(){
  modal('数据与口径',`<div class="callout"><b>知衡 3.0 · 固定历史样本 · 2026-12-18 收盘</b><p>沪深两市人工选取的 ${size} 家公司，覆盖家电、银行、医药等行业。行业是展示用简分类。样本偏向大型公司，不代表全 A 股或任何指数。</p></div>
  <h3>证据从哪里来</h3><p>2025 年报或摘要，按披露的上年可比数计算同比。行情采用 Stock Analysis 历史页的 Close，英为财情或 Yahoo Finance 历史页交叉核对。2026-11-20 至 12-18 共 21 个收盘价，均不复权。除息或股本变化会影响比较。</p>
  <p>数据固定在上述时点，未接入实时行情。点击每只股票的「看依据」可访问年报、行情原页和中间计算量。系统不使用未来数据填补空缺。</p>
  <details open><summary>字段、单位与公式</summary>${fields.map(f=>`<p><strong>${metrics[f].label}（${metrics[f].unit}）</strong>　${metrics[f].formula}</p>`).join('')}</details>
  <h3>异常处理演练</h3><p>任一条件明确失败即排除。其余条件满足但有缺失则待核实。重复记录、日期错配、财务或行情统计冲突会阻断执行。演练只修改内存中的副本。</p><div class="chips"><button class="secondary" data-act="missing">缺失 EPS</button><button class="secondary" data-act="conflict">数据冲突</button><button class="secondary" data-act="offline">接口失败</button></div>`)
}
function help(){
  modal('使用指南',`<div class="stack"><div class="box"><h3>从一句话开始</h3><p>描述经营、估值或波动偏好。点击原文或 P50、P75，选择你想用的指标，再确认筛选。每条条件之间用逗号分隔，全部满足才入选。</p><div class="chips">${[...samples,'营收同比至少10%，市盈率低于20倍','去掉波动率'].map((s,i)=>`<button class="choice" data-act="example" data-k="${i}">${s}</button>`).join('')}</div></div>
  <div class="box"><h3>检验条件是否有用</h3><p>点击敏感度图的横轴位置，或拖动图表调整阈值。确认一次策略后，任何试算都会列出相对它新增和退出的公司。检验详情会逐项移除条件，显示哪些条件实际影响了结果。</p><p>搜索股票名称可跨分组查看排除原因，勾选最多四只对比。确认后可保存到本机或导出 JSON 核验记录。</p></div>
  <div class="box"><h3>AI 能做什么</h3><p>本地中文字符特征与近邻分类器识别模糊短语，规则语法读取数字和方向。可用字段为${fields.map(f=>metrics[f].label).join('、')}。无法可靠识别时请改用明确指标。</p><p>可限定行业，支持追问增删条件。可选本机模型仅提出口语草稿。暂不支持实时行情、跨条件 OR、任意日期、价格预测或交易指令。所有股票判断由确定性引擎完成。</p></div></div>`)
}
function compare(){
  if(selected.length<2){
    const list=results.slice().sort((a,b)=>Number(b.status==='in')-Number(a.status==='in'))
    return modal('选择 2–4 只股票对比',`<div class="choose">${list.map(r=>`<label><input type="checkbox" data-stock="${r.code}" ${selected.includes(r.code)?'checked':''}>${esc(r.name)}<small>${states[r.status]}</small></label>`).join('')}</div><div class="end"><button class="primary" data-act="compare">开始对比</button></div>`)
  }
  const group=selected.map(code=>results.find(r=>r.code===code)).filter(Boolean)
  const line=(name,fn)=>`<tr><td>${name}</td>${group.map(r=>`<td>${fn(r)}</td>`).join('')}</tr>`
  modal('同口径对比',`<p class="muted">${source.asOf} · ${dirty?'按当前草稿试算':'已确认的策略'} · 点击名称查看原始证据</p><div class="scroll"><table class="mini compare"><thead><tr><th>股票</th>${group.map(r=>`<th><button class="action" data-act="stock" data-k="${r.code}">${esc(r.name)}</button></th>`).join('')}</tr></thead><tbody>
  ${line('判断',r=>`<span class="badge ${r.status}">${states[r.status]}</span>`)}
  ${rules.map((rule,i)=>line(esc(label(rule)),r=>`<span class="${r.checks[i].state}">${icon(r.checks[i].state==='pass'?'check':r.checks[i].state==='fail'?'x':'circle-help',15)} ${formatValue(r,rule.field)}</span>`)).join('')}
  ${sensitivity?line('组合通过数',r=>sensitivity.passes[r.code]+'/'+sensitivity.total):''}
  ${fields.filter(f=>!rules.some(r=>r.field===f)).map(f=>line(metrics[f].label,r=>formatValue(r,f))).join('')}
  </tbody></table></div><div class="end"><button class="secondary" data-act="unpick">清空选择</button><button class="primary" data-act="close">返回</button></div>`,'wide')
}
function pick(code,on){
  if(!on)selected=selected.filter(c=>c!==code)
  else if(!selected.includes(code)){
    if(selected.length>=4)return false
    selected.push(code)
  }
  resultPanel();return true
}
function saveDialog(){
  if(input.value.trim()!==text.trim()){parse(input.value.trim());return toast('已按新描述重新解析，请核对后确认')}
  if(dirty||issues.length||mode!=='normal')return toast('请先在真实快照上确认筛选')
  modal('保存策略',`<form id="saveForm"><label class="block">策略名称<input required maxlength="50" id="title" value="${esc(text.slice(0,50))}"></label><p>${rules.map(r=>esc(label(r))).join('　·　')}</p><p class="muted">保存至此浏览器，包括提问、阈值和快照日期。每次保存均新增一个版本。请勿输入个人信息。</p><div class="end"><button type="submit" class="primary">保存到本机</button></div></form>`)
}
function persist(list){
  try{localStorage.setItem(key,JSON.stringify(list));saved=list;$('#savedCount').textContent=saved.length?' ('+saved.length+')':'';return true}
  catch{modal('无法保存','<p>浏览器禁止本地存储或空间已满。可导出核验记录保留本次策略。</p>');return false}
}
function library(){
  modal('我的策略',`<p class="muted">只保存在本机。载入后按当前快照重新计算，按保存的股票池和行业重算分位数，固定数值保持不变。</p><div class="stack">${saved.map((s,i)=>`<div class="box"><h3>${esc(s.name)}</h3><p>${s.rules.map(r=>esc(label(r))).join(' · ')}</p><div class="row"><span class="muted">${esc(s.asOf)} · ${s.size===48?48:24} 只池 · 保存时入选 ${esc(s.count)} 只</span><span class="spacer"></span><button data-act="delete" data-i="${i}" class="iconbtn" aria-label="删除策略">${icon('trash-2')}</button><button data-act="load" data-i="${i}" class="secondary">载入</button></div></div>`).join('')||'<div class="empty">还没有策略，确认筛选后即可保存。</div>'}</div>`)
}
function download(){
  if(dirty||mode!=='normal'||issues.length)return
  if(input.value.trim()!==text.trim())return toast('输入尚未解析，请先核对筛选条件')
  const payload={schema:'zhiheng-3',modelReceipt:receipt,scope,size,priorDates:source.priorDates,excludedByScope:all.filter(r=>!inScope(r,scope)).map(({code,name,industry})=>({code,name,industry})),intent:text,logic:'AND',rules,period:source.period,asOf:source.asOf,dates:source.dates,metrics,conclusion:'固定样本的历史条件匹配，非投资建议。组合通过数不是概率。',sensitivity,results}
  const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}))
  const a=document.createElement('a');a.href=url;a.download='知衡-筛选证据-'+source.asOf+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
async function start(which='normal'){
  const request=++requestNumber
  if(mode==='normal'&&which!=='normal'&&source){
    beforeDemo=copy({receipt,baseReceipt,size,scope,baseSize,baseScope,rules,base,baseText,text,parsed,dirty,active,undo,selected,query,tab,sortBy,desc,change})
    base=[];baseText='';undo=null
  }
  mode=which;fault='';dismiss();selected=[]
  try{
    const snap=await loadSnapshot('./snapshot.json',mode==='offline'?async()=>({ok:false,status:503}):typeof EMBEDDED_SNAPSHOT==='undefined'?fetch:async()=>({ok:true,json:async()=>copy(EMBEDDED_SNAPSHOT)}))
    if(request!==requestNumber)return
    if(snap.asOf!=='2026-12-18'||snap.period!=='2025'||snap.rows.length!==24)throw Error('数据版本或样本数不符合本次历史研究，已停止执行。')
    if(which==='missing')snap.rows.find(r=>r.code==='000333').eps=null
    if(which==='conflict')snap.rows[0].vol+=10
    const errors=validateSnapshot(snap);if(errors.length)throw Error(errors[0])
    const extension=typeof EMBEDDED_EXTENSION==='undefined'?await fetch('./extension.json',{cache:'no-store',signal:AbortSignal.timeout(12000)}).then(r=>{
      if(!r.ok)throw Error('扩展快照不可用 HTTP '+r.status)
      return r.json()
    }):copy(EMBEDDED_EXTENSION)
    if(request!==requestNumber)return
    full=mergeSnapshot(snap,extension)
    syncScope(unrestricted())
    if(which==='normal'&&beforeDemo){
      ;({receipt,baseReceipt,size,scope,baseSize,baseScope,rules,base,baseText,text,parsed,dirty,active,undo,selected,query,tab,sortBy,desc,change}=beforeDemo)
      beforeDemo=null;input.value=text;syncScope();render()
    }else if(which!=='normal'||!rules.length||parsed.length)parse(samples[0])
    else {clearView();render()}
    if(which==='missing'){tab='unknown';resultPanel()}
  }catch(e){
    if(request!==requestNumber)return
    fault=e.message;source=null;rows=[];$('#asof').textContent='快照不可用';render()
  }
}
dialog.addEventListener('close',()=>{modelRequest++})
document.querySelectorAll('[data-i]:not(button)').forEach(el=>el.outerHTML=icon(el.dataset.i,el.parentElement.id==='ask'?25:17))
document.addEventListener('submit',e=>{
  e.preventDefault()
  if(e.target.id==='ask'&&!fault)return parse(input.value.trim())
  if(e.target.id==='saveForm'){
    const name=$('#title').value.trim()
    if(!name)return $('#title').focus()
    if(persist([{name,receipt:copy(receipt),scope:copy(scope),size,asOf:source.asOf,text,rules:copy(rules),count:hits(results).length},...saved])){dismiss();toast('策略已保存到「我的策略」')}
  }
})
document.addEventListener('input',e=>{
  const el=e.target
  if(el.id==='intent'){
    $('#ask').classList.toggle('pending',el.value.trim()!==text.trim())
    const pending=el.value.trim()!==text.trim()
    if($('[data-act=export]'))$('[data-act=export]').disabled=pending||dirty||mode!=='normal'
    $('#ask button').title=el.value.trim()===text.trim()?'解析意图':'新描述尚未解析，按回车键应用'
  }
  if(el.id==='spoken'){$('#draftStatus').textContent='';proposal=null}
  if(el.id==='find'){query=el.value;table()}
  if(el.dataset.prop==='value')modify(+el.dataset.i,'value',el.value===''?null:el.valueAsNumber,true)
  if(el.id==='threshold'){
    const v=+el.value,a=scenario(rows,rules,active,v)
    $('.charthead').innerHTML=a?`<span><b>${a.count}</b> 只入选</span><span class="tone">试算 ${v}${metrics[rules[active].field].unit} · 新增 ${a.added.length} 退出 ${a.removed.length}</span>`:'当前阈值与其他条件冲突'
    if(a){const p=plot(rows,a.next,active);if(p)$('#graph svg').outerHTML=p.svg}
  }
})
document.addEventListener('change',e=>{
  const el=e.target
  if(el.dataset.stock){
    if(!pick(el.dataset.stock,el.checked)){el.checked=false;if(dialog.open)modal('最多对比四只股票','<button class="primary" data-act="compare">查看已选股票</button>');else toast('最多对比四只股票')}
  }
  if(el.dataset.example!==undefined&&el.value)$('#piece'+el.dataset.example).value=el.value
  if(el.id==='replayCost'){cost=+el.value;playback()}
  if(el.id==='axisPick'){active=+el.value;impact()}
  if(el.id==='threshold')modify(active,'value',Number(el.value))
  if(el.tagName==='SELECT'&&el.dataset.prop)modify(+el.dataset.i,el.dataset.prop,el.value)
})
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-act]')
  const tr=e.target.closest('tr[data-code]')
  if(!b&&tr&&!e.target.closest('input,button,td:first-child'))return showStock(tr.dataset.code)
  if(!b)return
  const {act,k}=b.dataset,i=+b.dataset.i
  const go=()=>window.scrollTo({top:0,behavior:'instant'})
  switch(act){
    case 'home':go();input.focus();break
    case 'close':dismiss();break
    case 'help':help();break
    case 'data':info();break
    case 'library':library();break
    case 'persistence':explainPersistence();break
    case 'growthTrial':{const t=improvementTrial();dismiss();if(t)update(t.next,t.i);break}
    case 'equal':modify(active,'value',+k);break
    case 'scope':choosePool();break
    case 'pool':editScope(scope,i);break
    case 'unlimit':editScope(unrestricted());break
    case 'industry':{
      const include=scope.include.includes(k)?scope.include.filter(n=>n!==k):[...scope.include,k]
      editScope({include,exclude:scope.exclude.filter(n=>n!==k)});break
    }
    case 'history':modal('策略轨迹',historyBody(log));break
    case 'prior':openVersion(log[i]);go();break
    case 'playback':playback(true);break
    case 'eligible':eligible=true;playback();break
    case 'clarify':clarify();break
    case 'rewrite':{
      const fragments=[...dialog.querySelectorAll('[data-fragment]')].map(el=>el.value.trim())
      if(fragments.some(t=>!t)||fragments.join('，').length>240){
        $('#fragmentError').textContent='每段都需要表述，合计不超过 240 字。若想删除，请直接编辑原句。';break
      }
      dismiss();parse(fragments.join('，'));break
    }
    case 'local':localDraft();break
    case 'normalDraft':{
      const request=$('#spoken')?.value
      if(!modelBusy&&request){dismiss();parse(request)}
      break
    }
    case 'generate':generateDraft();break
    case 'utter':if(!modelBusy){$('#spoken').value='生意越做越好，估值别太贵，走势别像坐过山车';$('#draftStatus').textContent='';proposal=null}break
    case 'trace':modal('本机推理记录',traceBody(receipt),'wide');break
    case 'proposal':if(proposal&&$('#spoken').value===proposal.original){dismiss();parse(proposal.draft,proposal)}break
    case 'offline':case 'missing':case 'conflict':start(act);go();break
    case 'normal':case 'reload':start();go();break
    case 'example':case 'sample':dismiss();if(!fault){if(act==='sample'&&k!=='2')syncScope(unrestricted());parse([...samples,'营收同比至少10%，市盈率低于20倍','去掉波动率'][k])}break
    case 'cancel':restore();break
    case 'reset':parse(samples[0]);break
    case 'undo':if(undo){base=undo.rules;baseText=undo.text;baseReceipt=undo.receipt;baseScope=undo.scope;baseSize=undo.size;undo=null;restore()}break
    case 'add':{
      const field=fields.find(f=>!rules.some(r=>r.field===f))||'profit'
      const next=calibrate([...rules,{field,implicit:true,phrase:'新增条件',ambiguous:true}],rows)
      update(next,next.length-1);break
    }
    case 'remove':update(rules.filter((_,j)=>i!==j));break
    case 'basis':if(!parsed.length)method(i);break
    case 'method':if(!parsed.length)method();else help();break
    case 'choice':{const option=candidates(rows,rules,i)[k];dismiss();if(option)update(option.next,i);break}
    case 'apply':dismiss();apply();break
    case 'stress':modal('条件敏感度检验',stressBody(ctx()),'wide');break
    case 'stock':showStock(k);break
    case 'repair':{
      const proposal=repair(results.find(r=>r.code===k),rules);if(!proposal)break
      dismiss();update(proposal.next,proposal.changes[0].i);go();break
    }
    case 'pick':dismiss();if(pick(k,true))toast('已加入对比，可在结果区查看');else toast('最多对比四只股票');break
    case 'compare':compare();break
    case 'unpick':dismiss();selected=[];resultPanel();break
    case 'tab':tab=k;query='';resultPanel();break
    case 'clear':query='';resultPanel();break
    case 'sort':desc=sortBy===k?!desc:true;sortBy=k;table();break
    case 'save':saveDialog();break
    case 'load':{
      openVersion(saved[i]);go();break
    }
    case 'delete':modal('删除本地策略？',`<p>${esc(saved[i].name)}</p><div class="end"><button class="secondary" data-act="library">取消</button><button class="primary" data-act="confirmDel" data-i="${i}">确认删除</button></div>`);break
    case 'confirmDel':if(persist(saved.filter((_,j)=>i!==j)))library();break
    case 'export':download();break
  }
})
function showStock(code){
  const r=results.find(o=>o.code===code)
  if(r)modal(r.name+'　'+code,stockBody(ctx(),code)+moreEvidence(r,all),'drawer')
}
dialog.addEventListener('click',e=>{
  const box=dialog.getBoundingClientRect()
  if(e.target===dialog&&(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom))dismiss()
})
start()

