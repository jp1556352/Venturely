'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {setTimeout: wait} = require('node:timers/promises');
const root = 'https://example.org/VentureEmpire/';

test('offline cache covers both solo modes and excludes private requests', async () => {
    const events = {};
    const cache = new Map();
    const self = {registration:{scope:root},addEventListener:(k,v)=>events[k]=v};
    const caches = {open:async()=>({
        addAll:async requests=>requests.forEach(({url})=>{
            assert.ok(url.startsWith(root));
            const file = new URL(url).pathname.slice('/VentureEmpire/'.length);
            assert.ok(fs.existsSync(file),file);
            cache.set(url,file);
        }),
        match:key=>cache.get(key)
    })};
    vm.runInNewContext(fs.readFileSync('sw.js','utf8'),{
        self,caches,URL,Request,Response,fetch:async()=>{throw Error('offline')}
    });
    let installing;
    events.install({waitUntil:p=>installing=p});
    await installing;
    const navigate = path=>{
        let response;
        events.fetch({request:{url:root+path,method:'GET',mode:'navigate',headers:new Headers()},respondWith:p=>response=p});
        return response;
    };
    for(const path of ['', '?practice=1','?practice=0','index.html']) assert.equal(await navigate(path),'index.html');
    for(const path of ['?code=secret','?coop=1','api/user','../other','script.js?token=secret']) assert.equal(navigate(path),undefined);
    for(const page of ['landing.html','index.html']){
        for(const [,file] of fs.readFileSync(page,'utf8').matchAll(/(?:src|href)="([\w.-]+\.(?:js|css|png|webmanifest)(?:\?[^"]*)?)"/g))
            assert.ok(cache.has(root+file),file);
    }
    for(const icon of JSON.parse(fs.readFileSync('app.webmanifest')).icons){
        const data=fs.readFileSync(icon.src);
        assert.equal(icon.sizes,data.readUInt32BE(16)+'x'+data.readUInt32BE(20));
    }
});

// The hosted Ubuntu runner provides Chrome. Stop the local server entirely
// before opening the same profile twice to prove cold offline navigation.
if (process.env.GITHUB_ACTIONS || process.env.CHROME_BIN) test('Chrome restarts offline with separate device saves', {timeout:60000}, async t=>{
    const profile=fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'ve-test-'));
    const server=require('node:http').createServer((req,res)=>{
        const file=new URL(req.url,root).pathname.match(/^\/VentureEmpire\/([\w.-]*)$/)?.[1] ?? 'missing';
        if(!/^[\w-]+\.(html|js|css|png|webmanifest)$/.test(file)||!fs.existsSync(file))return res.writeHead(404).end();
        res.setHeader('Content-Type',({js:'application/javascript',css:'text/css',html:'text/html',png:'image/png',webmanifest:'application/manifest+json'})[file.split('.').pop()]);
        res.end(fs.readFileSync(file));
    });
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const base='http://127.0.0.1:'+server.address().port+'/VentureEmpire/';
    let child;
    t.after(()=>{server.close();child?.kill();fs.rmSync(profile,{recursive:true,force:true})});
    for(let pass=0;pass<3;pass++){
        const portFile=profile+'/DevToolsActivePort';
        fs.rmSync(portFile,{force:true});
        child=spawn(process.env.CHROME_BIN||'google-chrome',['--headless','--disable-gpu','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
        for(let i=0;i<100&&!fs.existsSync(portFile);i++)await wait(80);
        const port=fs.readFileSync(portFile,'utf8').split('\n')[0];
        const tabs=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
        const ws=new WebSocket(tabs.find(x=>x.type==='page').webSocketDebuggerUrl);
        await once(ws,'open');
        let id=0;
        const call=(method,params={})=>new Promise((resolve,reject)=>{
            const current=++id;
            ws.onmessage=e=>{
                const msg=JSON.parse(e.data);
                if(msg.id===current)msg.error?reject(Error(msg.error.message)):resolve(msg.result);
            };
            ws.send(JSON.stringify({method,params,id:current}));
        });
        const read=async expression=>(await call('Runtime.evaluate',{expression,returnByValue:true})).result.value;
        async function visit(path,condition){
            const result=await call('Page.navigate',{url:base+path});
            assert.ok(!result.errorText,result.errorText);
            for(let i=0;i<100;i++){
                await wait(75);
                if(await read('location.href==='+JSON.stringify(base+path)+' && ('+condition+')'))return;
            }
            assert.fail(await read('location.href+document.body.innerText.slice(0,650)'));
        }
        if(pass===0){
            await visit('landing.html',"document.querySelector('#appStatus')?.textContent.includes('Ready') && !!document.querySelector('#installApp')");
            server.close();server.closeAllConnections();
        }else{
            for(const [mode,name,key] of [['','Alpha','venturelyBusiness'],['?practice=1','Beta','venturelyPractice']]){
                await visit(mode+'#dashboard',pass===1?"!!document.querySelector('[data-action=create]')":"game?.name==='"+name+"'");
                if(pass===1)await read(`(()=>{
                    document.querySelector('[data-action=create]').click();
                    document.querySelector('#companyName').value='${name}';
                    document.querySelector('#industry').selectedIndex=1;
                    document.querySelector('#city').selectedIndex=1;
                    document.querySelector('#description').value='Example';
                    document.querySelector('#create').requestSubmit();
                })()`);
                await wait(200);
                assert.equal(await read("JSON.parse(localStorage.getItem('"+key+"'))?.name"),name);
            }
        }
        const exit=once(child,'exit');
        ws.send(JSON.stringify({id:++id,method:'Browser.close'}));
        await exit;
        ws.close();
    }
});
