// Build an opt-in test page. Only unlabeled public prompts enter the browser.
// After a run, copy the visible JSON to tests/gpu-run.json. Node grades it
// against the frozen labels, without calling any model or rewriting the log.
import fs from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const root=new URL('../',import.meta.url)
const read=path=>fs.readFileSync(new URL(path,root),'utf8').replace(/^\uFEFF/,'').replace(/\r\n/g,'\n')
const sha=s=>createHash('sha256').update(s).digest('hex')
const dev=process.argv.includes('--dev')
const final=process.argv.includes('--final')
const rerun=process.argv.includes('--rerun')
assert.ok(!(rerun&&final))
const book=JSON.parse(read(final?'tests/gpu-final.json':'tests/gpu-v3.json'))
const logFile=dev?'tests/gpu-dev.json':final?'tests/gpu-final-run.json':rerun?'tests/gpu-rerun.json':'tests/gpu-run.json'
const report=dev?'docs/GPU_DEV.md':final?'docs/GPU_FINAL.md':rerun?'docs/GPU_RETEST.md':'docs/GPU.md'
const flag=dev?' --dev':final?' --final':rerun?' --rerun':''
const archive=dev?{'public/localai.mjs':read('tests/gpu-dev.txt')}:rerun||final?{}:JSON.parse(read('tests/frozen-v3.json'))
const hash=sha(JSON.stringify(book))
assert.equal(hash,final?'d1fabe5659ac19e11c5dfb19f9db0bcca508f32860b5b02c6978ec21a38d7423':'9e411c0d7380f2d7bbd4b8b8d52915e5f353d2527144f8017be2b2c07650c187')
assert.equal(book.length,12)
const files=['intent','compiler','refine','spoken','phrasing','localai']
const source=Object.fromEntries(files.map(k=>[k,archive['public/'+k+'.mjs']??read('public/'+k+'.mjs')]))
const revision=sha(JSON.stringify(source))
if(process.argv.includes('--build')){
  let js="const modules=Object.create(null);\n"
  for(const [key,src] of Object.entries(source)){
    const exports=[...src.matchAll(/^export (?:async )?(?:function|const|let|class) (\w+)/gm)].map(m=>m[1])
    const code=src.replace(/^export /gm,'').replace(/^import\s+\{([\w,\s]+)\}\s+from\s+['"]\.\/(\w+)\.mjs['"];?/gm,'const {$1}=modules.$2;')
    js+=`modules.${key}=(()=>{\n${code}\nreturn {${exports.join(',')}};\n})();\n`
  }
  js+=`
  const inputs=${JSON.stringify(book.map(r=>r.text)).replaceAll('<','\\u003c')}
  const $=id=>document.getElementById(id)
  $('go').onclick=async()=>{
    $('go').disabled=true
    const log={model:modules.localai.model,hash:'${hash}',revision:'${revision}',start:new Date().toISOString(),rows:[]}
    for(const [i,prompt] of inputs.entries()){
      const tick=performance.now()
      const show=msg=>{$('status').textContent='推理进度 '+(i+1)+' / '+inputs.length+' · '+msg}
      show('准备中')
      let record
      try{
        const r=await modules.localai.inferLocal(prompt,show)
        const tokens=r.trace.every(x=>Number.isInteger(x.outputTokens))?r.trace.reduce((s,x)=>s+x.outputTokens,0):null
        record=[r.draft,r.elapsedMs,tokens]
      }catch(e){record=['',Math.round(performance.now()-tick),null,e.message]}
      log.rows.push(record)
      let item=document.createElement('p')
      item.textContent='G'+(i+1)+'　'+prompt+' → '+(record[0]||record[3])+'　'+record[1]+' ms'
      $('list').append(item)
      $('machine').textContent=JSON.stringify(log)
    }
    $('status').textContent='已完成全部 '+log.rows.length+' 条。原始记录已列出。'
  }
  `
  new Function(js)
  const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
  <title>知衡 · WebGPU 模型独立验收</title><style>body{max-width:1024px;margin:42px auto;font:16px system-ui;color:#263254}button{font:inherit;background:#484bdd;color:white;border:0;padding:10px;border-radius:6px}button:disabled{opacity:.62}#machine{overflow-wrap:anywhere;background:#eff3ff;padding:16px}p{line-height:1.5}</style>
  <h1>本机 Qwen · 12 条新题</h1><p>仅含问题，不含标签。点击后会加载 WebLLM 和 Qwen2.5 0.5B 权重，首次联网下载约数百 MB。已禁用其他解析器替代模型生成标签。请保持页面打开。</p>
  <button id="go">开始本机盲测</button><h2 id="status">尚未推理</h2><div id="list"></div><div id="machine"></div><script>${js.replace(/<\/script/ig,'<\\/script')}</script></html>`
  fs.mkdirSync(new URL('dist/',root),{recursive:true})
  fs.writeFileSync(new URL('dist/gpu-check.html',root),html)
  console.log('Built dist/gpu-check.html',hash,revision)
}else{
  const run=JSON.parse(read(logFile))
  assert.equal(run.revision,revision)
  assert.equal(run.hash,hash)
  assert.equal(run.rows.length,book.length)
  assert.equal(run.model,'Qwen2.5-0.5B-Instruct-q4f16_1-MLC')
  const items=book.map(({text,expected},i)=>{
    const [draft,ms,tokens,error]=run.rows[i]
    assert.ok(Number.isInteger(ms)&&ms>=0&&typeof draft==='string')
    assert.ok(draft||error)
    assert.ok(tokens===null||Number.isInteger(tokens))
    const target=expected.join('、')
    return {id:'G'+(i+1),text,target,draft,ms,tokens,error,hit:draft===target}
  })
  const hits=items.filter(x=>x.hit).length,emitted=items.filter(x=>x.draft).length
  const md=[
    '# Qwen 本机口语入口 · '+(dev?'第一套题开发过程复测':final?'第二套新题首测':rerun?'第一套题修正后同卷复测':'第一套新题首测'),
    rerun||dev?'本卷已参与问题定位与开发，成绩仅说明修复效果。首次见题表现见 [第一套](GPU.md) 及 [第二套](GPU_FINAL.md)。':'本卷为独立上下文 AI 编写的合成输入。首测留档后不再覆盖。',
    '独立出题人只收到九项标签和口语输入范围。9 条单片段、3 条多片段。先封存题本，再生成只含输入的网页。网页用正式 inferLocal 接口逐条调用，不接受远程推理或规则替代。完整句标签与顺序须完全一致。拒识与异常均计错。',
    '模型 '+run.model+'，WebLLM 0.2.89，WebGPU。本次开始时间 '+run.start+'。原始运行记录由浏览器页面可见输出转录，计时含输入校验和首次初始化，可能命中浏览器资源缓存。横线代表无可用的输出 token 计数。逐项毫秒数不代表其他设备的延迟。',
    '**整句命中 '+hits+'/12**，输出草稿 '+emitted+'/12，输出精确率 '+(emitted?hits+'/'+emitted:'无定义（未输出）')+'。本结果覆盖完整口语入口，含前置限制导致的拒识。样本小，不能当作独立大模型的通用能力分数。请与 [默认解析器盲测]('+ (final?'FINAL':'BLIND') +'.md) 分开解读。',
    ['| 编号 | 新题 | 期望 | 输出或拒绝原因 | 整句命中 | 毫秒 | 输出 token |','|---|---|---|---|---|---|---|',...items.map(x=>'| '+[x.id,x.text,x.target,x.draft||x.error,x.hit?'是':'否',x.ms,x.tokens??'—'].map(s=>String(s).replaceAll('|','&#124;')).join(' | ')+' |')].join('\n'),
    '题本 SHA-256 为 '+hash+'。程序版本指纹为 '+revision+'，按评分脚本给定顺序读取六个模块、统一换行后计算。',
    '运行 node scripts/gpu-check.mjs'+flag+' --check 可按记录重算得分。使用 node scripts/gpu-check.mjs'+flag+' --build 后打开 dist/gpu-check.html 可在支持 WebGPU 和 shader-f16 的 Chrome 中复跑。点击按钮才加载资源。复跑可能因浏览器、驱动和缓存而异，请另存结果，保留原始记录。'
  ].join('\n\n')+'\n'
  if(process.argv.includes('--write'))fs.writeFileSync(new URL(report,root),md,{flag:'wx'})
  if(process.argv.includes('--check'))assert.equal(md,read(report))
  console.log({hits,emitted,n:book.length})
}
