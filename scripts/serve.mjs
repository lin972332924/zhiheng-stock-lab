import http from 'node:http'
import fs from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
const base = new URL('../public/',import.meta.url)
const mime={css:'text/css',mjs:'text/javascript',json:'application/json',html:'text/html',txt:'text/plain'}
const port=Number(process.env.PORT||4173)
http.createServer(async(req,res)=>{
  try {
    const p=new URL(req.url, 'http://localhost').pathname.slice(1)||'index.html'
    if (!/^[\w-]+\.(?:html|css|mjs|json|txt)$/.test(p)) throw Error()
    const data=await fs.readFile(fileURLToPath(new URL(p,base)))
    res.writeHead(200,{'Content-Type':mime[p.split('.').pop()]+'; charset=utf-8','X-Content-Type-Options':'nosniff','Cache-Control':'no-store'})
    res.end(data)
  } catch {res.writeHead(404); res.end('Not found')}
}).listen(port,'127.0.0.1',()=>console.log(`http://127.0.0.1:${port}/`))

