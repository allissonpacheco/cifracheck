/* Catalog searches metadata only. No lyrics, audio preview URLs or remote
   song files are queried, embedded or downloaded by this module. */
(() => {
  "use strict";
  const MAX_CACHE=36, MAX_ROWS=18;
  const UUID=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
  const clean=(v,n=180)=>String(v??"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,n);
  const norm=v=>clean(v,300).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("pt-BR").replace(/\s*&\s*/g," e ").replace(/[^\p{L}\p{N}]+/gu," ").trim();
  const safeUuid=v=>UUID.test(String(v||""))?String(v).toLowerCase():"";
  const safeId=v=>safeUuid(v)||(/^itunes:\d{1,16}$/.test(String(v||""))?String(v):"");
  function providerName(row){return String(row?.id||"").startsWith("itunes:")?"iTunes":"MusicBrainz";}
  function appleLink(raw,id){
    const n=id.slice(7);
    try{
      const url=new URL(String(raw||""));
      if(url.protocol==="https:"&&["music.apple.com","itunes.apple.com"].includes(url.hostname)&&!url.username&&!url.password&&!url.port){
        if(url.searchParams.get("i")===n&&/\/album\//.test(url.pathname)){url.search="";url.searchParams.set("i",n);url.hash="";return url.toString();}
        if(/\/song\//.test(url.pathname)&&url.pathname.endsWith("/"+n)){url.search="";url.hash="";return url.toString();}
      }
    }catch(_){}
    return "https://music.apple.com/br/song/"+n;
  }
  const matches=(value,query)=>{const source=norm(value);return norm(query).split(" ").every(token=>source.includes(token));};
  function safeResult(raw){
    const id=safeId(raw?.id),title=clean(raw?.title),artist=clean(raw?.artist,160);
    if(!id||!title||!artist)return null;
    const provider=providerName({id}),apple=provider==="iTunes";
    return {id,provider,title,artist,album:clean(raw.album),duration:Number.isFinite(+raw.duration)&&+raw.duration>0?Math.min(86400,Math.round(+raw.duration)):0,
      releaseId:apple?"":safeUuid(raw.releaseId),releaseGroupId:apple?"":safeUuid(raw.releaseGroupId),date:clean(raw.date,10),disambiguation:clean(raw.disambiguation,100),
      metadataUrl:apple?appleLink(raw.metadataUrl,id):"https://musicbrainz.org/recording/"+id,score:Math.max(0,Math.min(100,Number(raw.score)||0))};
  }
  function safeResults(rows){const seen=new Set();return (Array.isArray(rows)?rows:[]).map(safeResult).filter(r=>r&&!seen.has(r.id)&&seen.add(r.id)).slice(0,MAX_ROWS);}
  function findExisting(result,songs){
    const sameId=safeId(result?.id)&&songs.find(song=>safeId(song.catalog?.id)===safeId(result.id));
    if(sameId)return sameId;
    const crossProvider=songs.filter(song=>safeId(song.catalog?.id)&&providerName(song.catalog)!==providerName(result)&&norm(song.title)===norm(result.title)&&norm(song.artist)===norm(result.artist)&&norm(song.album)&&norm(song.album)===norm(result.album)&&+song.catalog.duration>0&&+result.duration>0&&Math.abs(+song.catalog.duration-+result.duration)<=2);
    if(crossProvider.length===1)return crossProvider[0];
    const candidates=songs.filter(song=>!safeId(song.catalog?.id)&&norm(song.title)===norm(result.title)&&norm(song.artist)===norm(result.artist));
    const sameAlbum=candidates.find(song=>norm(song.album)&&norm(song.album)===norm(result.album));
    if(sameAlbum)return sameAlbum;
    // Unknown album on an existing personal entry is not enough to create
    // another chart silently. Reuse only an unambiguous personal entry.
    if(candidates.length===1&&(!norm(candidates[0].album)||norm(candidates[0].album)==="repertorio pessoal"))return candidates[0];
    return null;
  }
  function localResults(songs,title,artist=""){
    if(norm(title).length<2)return [];
    return songs.filter(s=>matches(s.title,title)&&(!artist||matches(s.artist,artist))).slice(0,MAX_ROWS);
  }
  function formatDuration(seconds){
    if(!Number.isFinite(+seconds)||+seconds<=0)return "";
    const n=Math.floor(+seconds);return Math.floor(n/60)+":"+String(n%60).padStart(2,"0");
  }
  function spotifyLink(song){return "https://open.spotify.com/search/"+encodeURIComponent([song.title,song.artist].filter(Boolean).join(" "));}
  function chartLink(song){return "https://www.google.com/search?q="+encodeURIComponent("site:cifraclub.com.br "+[song.title,song.artist].filter(Boolean).join(" "));}
  function selectedMetadata(result){return safeResult(result);}
  let cacheDb=null;
  function openCache(){
    if(cacheDb)return cacheDb;
    cacheDb=new Promise((resolve,reject)=>{
      if(!globalThis.indexedDB){reject(Error("Cache local indisponível."));return;}
      const req=indexedDB.open("cifracheck-catalog-cache",1);
      let expired=false;const timer=setTimeout(()=>{expired=true;reject(Error("Tempo limite lendo catálogo local."));},3000);
      req.onupgradeneeded=()=>req.result.createObjectStore("queries",{keyPath:"key"});
      req.onsuccess=()=>{clearTimeout(timer);const db=req.result;if(expired){db.close();return;}db.onversionchange=()=>{db.close();cacheDb=null};resolve(db);};
      req.onerror=()=>{clearTimeout(timer);reject(req.error)};req.onblocked=()=>{clearTimeout(timer);expired=true;reject(Error("Cache bloqueado."));};
    }).catch(error=>{cacheDb=null;throw error;});
    return cacheDb;
  }
  async function cacheRequest(op,value){
    const db=await openCache();return new Promise((resolve,reject)=>{
      let result;const tx=db.transaction("queries",op==="getAll"?"readonly":"readwrite"),store=tx.objectStore("queries");
      const timer=setTimeout(()=>{try{tx.abort()}catch(_){}reject(Error("Tempo limite na consulta local."));},3000);
      const req=op==="getAll"?store.getAll():store[op](value);
      req.onsuccess=()=>{result=req.result};tx.oncomplete=()=>{clearTimeout(timer);resolve(result)};tx.onerror=tx.onabort=()=>{clearTimeout(timer);reject(tx.error)};
    });
  }
  async function storedResults(title,artist){
    try{
      const entries=await cacheRequest("getAll"),key=norm(title)+"|"+norm(artist);
      const exact=entries.find(r=>r.key===key);
      if(exact)return safeResults(exact.rows);
      return safeResults(entries.sort((a,b)=>b.at-a.at).flatMap(r=>r.rows||[]).filter(r=>matches(r.title,title)&&(!artist||matches(r.artist,artist))));
    }catch(_){return [];}
  }
  async function rememberResults(title,artist,rows){
    try{
      await cacheRequest("put",{key:norm(title)+"|"+norm(artist),at:Date.now(),rows:safeResults(rows)});
      const entries=await cacheRequest("getAll");entries.sort((a,b)=>b.at-a.at);
      await Promise.all(entries.slice(MAX_CACHE).map(r=>cacheRequest("delete",r.key)));
    }catch(_){}
  }
  function el(tag,className,text){
    const node=document.createElement(tag);if(className)node.className=className;if(text!=null)node.textContent=text;return node;
  }
  function attach(root,{getSongs,onSelect,onExisting,onQuickSave}){
    if(!root)return null;
    const title=root.querySelector("#catalog-search-name"),artist=root.querySelector("#catalog-search-artist"),status=root.querySelector("#catalog-search-status"),results=root.querySelector("#catalog-results"),selected=root.querySelector("#catalog-selected"),submit=root.querySelector("#catalog-search-submit");
    let timer=0,revision=0,abort=null,queryKey="",lastRemote=null;
    const cancel=()=>{clearTimeout(timer);if(abort){abort.abort();abort=null;}revision++;};
    function addGroup(name,rows,local){
      if(!rows.length)return;
      results.append(el("h3","catalog-result-group",name));
      for(const row of rows){
        const button=el("button","catalog-result");button.type="button";
        button.dataset.catalogResultId=row.id;button.dataset.catalogSource=local?"local":"remote";
        const art=el("span","catalog-result-art","♫");art.setAttribute("aria-hidden","true");
        const info=el("span","catalog-result-info");info.append(el("strong",null,row.title),el("small",null,[row.artist,row.album].filter(Boolean).join(" · ")));
        const extra=local?(row.rawText?"Cifra salva":"Sem cifra"):([row.date?.slice(0,4),formatDuration(row.duration),row.disambiguation].filter(Boolean).join(" · "));
        if(extra)info.append(el("small","catalog-result-sub",extra));
        const existing=local?row:findExisting(row,getSongs());
        const action=el("span","catalog-result-action",existing?"Abrir":"＋ Adicionar");
        button.append(art,info,action);results.append(button);
        const song=local?row:{id:row.id,title:row.title,artist:row.artist,album:row.album,catalog:row};
        const artwork=window.CifraRepertoireMedia?.findArtwork(song);
        if(artwork?.artwork){
          const image=el("img");image.loading="lazy";image.decoding="async";image.referrerPolicy="no-referrer";image.alt="";
          image.addEventListener("load",()=>art.classList.add("has-art"),{once:true});
          image.addEventListener("error",()=>image.remove(),{once:true});
          art.append(image);image.src=artwork.artwork;
        }
        button.addEventListener("click",()=>{
          cancel();
          if(existing){onExisting(existing);return;}
          setSelected(row);
          onSelect(row);
        });
      }
    }
    function render(local,remote,source){
      results.replaceChildren();
      addGroup("No seu repertório",local,true);
      const cleanRemote=safeResults(remote).filter(r=>!findExisting(r,local));
      addGroup(source==="cache"?"Consultas salvas no aparelho":"Catálogo "+(cleanRemote.length?providerName(cleanRemote[0]):"de músicas"),cleanRemote,false);
    }
    function setSelected(row){
      selected.hidden=false;selected.replaceChildren();
      const art=el("div","catalog-selected-text");art.append(el("strong",null,row.title),el("small",null,[row.artist,row.album,formatDuration(row.duration)].filter(Boolean).join(" · ")));
      const note=el("small","catalog-selected-note","Dados da gravação escolhida. Falta adicionar a cifra e o áudio do seu acervo, se ainda não estiverem salvos.");
      const links=el("div","catalog-selected-links");
      for(const [caption,href] of [[providerName(row)+" ↗",row.metadataUrl],["Buscar gravação ↗",spotifyLink(row)],["Buscar cifra ↗",chartLink(row)]]){
        const a=el("a","btn",caption);a.href=href;a.target="_blank";a.rel="noopener noreferrer";links.append(a);
      }
      const quick=el("button","btn btn-primary catalog-quick-save","＋ Salvar na biblioteca");quick.type="button";quick.id="catalog-quick-save";quick.addEventListener("click",()=>onQuickSave?.());
      selected.append(art,note,links,quick);
      status.textContent="Faixa selecionada. Confira os dados e salve.";
      results.replaceChildren();
    }
    async function searchOnline(token,q,a,local,cached){
      if(token!==revision)return;
      if(typeof navigator!=="undefined"&&navigator.onLine===false){
        status.textContent=local.length||cached.length?"Sem internet. Exibindo resultados salvos.":"Sem internet. Digite os dados manualmente ou procure no repertório.";
        return;
      }
      status.textContent="Consultando catálogo…";
      const controller=new AbortController();abort=controller;
      const deadline=setTimeout(()=>controller.abort(),14500);
      try{
        const url=new URL("/api/catalog/search",location.origin);url.searchParams.set("q",q);if(a)url.searchParams.set("artist",a);
        const options={signal:controller.signal,credentials:"same-origin",headers:{"Accept":"application/json"}};
        let response=await fetch(url,options);
        if(response.status===429&&token===revision){
          status.textContent="Aguardando intervalo entre pesquisas…";
          await new Promise(resolve=>setTimeout(resolve,Math.min(5000,Math.max(2000,(Number(response.headers.get("Retry-After"))||2)*1000))));
          if(token!==revision||controller.signal.aborted)return;
          response=await fetch(url,options);
        }
        if(!response.ok)throw Error("Catálogo indisponível.");
        const payload=await response.json(),online=safeResults(payload.results);
        if(token!==revision)return;
        lastRemote={key:norm(q)+"|"+norm(a),rows:online};
        rememberResults(q,a,online);
        render(local,online,"online");
        status.textContent=local.length||online.length?local.length+" do repertório · "+online.length+" do catálogo":"Nenhum resultado. Confira o nome/artista ou preencha manualmente.";
      }catch(_){
        if(token!==revision)return;
        render(local,cached,"cache");
        status.textContent=local.length||cached.length?"Catálogo indisponível. Exibindo resultados salvos.":"Catálogo indisponível agora. Você ainda pode preencher a ficha manualmente.";
      }finally{clearTimeout(deadline);if(abort===controller)abort=null;}
    }
    async function schedule(immediate=false){
      cancel();const q=clean(title.value,90),a=clean(artist.value,90),token=revision;
      const key=norm(q)+"|"+norm(a);queryKey=key;
      selected.hidden=true;
      if(norm(q).length<2){results.replaceChildren();status.textContent="Digite pelo menos duas letras.";return;}
      const local=localResults(getSongs(),q,a);render(local,[],"cache");status.textContent=local.length?"Resultados do repertório. Buscando catálogo…":"Buscando…";
      const cached=await Promise.race([storedResults(q,a),new Promise(resolve=>setTimeout(()=>resolve([]),1000))]);if(token!==revision)return;
      render(local,cached,"cache");
      if(lastRemote?.key===key){render(local,lastRemote.rows,"online");status.textContent=lastRemote.rows.length+" resultados do catálogo";return;}
      if(immediate)searchOnline(token,q,a,local,cached);
      else timer=setTimeout(()=>searchOnline(token,q,a,local,cached),1150);
    }
    title.addEventListener("input",()=>schedule());
    artist.addEventListener("input",()=>schedule());
    [title,artist].forEach(input=>input.addEventListener("keydown",event=>{if(event.key==="Enter"){event.preventDefault();schedule(true);}}));
    submit.addEventListener("click",()=>schedule(true));
    return {reset(existing){cancel();queryKey="";lastRemote=null;title.value="";artist.value="";results.replaceChildren();selected.hidden=true;status.textContent="Digite o nome da música.";root.hidden=Boolean(existing);},setSelected,cancel,clearSelection(){selected.hidden=true;status.textContent="Dados alterados manualmente."}};
  }
  const api={safeResult,safeResults,findExisting,localResults,formatDuration,spotifyLink,chartLink,selectedMetadata,attach,normalize:norm,providerName,storedResults,rememberResults};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(typeof window!=="undefined")window.CifraCatalog=api;
})();
