/* Metadata-only MusicBrainz gateway. No audio, lyrics, URL proxy or API secrets.
 * Documentation: https://musicbrainz.org/doc/MusicBrainz_API/Search
 * Rate limit/UA: https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting
 * Cache only public recording metadata, never the user's chart or audio. */
const UA="CifraCheck/6.4 (+https://github.com/allissonpacheco/cifracheck)";
const UUID=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const MAX_RESULTS=18;
const clean=(v,max=180)=>String(v??"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,max);
const safeId=v=>UUID.test(String(v||""))?String(v).toLowerCase():"";
const normalized=v=>clean(v,200).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
const luceneLiteral=v=>'"'+clean(v,90).replace(/[\\"]/g,"\\$&")+'"';
function tokens(v){return clean(v,90).match(/[\p{L}\p{N}]+/gu)?.slice(0,12)||[];}
function buildRecordingQuery(title,artist=""){
  const words=tokens(title), terms=words.map(luceneLiteral).join(" AND ");
  if(!terms)return "";
  const titleExpr=words.length===1?"recording:"+luceneLiteral(words[0]):"(recording:"+luceneLiteral(title)+"^4 OR recording:("+terms+"))";
  const artistWords=tokens(artist);
  return artistWords.length?titleExpr+" AND artist:("+artistWords.map(luceneLiteral).join(" AND ")+")":titleExpr;
}
function credit(record){
  if(!Array.isArray(record["artist-credit"]))return "";
  const parts=record["artist-credit"].slice(0,8);
  return clean(parts.map((item,i)=>clean(item?.name||item?.artist?.name,120)+(i<parts.length-1?(String(item?.joinphrase||", ").replace(/[\u0000-\u001f\u007f]/g," ").slice(0,20)):"")).join("").replace(/\s+/g," "),160);
}
function releaseFor(record){
  const list=(Array.isArray(record.releases)?record.releases:[]).filter(r=>safeId(r?.id)&&clean(r.title)).slice(0,30);
  function rank(r){
    return (r.status==="Official"?20:0)+(["BR","XW"].includes(r.country)?8:0)+(r["release-group"]?.["primary-type"]==="Album"?3:0)-
     ((r["release-group"]?.["secondary-types"]||[]).includes("Compilation")?3:0)+(safeId(r["release-group"]?.id)?2:0);
  }
  return list.sort((a,b)=>rank(b)-rank(a)||String(a.date||"9999").localeCompare(String(b.date||"9999")))[0]||null;
}
function formatRecordings(input,title,artist=""){
  const list=Array.isArray(input?.recordings)?input.recordings:[];
  const seenIds=new Set(),seenRows=new Set(),rows=[];
  for(const record of list.slice(0,50)){
    const id=safeId(record?.id),name=clean(record?.title),performer=credit(record);
    if(!id||!name||!performer||seenIds.has(id))continue;
    seenIds.add(id);
    const release=releaseFor(record),album=clean(release?.title),releaseId=safeId(release?.id),releaseGroupId=safeId(release?.["release-group"]?.id);
    const seconds=Number(record.length)>0&&Number(record.length)<24*60*60*1000?Math.round(Number(record.length)/1000):0;
    const rowKey=[normalized(name),normalized(performer),normalized(album),seconds].join("|");
    if(seenRows.has(rowKey))continue;seenRows.add(rowKey);
    rows.push({id,title:name,artist:performer,album,duration:seconds,releaseId,releaseGroupId,
      date:clean(record["first-release-date"]||release?.date,10),
      disambiguation:clean(record.disambiguation,100),
      metadataUrl:"https://musicbrainz.org/recording/"+id,
      score:Number.isFinite(+record.score)?Math.max(0,Math.min(100,+record.score)):0
    });
  }
  const target=normalized(title),who=normalized(artist);
  const quality=r=>r.score+(normalized(r.title)===target?35:normalized(r.title).startsWith(target)?15:0)+(who&&normalized(r.artist)===who?25:0);
  return rows.sort((a,b)=>quality(b)-quality(a)).slice(0,MAX_RESULTS);
}
const json=(body,status=200,extra={})=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json; charset=utf-8","X-Content-Type-Options":"nosniff","Cache-Control":"no-store",...extra}});
// Per-isolate gate. Do not share unresolved fetch promises between Worker
// request contexts (Cloudflare I/O objects are request-bound).
let nextUpstreamAt=0,inFlight=false;
async function upstream(title,artist){
  if(inFlight||Date.now()<nextUpstreamAt)return {status:429,message:"Aguarde alguns segundos entre pesquisas."};
  inFlight=true;nextUpstreamAt=Date.now()+1100;
  const url=new URL("https://musicbrainz.org/ws/2/recording/");
  url.searchParams.set("query",buildRecordingQuery(title,artist));url.searchParams.set("fmt","json");url.searchParams.set("limit","30");
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6500);
  try{
    const response=await fetch(url.toString(),{headers:{"Accept":"application/json","User-Agent":UA},signal:controller.signal,redirect:"error"});
    if(!response.ok)return {status:response.status===429||response.status===503?503:502,message:"Catálogo temporariamente indisponível."};
    const raw=await response.json();
    return {status:200,results:formatRecordings(raw,title,artist)};
  }catch(_){return {status:503,message:"Não foi possível consultar o catálogo agora."};}
  finally{clearTimeout(timer);inFlight=false;}
}
async function catalogSearch(request,ctx){
  const url=new URL(request.url);
  if(request.method!=="GET")return json({error:"Método não permitido."},405,{"Allow":"GET"});
  if(request.headers.get("Sec-Fetch-Site")==="cross-site"||request.headers.get("Origin")&&request.headers.get("Origin")!==url.origin)return json({error:"Consulta permitida apenas no aplicativo."},403);
  const title=clean(url.searchParams.get("q"),90),artist=clean(url.searchParams.get("artist"),90);
  if(title.length<2||!buildRecordingQuery(title,artist))return json({error:"Digite pelo menos duas letras do nome da música."},400);
  const canonical=new URL("/api/catalog/search",url.origin);canonical.searchParams.set("q",title.toLocaleLowerCase("pt-BR"));
  if(artist)canonical.searchParams.set("artist",artist.toLocaleLowerCase("pt-BR"));
  const cacheKey=new Request(canonical.toString(),{method:"GET"});
  const cache=globalThis.caches?.default;
  if(cache){try{const cached=await cache.match(cacheKey);if(cached)return cached;}catch(_){}}
  const result=await upstream(title,artist);
  if(result.status!==200)return json({error:result.message,results:[]},result.status,{"Retry-After":result.status===429?"2":"5"});
  const response=json({source:"MusicBrainz",results:result.results},200,{"Cache-Control":"public,max-age=86400"});
  if(cache&&ctx?.waitUntil)ctx.waitUntil(cache.put(cacheKey,response.clone()).catch(()=>{}));
  return response;
}
export {buildRecordingQuery,formatRecordings,catalogSearch};
export default {async fetch(request,env,ctx){
  const path=new URL(request.url).pathname;
  if(path==="/api/catalog/search")return catalogSearch(request,ctx);
  if(path.startsWith("/api/"))return json({error:"Rota desconhecida."},404);
  return env.ASSETS.fetch(request);
}};
