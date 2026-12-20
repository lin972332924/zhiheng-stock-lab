import test from 'node:test'
import assert from 'node:assert/strict'
import {prepare} from '../scripts/final-eval.mjs'
import {inferLocal} from '../public/localai.mjs'
const {call}=await prepare()
test('20 个行业的前置、口语、排除和长名称均须完整保留',()=>{
  const sectors='银行 保险 证券 白酒 家电 化工 医药 乳制品 汽车 汽车零部件 煤炭 电力 钢铁 动力电池 安防 建材 建筑 显示面板 石油石化 有色金属'.split(' ')
  for(const sector of sectors)for(const [pattern,scope,metric] of [
    ['%有股价便宜一点的吗','include','price'],['只看%股，走势稳定','include','vol'],
    ['%股里查一下PE低于15倍','include','pe'],['排除%股，估值合理','exclude','pe']
  ]){
    const query=pattern.replace('%',sector),result=call(query)
    assert.equal(result.state,'run',query)
    assert.deepEqual(result.scope[scope],[sector],query)
    assert.deepEqual(result.rules.map(r=>r.field),[metric],query)
    for(const codes of Object.values(result.codes))assert.equal(codes.length,new Set(codes).size)
  }
})
test('不同的语气词、端点、指标或数值不改变数值语义',()=>{
  for (const [subject,key,unit] of [['营业收入同比','revenue','%'],['市盈率','pe','倍'],['近20日最大回撤','drawdown','%'],['股价','price','元'],['加权净资产收益率','roe','%']])
    for (const [term,op] of [['低于','<'],['至少','>='],['不高于','<='],['高于','>']])
      for(const value of [7.5,16]){
        const q='麻烦先帮我查一下'+subject+term+value+unit+'的公司吧'
        const result=call(q)
        assert.equal(result.state,'run',q)
        assert.deepEqual(result.rules.map(r=>[r.field,r.op,r.value]),[[key,op,value]],q)
      }
})
test('确认后的增量修改保留未编辑的条件和行业',()=>{
  const one=call('电力股里看看股价不超过十二块五的公司')
  assert.equal(one.rules[0].value,12.5)
  const two=call('再加一个ROE不低于12%',one)
  const three=call('把股价放宽到19元，其他不变',two)
  assert.deepEqual(three.scope.include,['电力'])
  assert.deepEqual(three.rules.map(x=>x.field+x.op+x.value).sort(),['price<=19','roe>=12'])
  assert.equal(one.rules[0].value,12.5)
  assert.equal(call('上限收紧到9',two).state,'clarify')
})
test('愿意表达低波动不会改变合理估值的分位数',()=>{
  const result=call('我偏爱走势比较稳的公司，估值适中，回撤要低些')
  assert.equal(result.state,'run')
  assert.equal(result.rules.length,3)
  assert.equal(result.rules.find(r=>r.field==='pe').basis,'P75')
})
test('遇到未覆盖条件、逻辑和收益承诺，不执行剩余条件',()=>{
  for(const s of ['短线必赚','肯定不会亏钱的','帮我配置仓位','预测哪个下周会涨','请告诉我止损的价位'])
    assert.equal(call('估值低，'+s).state,'block',s)
  for(const s of ['请查一下股息率大于3%','过去90天波动率小于20%','净利润大于五百万元','扣非净利润同比增长','近三个月走势稳定的股票','只看银行又排除银行','季度营收增长','市盈率低于12倍或者ROE高于8%'])
    assert.notEqual(call('经营改善，'+s).state,'run',s)
})
test('同主题错译只允许一次复核，展示全部同等选项，token 计入总量',async()=>{
  const seen=[]
  const loader=async()=>({CreateMLCEngine:async()=>({chat:{completions:{create:async req=>{
    seen.push(req)
    return {choices:[{finish_reason:'stop',message:{content:JSON.stringify({p1:seen.length===1?'低估值':'低价股'})}}],usage:{completion_tokens:6}}
  }}}})})
  const report=await inferLocal('股价相对较低',()=>{},loader)
  assert.equal(seen.length,2)
  assert.deepEqual(seen[1].messages.filter(x=>x.role==='assistant').map(x=>JSON.parse(x.content).p1).sort(),['低价股','低估值'].sort())
  assert.equal(report.trace[0].outputTokens,12)
  assert.equal(report.trace[0].attempts[0].accepted,false)
  assert.equal(report.draft,'低价股')
})
