import {metrics,checkRules,loadSnapshot,enrich,evaluate,diff,validateSnapshot} from './engine.mjs'
import {parseIntent} from './intent.mjs'
import {quantile,calibrate,stress} from './analysis.mjs'
import {esc,icon,sym,fmt,label,formatValue,states,candidates,repair,scenario,plot} from './explain.mjs'
import {stockBody,stressBody} from './evidence.mjs'

const $=s=>document.querySelector(s)
const dialog=$('#dialog'), input=$('#intent')
const samples=['经营改善、估值合理、走势相对稳定','高 ROE、低回撤','市盈率上限调到18倍','市盈率大于30倍且小于15倍']
const fields=Object.keys(metrics), key='zhiheng.strategies.v1'
const icons={profit:'trending-up',pe:'scale',vol:'activity',drawdown:'chart-spline',price:'chart-column',revenue:'chart-no-axes-combined',roe:'layers'}
const opts=(arr,val)=>arr.map(([v,t])=>`<option value="${esc(v)}"${String(v)===String(val)?' selected':''}>${esc(t)}</option>`).join('')
const select=(name,attr,html)=>`<label class="select"><select aria-label="${name}" ${attr}>${html}</select>${icon('chevron-down',14)}</label>`
const hits=rs=>rs.filter(r=>r.status==='in')
const names=codes=>codes.map(c=>esc(rows.find(r=>r.code===c)?.name)).join('、')
const same=(a,b)=>a.length===b.length&&a.every((r,i)=>r.field===b[i].field&&r.value===b[i].value&&r.op===b[i].op)
const getSaved=()=>{try{const list=JSON.parse(localStorage.getItem(key)||'[]');return Array.isArray(list)?list.filter(s=>s&&typeof s.name==='string'&&Array.isArray(s.rules)&&s.rules.length<=12&&!checkRules(s.rules).length):[]}catch{return []}}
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
function parse(value){
  input.value=value
  $('#ask').classList.remove('pending')
  const out=parseIntent(value,copy(rules.length?rules:base))
  text=value;parsed=out.blocked?['超出研究范围。'+out.issues.join(' ')]:out.issues
  rules=calibrate(out.rules,rows)
  active=Math.max(0,rules.findIndex(r=>r.field==='pe'))
  if(out.mode==='edit'){
    const i=rules.findIndex(r=>!base.some(b=>same([r],[b])))
    if(i>=0)active=i
  }
  dirty=true;clearView();render()
  const idx=rules.findIndex(r=>r.implicit&&['vol','drawdown'].includes(r.field)&&/回落|高点|峰谷|回吐/.test(r.phrase))
  if(idx!==-1&&!issues.length)method(idx)
}
function restore(){
  if(!base.length)return parse(samples[0])
  parsed=[];rules=copy(base);text=input.value=baseText;dirty=false
  active=Math.max(0,rules.findIndex(r=>r.field==='pe'))
  clearView();render()
}
function apply(){
  if(issues.length||fault)return
  if(input.value.trim()!==text.trim()){parse(input.value.trim());return toast('描述已改变，请核对新的条件并确认')}
  if(base.length&&!same(rules,base)){
    undo={rules:copy(base),text:baseText}
    change=diff(evaluate(rows,base),results)
  }
  base=copy(rules);baseText=text;dirty=false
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
    (faults.length?`<div class="banner bad">${icon('circle-alert',20)}<div><b>${fault?'无法使用数据':parsed.length?'需要补充说明':'暂不能执行'}</b>　${faults.map(esc).join('　')}</div><button data-act="${fault?'reload':'cancel'}">${fault?'重新加载':'恢复上次条件'}</button></div>`:'')
}
function rulesPanel(editing){
  const pane=$('#conditions')
  if(!editing){
    const html=rules.map((r,i)=>`<div class="rule">
      <button class="origin" data-act="basis" data-i="${i}" title="查看「${esc(r.phrase)}」的转译依据与备选口径">
      <span class="metricIcon ${r.field}">${icon(icons[r.field],18)}</span><span class="phrase">${esc(r.phrase||'自定义')}</span></button>
      ${select('条件 '+(i+1)+' 指标',`data-prop="field" data-i="${i}"`,opts(fields.map(f=>[f,metrics[f].label]),r.field))}
      ${select('条件 '+(i+1)+' 运算符',`data-prop="op" data-i="${i}"`,opts(['>=','>','<=','<','='].map(op=>[op,sym(op)]),r.op))}
      <label class="number"><input type="number" step="any" inputmode="decimal" data-prop="value" data-i="${i}" aria-label="条件 ${i+1} 阈值" value="${r.value??''}"><span>${metrics[r.field].unit}</span></label>
      <button data-act="basis" class="why" data-i="${i}" aria-label="条件 ${i+1} 的校准依据"><span class="basis">${esc(r.basis)}</span>${icon('chevron-down',13)}</button>
      <button class="iconbtn remove" aria-label="删除条件 ${i+1}" data-act="remove" data-i="${i}">${icon('x',16)}</button></div>`).join('')
    pane.innerHTML=`<div class="paneltop"><h2>筛选条件 <small>${rules.length}</small></h2><span class="sub">全部满足</span><div class="spacer"></div><button class="action" data-act="add" ${parsed.length||rules.length>=12?'disabled':''}>${icon('plus',16)} 添加条件</button></div>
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
  const robust=sensitivity&&sensitivity.total>1
  const total=hits(results).length
  panel.innerHTML=`<div class="paneltop"><h2>条件敏感度</h2><button class="iconbtn" data-act="stress" aria-label="查看条件敏感度计算方法">${icon('info',16)}</button><span class="spacer"></span>${pick}</div>
    <div class="charthead"><span><b>${total}</b> 只入选</span><span class="hint">拖动图表试算</span><span class="tone">${metrics[r.field].label} ${sym(r.op)} ${r.value}${metrics[r.field].unit}</span></div>
    ${displayCurve?`<div class="graph" id="graph">${svg}<input aria-label="移动阈值试算" type="range" id="threshold" min="${min}" max="${max}" step="0.01" value="${r.value}"></div>`:`<div class="empty">${r.op==='='?'等值条件仅命中精确值':'其余条件下无可用观测值'}</div>`}
    <div class="panelbottom"><span class="robust">${icon('shield-check',17)}${robust?`<b>${sensitivity.core.length} 只</b>在 ${sensitivity.total} 种组合下均入选`:rules.length>6?'联合检验最多支持 6 项':'仅有当前一种可行组合'}</span><button data-act="stress" class="action">检验详情${icon('chevron-right',15)}</button></div>`
}
function render(editing=false){
  $('#savedCount').textContent=saved.length?` (${saved.length})`:''
  if(fault||!source){issues=[fault||'数据不可用'];results=[];notices();$('#conditions').innerHTML=invalid('快照未通过校验');$('#impact').innerHTML='';$('#results').innerHTML='';return}
  issues=parsed.length?parsed:rules.length>12?['最多支持 12 条条件。']:checkRules(rules)
  results=issues.length?[]:evaluate(rows,rules)
  sensitivity=issues.length||rules.length>6?null:stress(rows,rules)
  notices();rulesPanel(editing);impact();resultPanel()
}
function resultPanel(){
  const panel=$('#results')
  if(issues.length){panel.innerHTML=invalid('本次没有生成筛选结果');return}
  const d=dirty?(base.length&&!same(base,rules)?diff(evaluate(rows,base),results):null):change
  const tabs=Object.keys(states).map(k=>`<button class="tab ${tab===k?'chosen':''}" data-act="tab" data-k="${k}">${states[k]} <b>${results.filter(r=>r.status===k).length}</b></button>`).join('')
  panel.innerHTML=`<div class="resulttop"><h2>${dirty?'筛选预览':'筛选结果'}</h2>
  <div class="tabs">${tabs}</div><div class="spacer"></div>
  <label class="find">${icon('search',16)}<input id="find" placeholder="查名称或代码" aria-label="查名称或代码" value="${esc(query)}" maxlength="30"></label>
  <button class="secondary" data-act="compare" id="compare">${icon('git-compare-arrows',16)}对比 ${selected.length?`(${selected.length})`:''}</button>
  <button class="iconbtn" data-act="export" aria-label="导出核验记录" title="${dirty?'请先确认筛选':'导出全部判断及来源 JSON'}" ${mode!=='normal'||dirty?'disabled':''}>${icon('download',19)}</button></div>
  ${d?`<div class="changed"><b>相对上次确认</b>${delta(d)}</div>`:''}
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
    return `<div class="box"><h3>“${esc(r.phrase)}”　${esc(label(r))}</h3><p>${esc(r.basis)} · ${metrics[r.field].formula}</p><p class="muted">${r.implicit||r.basis==='正增长'||q?explanations[r.field]:r.ambiguous?'数字沿用原文，比较方向需要确认。':'按显式指定的比较方向和数值执行。'}</p>${derived}
    <div class="chips">${alt.map((a,j)=>`<button class="choice ${same([a.rule],[r])?'selected':''}" data-act="choice" data-i="${i}" data-k="${j}">${esc(a.basis)} · ${sym(a.rule.op)} ${a.rule.value}${metrics[a.rule.field].unit}　${a.count} 只</button>`).join('')}</div></div>`
  }).join('')
  modal('确认你的意思',`<p class="muted">点击备选口径可立即试算。入选数按其他条件不变计算，所有分位数使用筛选前的完整样本。</p><div class="stack">${body}</div><div class="end"><button class="secondary" data-act="close">继续编辑</button><button class="primary" data-act="apply" ${issues.length?'disabled':''}>确认筛选</button></div>`)
}
function info(){
  modal('数据与口径',`<div class="callout"><b>固定历史样本 · 2026-12-18 收盘</b><p>沪深两市人工选取的 24 家公司，覆盖家电、银行、医药等行业。行业是展示用简分类。样本偏向大型公司，不代表全 A 股或任何指数。</p></div>
  <h3>证据从哪里来</h3><p>2025 年报或摘要，按披露的上年可比数计算同比。行情采用 Stock Analysis 历史页的 Close，英为财情历史页交叉核对。2026-11-20 至 12-18 共 21 个收盘价，均不复权。除息或股本变化会影响比较。</p>
  <p>数据固定在上述时点，未接入实时行情。点击每只股票的「看依据」可访问年报、行情原页和中间计算量。系统不使用未来数据填补空缺。</p>
  <details open><summary>字段、单位与公式</summary>${fields.map(f=>`<p><strong>${metrics[f].label}（${metrics[f].unit}）</strong>　${metrics[f].formula}</p>`).join('')}</details>
  <h3>异常处理演练</h3><p>任一条件明确失败即排除。其余条件满足但有缺失则待核实。重复记录、日期错配、财务或行情统计冲突会阻断执行。演练只修改内存中的副本。</p><div class="chips"><button class="secondary" data-act="missing">缺失 EPS</button><button class="secondary" data-act="conflict">数据冲突</button><button class="secondary" data-act="offline">接口失败</button></div>`)
}
function help(){
  modal('使用指南',`<div class="stack"><div class="box"><h3>从一句话开始</h3><p>描述经营、估值或波动偏好。点击原文或 P50、P75，选择你想用的指标，再确认筛选。每条条件之间用逗号分隔，全部满足才入选。</p><div class="chips">${[...samples,'营收同比至少10%，市盈率低于20倍','去掉波动率'].map((s,i)=>`<button class="choice" data-act="example" data-k="${i}">${s}</button>`).join('')}</div></div>
  <div class="box"><h3>检验条件是否有用</h3><p>点击敏感度图的横轴位置，或拖动图表调整阈值。确认一次策略后，任何试算都会列出相对它新增和退出的公司。检验详情会逐项移除条件，显示哪些条件实际影响了结果。</p><p>搜索股票名称可跨分组查看排除原因，勾选最多四只对比。确认后可保存到本机或导出 JSON 核验记录。</p></div>
  <div class="box"><h3>AI 能做什么</h3><p>本地中文字符特征与近邻分类器识别模糊短语，规则语法读取数字和方向。可用字段为${fields.map(f=>metrics[f].label).join('、')}。无法可靠识别时请改用明确指标。</p><p>本页不支持实时行情、行业限定、OR 组合、其他时间窗口、价格预测或交易指令。所有股票判断由确定性引擎完成。</p></div></div>`)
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
  modal('我的策略',`<p class="muted">只保存在本机。载入后按当前快照重新计算，原阈值保持不变。</p><div class="stack">${saved.map((s,i)=>`<div class="box"><h3>${esc(s.name)}</h3><p>${s.rules.map(r=>esc(label(r))).join(' · ')}</p><div class="row"><span class="muted">${esc(s.asOf)} · 保存时入选 ${esc(s.count)} 只</span><span class="spacer"></span><button data-act="delete" data-i="${i}" class="iconbtn" aria-label="删除策略">${icon('trash-2')}</button><button data-act="load" data-i="${i}" class="secondary">载入</button></div></div>`).join('')||'<div class="empty">还没有策略，确认筛选后即可保存。</div>'}</div>`)
}
function download(){
  if(dirty||mode!=='normal'||issues.length)return
  const payload={schema:'zhiheng-1',intent:text,logic:'AND',rules,period:source.period,asOf:source.asOf,dates:source.dates,metrics,conclusion:'固定样本的历史条件匹配，非投资建议。组合通过数不是概率。',sensitivity,results}
  const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}))
  const a=document.createElement('a');a.href=url;a.download='知衡-筛选证据-'+source.asOf+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
