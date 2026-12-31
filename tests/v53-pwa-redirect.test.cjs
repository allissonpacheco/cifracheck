const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const worker=fs.readFileSync(path.join(__dirname,"../public/service-worker.js"),"utf8");
const origin="https://example.test";
function setup({ failArt=false }={}){
 const events={},entries=new Map(),requests=[];
 const bad=new Response("<html>wrong</html>");Object.defineProperty(bad,"redirected",{value:true});
 class MockRequest extends Request{constructor(url,init){super(new URL(url,origin),init)}}
 const key=x=>typeof x==="string"?x:new URL(x.url).pathname;
 const cache={match:async k=>entries.get(key(k)),put:async(k,r)=>entries.set(key(k),r)};
 const ctx={URL,Request:MockRequest,Response,Promise,setTimeout:(fn,ms)=>{const t=setTimeout(fn,ms);t.unref();return t;},self:{location:{origin},registration:{scope:origin+"/"},addEventListener:(n,fn)=>events[n]=fn,skipWaiting:async()=>{},clients:{claim:async()=>{}}},caches:{open:async()=>cache,match:async k=>entries.get(key(k))},fetch:async r=>{requests.push(r);if(new URL(r.url).pathname==="/index.html")return bad;if(failArt&&["/studio-hero.webp","/tuner-kirei.webp"].includes(new URL(r.url).pathname))return new Response("missing",{status:503});return new Response("<html>correct</html>",{headers:{"Content-Type":"text/html"}})}};
 vm.runInNewContext(worker,ctx);
 return {events,entries,requests,bad,async navigate(url="/"){let result;events.fetch({request:{method:"GET",mode:"navigate",url:origin+url},respondWith:r=>result=r});return await result;}};
}
test("App shell never precaches the redirected /index.html",async()=>{const f=setup();let p;f.events.install({waitUntil:r=>p=r});await p;assert.equal(f.requests.some(r=>new URL(r.url).pathname==="/index.html"),false);assert.equal(f.requests.every(r=>r.redirect==="error"),true);assert.equal((await f.navigate()).redirected,false);assert.equal(await(await f.navigate()).text(),"<html>correct</html>");});
test("Manual Safari navigation never returns a followed redirect in cache",async()=>{const f=setup();f.entries.set("./index.html",f.bad);f.entries.set("./",f.bad);const r=await f.navigate("/index.html");assert.equal(r.redirected,false);assert.equal(r.status,200);assert.equal(new URL(f.requests.at(-1).url).pathname,"/");assert.equal(f.requests.at(-1).redirect,"error");});

test("Decorative hero failure does not block application install",async()=>{
 const f=setup({failArt:true});let p;f.events.install({waitUntil:r=>p=r});await p;
 assert.equal(f.entries.has("./studio-hero.webp"),false);
 assert.equal(f.entries.has("./tuner-kirei.webp"),false);
 assert.equal(f.entries.has("./styles/v6-shell.css"),true);
 assert.equal((await f.navigate()).status,200);
});


test("Live catalogue requests bypass the app-shell cache",()=>{
 const f=setup();let intercepted=false;
 f.events.fetch({request:{method:"GET",mode:"cors",url:origin+"/api/catalog/search?q=fixture"},respondWith:()=>intercepted=true});
 assert.equal(intercepted,false);assert.equal(f.requests.length,0);
});
