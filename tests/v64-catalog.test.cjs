const test=require("node:test");
const assert=require("node:assert/strict");
const catalog=require("../public/js/catalog.js");
const media=require("../public/js/repertoire-media.js");
const id="11111111-1111-4111-8111-111111111111",release="22222222-2222-4222-8222-222222222222",group="33333333-3333-4333-8333-333333333333";
const metadata={id,title:"Estudo de teste",artist:"Dupla de teste",album:"Álbum fictício",duration:120,releaseId:release,releaseGroupId:group};
test("online catalog accepts only recording metadata, discards external audio/chart URLs",()=>{
 const result=catalog.safeResult({...metadata,previewUrl:"https://invalid.test/audio.mp3",lyrics:"not provided",metadataUrl:"javascript:alert(1)"});
 assert.equal(result.title,metadata.title);assert.equal(result.metadataUrl,"https://musicbrainz.org/recording/"+id);
 assert.equal("previewUrl" in result,false);assert.equal("lyrics" in result,false);assert.equal(catalog.safeResult({...metadata,id:"../unsafe"}),null);
 assert.equal(catalog.safeResults([metadata,metadata]).length,1);
 assert.match(catalog.spotifyLink(result),/^https:\/\/open\.spotify\.com\/search\//);
 assert.match(catalog.chartLink(result),/^https:\/\/www\.google\.com\/search\?q=/);
});
test("local search ignores accents; exact recording can reuse existing chart but distinct variants are kept",()=>{
 const songs=[{id:"local1",title:"Estúdo de teste",artist:"Dupla de teste",album:"Álbum fictício",rawText:"C G Am F"},{id:"local2",title:"Variação",artist:"Outra"}];
 assert.equal(catalog.localResults(songs,"estudo","dupla").length,1);
 assert.equal(catalog.findExisting(metadata,songs).id,"local1");
 const variant={...songs[0],catalog:{...metadata,id:"44444444-4444-4444-8444-444444444444"}};
 assert.equal(catalog.findExisting(metadata,[variant]),null);
 const exact={...variant,catalog:metadata};assert.equal(catalog.findExisting(metadata,[exact]).id,"local1");
});
test("verified recording release id produces a CAA candidate without using third-party image URLs",()=>{
 const song={title:metadata.title,artist:metadata.artist,album:metadata.album,catalog:{...metadata,artwork:"https://invalid.test/cover"}};
 const cover=media.findCover(song);assert.equal(cover.artwork,"https://coverartarchive.org/release/"+release+"/front-250");
 assert.equal(media.findCover({...song,title:"Different song"}),null);
});
test("real 5s crop WAV contains the selected samples, not a new rhythm",async()=>{
 const rate=8000,length=12*rate,channels=2;
 const samples=Array.from({length:channels},(_,ch)=>Float32Array.from({length},(_,i)=>{
    const freq=i<6*rate?220:440;return Math.sin(2*Math.PI*(freq+ch*30)*i/rate)*0.5;
 }));
 const audio={sampleRate:rate,length,numberOfChannels:channels,getChannelData:ch=>samples[ch]};
 const slice=media.encodeSlice(audio,6);
 assert.equal(slice.duration,5);assert.equal(slice.start,6);assert.equal(slice.blob.type,"audio/wav");
 const bytes=await slice.blob.arrayBuffer(),view=new DataView(bytes);
 assert.equal(view.getUint32(40,true),5*rate*channels*2);
 for(const frame of [0,17,33,110,7999,32010,39999])for(let ch=0;ch<channels;ch++){
   const s=samples[ch][6*rate+frame],expected=Math.round(s<0?s*32768:s*32767)||0;
   assert.equal(view.getInt16(44+(frame*channels+ch)*2,true),expected);
 }
 assert.equal(media.encodeSlice(audio,99).start,7);
});
test("worker escapes search input, keeps artist join spacing and strips unsupported fields",async()=>{
 const {buildRecordingQuery,formatRecordings}=await import("../catalog-worker.js");
 const query=buildRecordingQuery('Rock "OR" + *','Dupla & Voz');
 assert.match(query,/recording:/);assert.match(query,/artist:/);assert.match(query,/\\"OR\\"/);
 const record={id,title:"Estudo de teste","artist-credit":[{name:"Dupla",joinphrase:" & "},{name:"Voz"}],score:95,length:120000,releases:[{id:release,title:"Álbum fictício",status:"Official",country:"BR","release-group":{id:group,"primary-type":"Album"}}],preview:"https://invalid.test/no.mp3",lyrics:"not included"};
 const rows=formatRecordings({recordings:[record,record]},"Estudo","Dupla");
 assert.equal(rows.length,1);assert.equal(rows[0].artist,"Dupla & Voz");assert.equal(rows[0].releaseId,release);assert.equal(rows[0].duration,120);
 assert.equal("preview" in rows[0],false);assert.equal("lyrics" in rows[0],false);
});
test("worker only fetches a fixed metadata endpoint, rejects invalid/cross-origin requests",async()=>{
 const {catalogSearch}=await import("../catalog-worker.js");
 const previous=global.fetch;let called=0;
 global.fetch=async(url,options)=>{called++;const u=new URL(url);assert.equal(u.origin,"https://musicbrainz.org");assert.equal(u.pathname,"/ws/2/recording/");assert.equal(u.searchParams.get("fmt"),"json");assert.match(options.headers["User-Agent"],/CifraCheck\/6\.4/);
 return new Response(JSON.stringify({recordings:[{id,title:"Estudo de teste","artist-credit":[{name:"Dupla de teste"}]}]}),{headers:{"Content-Type":"application/json"}});};
 try{
 const invalid=await catalogSearch(new Request("https://app.test/api/catalog/search?q=x"),{});assert.equal(invalid.status,400);
 const bad=await catalogSearch(new Request("https://app.test/api/catalog/search?q=estudo",{headers:{"Origin":"https://other.test"}}),{});assert.equal(bad.status,403);
 const good=await catalogSearch(new Request("https://app.test/api/catalog/search?q=estudo"),{});assert.equal(good.status,200);const payload=await good.json();assert.equal(payload.source,"MusicBrainz");assert.equal(payload.results[0].id,id);
 const limited=await catalogSearch(new Request("https://app.test/api/catalog/search?q=outra"),{});assert.equal(limited.status,429);assert.equal(called,1);
 }finally{global.fetch=previous;}
});

test("Apple fallback returns only whitelisted song metadata, no previews or artwork",async()=>{
 const {formatApple}=await import("../catalog-worker.js");
 const track={wrapperType:"track",kind:"song",trackId:123456,trackName:"Estudo de teste",artistName:"Dupla de teste",collectionName:"Álbum fictício",trackTimeMillis:120000,trackViewUrl:"https://music.apple.com/br/album/estudo/1234?i=123456&uo=4",previewUrl:"https://invalid.test/protected.m4a",artworkUrl100:"https://invalid.test/art.jpg"};
 const rows=formatApple({results:[track,{...track,kind:"music-video"}]},"Estudo","Dupla");
 assert.equal(rows.length,1);const row=rows[0];assert.equal(row.id,"itunes:123456");assert.equal(row.duration,120);
 assert.equal(row.metadataUrl,"https://music.apple.com/br/album/estudo/1234?i=123456");
 assert.equal("previewUrl" in row,false);assert.equal("artworkUrl100" in row,false);
 const selected=catalog.safeResult({...row,releaseId:release,metadataUrl:"javascript:alert(1)"});
 assert.equal(selected.metadataUrl,"https://music.apple.com/br/song/123456");assert.equal(selected.releaseId,"");
 assert.equal(catalog.providerName(selected),"iTunes");assert.equal(media.findCover({...selected,catalog:selected}),null);
 assert.equal(catalog.findExisting(row,[{id:"local",title:row.title,artist:row.artist,album:row.album,catalog:metadata}]).id,"local");
 assert.equal(catalog.findExisting(row,[{id:"local",title:row.title,artist:row.artist,album:row.album,catalog:{...row,id:"itunes:999"}}]),null);
});
test("MusicBrainz outage falls back to fixed Brazilian metadata-only endpoint and keeps separate throttle",async()=>{
 const {catalogSearch}=await import("../catalog-worker.js?fallback-test");
 const previous=global.fetch,calls=[];
 global.fetch=async(url)=>{
   const u=new URL(url);calls.push(u.origin);
   if(u.origin==="https://musicbrainz.org")return new Response("",{status:503});
   assert.equal(u.origin,"https://itunes.apple.com");assert.equal(u.pathname,"/search");
   assert.equal(u.searchParams.get("country"),"BR");assert.equal(u.searchParams.get("entity"),"song");
   return new Response(JSON.stringify({results:[{wrapperType:"track",kind:"song",trackId:123456,trackName:"Faixa de teste",artistName:"Artista fictício",previewUrl:"https://invalid.test/audio",artworkUrl100:"https://invalid.test/art"}]}));
 };
 try{
   const response=await catalogSearch(new Request("https://app.test/api/catalog/search?q=faixa"),{});
   assert.equal(response.status,200);const payload=await response.json();assert.equal(payload.source,"iTunes");assert.equal(payload.results[0].id,"itunes:123456");assert.doesNotMatch(JSON.stringify(payload),/invalid\.test/);
   const limited=await catalogSearch(new Request("https://app.test/api/catalog/search?q=outra"),{});assert.equal(limited.status,429);assert.deepEqual(calls,["https://musicbrainz.org","https://itunes.apple.com"]);
 }finally{global.fetch=previous;}
});

test("browser direct metadata fallback on gateway failure discards all preview and art fields",async()=>{
 const calls=[],status=[];
 const rows=await catalog.onlineResults("Faixa de teste","Artista fictício",{origin:"https://app.test",signal:new AbortController().signal,onStatus:s=>status.push(s),fetcher:async(raw,options)=>{
   const url=new URL(raw);calls.push(url);
   if(url.origin==="https://app.test")return new Response("",{status:503});
   assert.equal(url.origin,"https://itunes.apple.com");assert.equal(url.pathname,"/search");assert.equal(url.searchParams.get("term"),"Faixa de teste Artista fictício");
   assert.equal(url.searchParams.get("country"),"BR");assert.equal(url.searchParams.get("entity"),"song");
   assert.equal(options.credentials,"omit");assert.equal(options.referrerPolicy,"no-referrer");assert.equal(options.redirect,"error");
   return new Response(JSON.stringify({results:[{wrapperType:"track",kind:"song",trackId:900,trackName:"Faixa de teste",artistName:"Artista fictício",collectionName:"Álbum fictício",trackTimeMillis:123000,previewUrl:"https://invalid.test/audio",artworkUrl100:"https://invalid.test/image",trackViewUrl:"https://music.apple.com/br/album/estudo/123?i=900"},{wrapperType:"track",kind:"music-video",trackId:901,trackName:"Not a song",artistName:"A"}]}));
 }});
 assert.equal(rows.length,1);assert.equal(rows[0].id,"itunes:900");assert.equal(rows[0].duration,123);assert.equal(rows[0].metadataUrl,"https://music.apple.com/br/album/estudo/123?i=900");assert.doesNotMatch(JSON.stringify(rows),/invalid\.test/);assert.equal(calls.length,2);assert.ok(status.some(s=>s.includes("iTunes diretamente")));
});
test("browser does not use direct API to bypass gateway 429",async()=>{
 const fresh=(delete require.cache[require.resolve("../public/js/catalog.js")],require("../public/js/catalog.js"));
 const calls=[];
 await assert.rejects(fresh.onlineResults("Faixa de teste","",{origin:"https://app.test",signal:new AbortController().signal,fetcher:async(raw)=>{
   calls.push(new URL(raw).origin);return new Response("",{status:429,headers:{"Retry-After":"2"}});
 }}),/Aguarde alguns segundos/);
 assert.deepEqual(calls,["https://app.test","https://app.test"]);
});