async function start(which='normal'){
  const request=++requestNumber
  if(mode==='normal'&&which!=='normal'&&source){
    beforeDemo=copy({rules,base,baseText,text,parsed,dirty,active,undo,selected,query,tab,sortBy,desc,change})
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
    source=snap;rows=snap.rows.map(enrich)
    $('#asof').innerHTML=`${icon('clock-3',15)} 历史快照 · ${snap.asOf}<span class="dot"></span>沪深 ${rows.length} 只 ${icon('chevron-down',14)}`
    if(which==='normal'&&beforeDemo){
      ;({rules,base,baseText,text,parsed,dirty,active,undo,selected,query,tab,sortBy,desc,change}=beforeDemo)
      beforeDemo=null;input.value=text;render()
    }else if(which!=='normal'||!rules.length||parsed.length)parse(samples[0])
    else {clearView();render()}
    if(which==='missing'){tab='unknown';resultPanel()}
  }catch(e){
    if(request!==requestNumber)return
    fault=e.message;source=null;rows=[];$('#asof').textContent='快照不可用';render()
  }
}
document.querySelectorAll('[data-i]:not(button)').forEach(el=>el.outerHTML=icon(el.dataset.i,el.parentElement.id==='ask'?25:17))
document.addEventListener('submit',e=>{
  e.preventDefault()
  if(e.target.id==='ask'&&!fault)return parse(input.value.trim())
  if(e.target.id==='saveForm'){
    const name=$('#title').value.trim()
    if(!name)return $('#title').focus()
    if(persist([{name,asOf:source.asOf,text,rules:copy(rules),count:hits(results).length},...saved])){dismiss();toast('策略已保存到「我的策略」')}
  }
})
document.addEventListener('input',e=>{
  const el=e.target
  if(el.id==='intent'){
    $('#ask').classList.toggle('pending',el.value.trim()!==text.trim())
    $('#ask button').title=el.value.trim()===text.trim()?'解析意图':'新描述尚未解析，按回车键应用'
  }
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
    case 'offline':case 'missing':case 'conflict':start(act);go();break
    case 'normal':case 'reload':start();go();break
    case 'example':case 'sample':dismiss();if(!fault)parse([...samples,'营收同比至少10%，市盈率低于20倍','去掉波动率'][k]);break
    case 'cancel':restore();break
    case 'reset':parse(samples[0]);break
    case 'undo':if(undo){base=undo.rules;baseText=undo.text;undo=null;restore()}break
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
      const s=saved[i];if(!source)return
      text=input.value=String(s.text||s.name);parsed=[];dismiss();update(copy(s.rules),0);go();break
    }
    case 'delete':modal('删除本地策略？',`<p>${esc(saved[i].name)}</p><div class="end"><button class="secondary" data-act="library">取消</button><button class="primary" data-act="confirmDel" data-i="${i}">确认删除</button></div>`);break
    case 'confirmDel':if(persist(saved.filter((_,j)=>i!==j)))library();break
    case 'export':download();break
  }
})
function showStock(code){
  const r=results.find(o=>o.code===code)
  if(r)modal(r.name+'　'+code,stockBody(ctx(),code),'drawer')
}
dialog.addEventListener('click',e=>{
  const box=dialog.getBoundingClientRect()
  if(e.target===dialog&&(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom))dismiss()
})
start()

