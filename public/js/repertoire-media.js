/* Local, user-supplied media only. Catalog artwork links point to real verified
   release metadata; no recordings are retrieved, embedded, or generated. */
(() => {
  "use strict";
  const DB_NAME = "cifracheck-media-v1", STORE = "items";
  const MAX_AUDIO = 12 * 1024 * 1024, MAX_COVER = 2 * 1024 * 1024;
  let opening = null;
  const pending = new Map(), coverUrls = new Map();
  let knownKeys = null;
  const normalize = value => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("pt-BR").replace(/\s+&\s+/g," e ").replace(/[^a-z0-9]+/g," ").trim();
  const key = (songId,kind) => kind + ":" + String(songId);
  const covers = [];
  function reference(releaseId, album, artist, titles) {
    for(const title of titles) covers.push({title,artist,album,releaseId});
  }
  // The source pages list both the matched track and album artist. Where the
  // repertoire uses a cover/medley, show this explicitly as an alternate
  // reference version rather than claiming it is the artist's recording.
  reference("40f661de-85c8-434c-a6dd-bc0228618b62","De Volta aos Bares","Bruno & Marrone",["Duas Vezes Você","Não Tente Me Impedir","Favo de Mel"]);
  reference("7a9940f6-b5e7-466d-912e-9cca14592af3","Borboletas","Victor & Leo",["Borboletas"]);
  reference("617b61b4-15a0-429d-8a4d-d63753b4e81b","Sonhos, amores e sucessos","Bruno & Marrone",["Vida vazia","Programa de fim de semana","Te amar foi ilusão","Bijuteria","Ligação urbana","Inevitável"]);
  function findCover(song) {
    const names=[song.artist,song.refArtist].filter(Boolean).map(normalize);
    const match=covers.find(r=>normalize(r.title)===normalize(song.title)&&names.includes(normalize(r.artist)));
    if(!match)return null;
    return {...match,kind:"release",artwork:"https://coverartarchive.org/release/"+match.releaseId+"/front-250",source:"https://musicbrainz.org/release/"+match.releaseId,reference:normalize(song.artist)!==normalize(match.artist)||Boolean(song.album&&normalize(song.album)!==normalize(match.album))};
  }
  // Exact credited artist portrait fallback. Every thumbnail and license
  // was checked against Wikimedia Commons; no fabricated album art.
  const portraits = [
  {
    "artist": "Bruno & Marrone",
    "artwork": "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c1/Bruno_%26_Marrone_2020.png/250px-Bruno_%26_Marrone_2020.png",
    "source": "https://commons.wikimedia.org/wiki/File:Bruno_%26_Marrone_2020.png",
    "credit": "Kleo Dibah",
    "license": "CC BY 3.0",
    "licenseUrl": "https://creativecommons.org/licenses/by/3.0"
  },
  {
    "artist": "Victor & Leo",
    "artwork": "https://upload.wikimedia.org/wikipedia/commons/thumb/7/7c/Victor_%26_Leo_Teleton_AACD_2015.jpg/250px-Victor_%26_Leo_Teleton_AACD_2015.jpg",
    "source": "https://commons.wikimedia.org/wiki/File:Victor_%26_Leo_Teleton_AACD_2015.jpg",
    "credit": "Renato  Cipriano",
    "license": "CC BY-SA 4.0",
    "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0"
  },
  {
    "artist": "Henrique & Juliano",
    "artwork": "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a8/Henrique_%26_Juliano_-_Citibank_Hall_%2838306450541%29.jpg/250px-Henrique_%26_Juliano_-_Citibank_Hall_%2838306450541%29.jpg",
    "source": "https://commons.wikimedia.org/wiki/File:Henrique_%26_Juliano_-_Citibank_Hall_(38306450541).jpg",
    "credit": "Teca  Lamboglia  from São Paulo, Brasil",
    "license": "CC BY 2.0",
    "licenseUrl": "https://creativecommons.org/licenses/by/2.0"
  },
  {
    "artist": "Zezé Di Camargo & Luciano",
    "artwork": "https://upload.wikimedia.org/wikipedia/commons/thumb/5/59/Zez%C3%A9_Di_Camargo_e_Luciano_-_Lady_Night_-_2020.png/250px-Zez%C3%A9_Di_Camargo_e_Luciano_-_Lady_Night_-_2020.png",
    "source": "https://commons.wikimedia.org/wiki/File:Zez%C3%A9_Di_Camargo_e_Luciano_-_Lady_Night_-_2020.png",
    "credit": "Multishow",
    "license": "CC BY 3.0",
    "licenseUrl": "https://creativecommons.org/licenses/by/3.0"
  },
  {
    "artist": "Adriana Calcanhotto",
    "artwork": "https://upload.wikimedia.org/wikipedia/commons/thumb/7/7e/Adriana_Calcanhotto_2015.JPG/250px-Adriana_Calcanhotto_2015.JPG",
    "source": "https://commons.wikimedia.org/wiki/File:Adriana_Calcanhotto_2015.JPG",
    "credit": "26° Prêmio da Música Brasileira",
    "license": "CC BY 2.0",
    "licenseUrl": "https://creativecommons.org/licenses/by/2.0"
  },
  {
    "artist": "Caetano Veloso",
    "artwork": "https://upload.wikimedia.org/wikipedia/commons/thumb/9/95/Caetano_Veloso_entrevista_Haddad_%C2%B7_23-06-2022_%C2%B7_S%C3%A3o_Paulo_%28SP%29_%2852433690124%29_%28cropped%29.jpg/250px-Caetano_Veloso_entrevista_Haddad_%C2%B7_23-06-2022_%C2%B7_S%C3%A3o_Paulo_%28SP%29_%2852433690124%29_%28cropped%29.jpg",
    "source": "https://commons.wikimedia.org/wiki/File:Caetano_Veloso_entrevista_Haddad_%C2%B7_23-06-2022_%C2%B7_S%C3%A3o_Paulo_(SP)_(52433690124)_(cropped).jpg",
    "credit": "Fora do Eixo",
    "license": "CC BY-SA 2.0",
    "licenseUrl": "https://creativecommons.org/licenses/by-sa/2.0"
  },
  {
    "artist": "Guilherme & Santiago",
    "artwork": "https://upload.wikimedia.org/wikipedia/commons/thumb/3/39/00_guilherme_e_santiago_bsb.jpg/250px-00_guilherme_e_santiago_bsb.jpg",
    "source": "https://commons.wikimedia.org/wiki/File:00_guilherme_e_santiago_bsb.jpg",
    "credit": "Olimor",
    "license": "CC BY-SA 3.0",
    "licenseUrl": "https://creativecommons.org/licenses/by-sa/3.0"
  },
  {
    "artist": "Roupa Nova",
    "artwork": "https://upload.wikimedia.org/wikipedia/commons/thumb/f/ff/Show_da_Banda_Roupa_Nova%2C_18_July_2008.jpg/250px-Show_da_Banda_Roupa_Nova%2C_18_July_2008.jpg",
    "source": "https://commons.wikimedia.org/wiki/File:Show_da_Banda_Roupa_Nova,_18_July_2008.jpg",
    "credit": "Lyavelino",
    "license": "CC BY-SA 4.0",
    "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0"
  },
  {
    "artist": "Gusttavo Lima",
    "artwork": "https://upload.wikimedia.org/wikipedia/commons/thumb/b/b1/Gusttavo_Lima_Extrema_-_MG_GL-71.jpg/250px-Gusttavo_Lima_Extrema_-_MG_GL-71.jpg",
    "source": "https://commons.wikimedia.org/wiki/File:Gusttavo_Lima_Extrema_-_MG_GL-71.jpg",
    "credit": "BaladaDigital2",
    "license": "CC0",
    "licenseUrl": "http://creativecommons.org/publicdomain/zero/1.0/deed.en"
  },
  {
    "artist": "Jorge & Mateus",
    "artwork": "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ae/Show_Jorge_e_Mateus_-_Villa_Country_-_27039561752.jpg/250px-Show_Jorge_e_Mateus_-_Villa_Country_-_27039561752.jpg",
    "source": "https://commons.wikimedia.org/wiki/File:Show_Jorge_e_Mateus_-_Villa_Country_-_27039561752.jpg",
    "credit": "Renato  Cipriano",
    "license": "CC BY-SA 4.0",
    "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0"
  },
  {
    "artist": "Cristiano Araújo",
    "artwork": "https://upload.wikimedia.org/wikipedia/commons/thumb/3/38/Crisaraujo_fanfest.JPG/250px-Crisaraujo_fanfest.JPG",
    "source": "https://commons.wikimedia.org/wiki/File:Crisaraujo_fanfest.JPG",
    "credit": "Plinio Xavier/ComCopa",
    "license": "CC BY 3.0 br",
    "licenseUrl": "https://creativecommons.org/licenses/by/3.0/br/deed.en"
  },
  {
    "artist": "Rick & Renner",
    "artwork": "https://upload.wikimedia.org/wikipedia/commons/thumb/8/87/Verao_Maior_Parana-Rick_e_Renner-13-01-24_54_%28cropped%29.jpg/250px-Verao_Maior_Parana-Rick_e_Renner-13-01-24_54_%28cropped%29.jpg",
    "source": "https://commons.wikimedia.org/wiki/File:Verao_Maior_Parana-Rick_e_Renner-13-01-24_54_(cropped).jpg",
    "credit": "Ari Dias/AEN",
    "license": "CC0",
    "licenseUrl": "http://creativecommons.org/publicdomain/zero/1.0/deed.en"
  },
  {
    "artist": "Gian & Giovani",
    "artwork": "https://upload.wikimedia.org/wikipedia/commons/thumb/b/bc/Os_irm%C3%A3os_Gian_e_Giovani.jpg/250px-Os_irm%C3%A3os_Gian_e_Giovani.jpg",
    "source": "https://commons.wikimedia.org/wiki/File:Os_irm%C3%A3os_Gian_e_Giovani.jpg",
    "credit": "Erivelton EB",
    "license": "CC BY-SA 4.0",
    "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0"
  },
  {
    "artist": "Marília Mendonça",
    "artwork": "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c7/Marilia_Mendonca_Pecuaria_de_Goiania_2018_2.jpg/250px-Marilia_Mendonca_Pecuaria_de_Goiania_2018_2.jpg",
    "source": "https://commons.wikimedia.org/wiki/File:Marilia_Mendonca_Pecuaria_de_Goiania_2018_2.jpg",
    "credit": "Record Goiás",
    "license": "CC BY 3.0",
    "licenseUrl": "https://creativecommons.org/licenses/by/3.0"
  },
  {
    "artist": "Chico Rey & Paraná",
    "artwork": "https://upload.wikimedia.org/wikipedia/commons/thumb/5/52/Chico_Rey_%26_Paran%C3%A1_-_Programa_Variedades.png/250px-Chico_Rey_%26_Paran%C3%A1_-_Programa_Variedades.png",
    "source": "https://commons.wikimedia.org/wiki/File:Chico_Rey_%26_Paran%C3%A1_-_Programa_Variedades.png",
    "credit": "Programa Variedades",
    "license": "CC BY 3.0",
    "licenseUrl": "https://creativecommons.org/licenses/by/3.0"
  },
  {
    "artist": "Matogrosso & Mathias",
    "artwork": "https://upload.wikimedia.org/wikipedia/commons/thumb/7/70/Matogrosso%26mathias_cnovas.png/250px-Matogrosso%26mathias_cnovas.png",
    "source": "https://commons.wikimedia.org/wiki/File:Matogrosso%26mathias_cnovas.png",
    "credit": "Olimor",
    "license": "CC BY-SA 3.0",
    "licenseUrl": "https://creativecommons.org/licenses/by-sa/3.0"
  },
  {
    "artist": "Chitãozinho & Xororó",
    "artwork": "https://upload.wikimedia.org/wikipedia/commons/thumb/4/42/Chit%C3%A3ozinho_%26_Xoror%C3%B3_-_Tom_Brasil_%2836014882534%29.jpg/250px-Chit%C3%A3ozinho_%26_Xoror%C3%B3_-_Tom_Brasil_%2836014882534%29.jpg",
    "source": "https://commons.wikimedia.org/wiki/File:Chit%C3%A3ozinho_%26_Xoror%C3%B3_-_Tom_Brasil_(36014882534).jpg",
    "credit": "Teca  Lamboglia  from São Paulo, Brasil",
    "license": "CC BY 2.0",
    "licenseUrl": "https://creativecommons.org/licenses/by/2.0"
  },
  {
    "artist": "Darvin",
    "artwork": "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a9/Darvin_Divulga%C3%A7%C3%A3o.jpg/250px-Darvin_Divulga%C3%A7%C3%A3o.jpg",
    "source": "https://commons.wikimedia.org/wiki/File:Darvin_Divulga%C3%A7%C3%A3o.jpg",
    "credit": "Filipefreeman",
    "license": "CC BY-SA 4.0",
    "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0"
  },
  {
    "artist": "Diego & Victor Hugo",
    "artwork": "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d6/Diego_%26_Victor_Hugo_ao_vivo_em_Angra_dos_Reis_%2807.Jan.2023%29_-_12.jpg/250px-Diego_%26_Victor_Hugo_ao_vivo_em_Angra_dos_Reis_%2807.Jan.2023%29_-_12.jpg",
    "source": "https://commons.wikimedia.org/wiki/File:Diego_%26_Victor_Hugo_ao_vivo_em_Angra_dos_Reis_(07.Jan.2023)_-_12.jpg",
    "credit": "Minerva97",
    "license": "CC0",
    "licenseUrl": "http://creativecommons.org/publicdomain/zero/1.0/deed.en"
  },
  {
    "artist": "Zé Neto & Cristiano",
    "artwork": "https://upload.wikimedia.org/wikipedia/commons/thumb/3/3e/Ze_Neto_e_Cristiano_2026.png/250px-Ze_Neto_e_Cristiano_2026.png",
    "source": "https://commons.wikimedia.org/wiki/File:Ze_Neto_e_Cristiano_2026.png",
    "credit": "BrunoGuedes1",
    "license": "CC0",
    "licenseUrl": "http://creativecommons.org/publicdomain/zero/1.0/deed.en"
  },
  {
    "artist": "Humberto & Ronaldo",
    "artwork": "https://upload.wikimedia.org/wikipedia/commons/thumb/1/1f/Humberto_%26_Ronaldo_2023.png/250px-Humberto_%26_Ronaldo_2023.png",
    "source": "https://commons.wikimedia.org/wiki/File:Humberto_%26_Ronaldo_2023.png",
    "credit": "Record Goiás",
    "license": "CC BY 3.0",
    "licenseUrl": "https://creativecommons.org/licenses/by/3.0"
  }
];
  function findPortrait(song){
    const exact=portraits.find(p=>normalize(p.artist)===normalize(song.artist));
    const references=String(song.refArtist||"").split("/").map(normalize).filter(Boolean);
    const referencePortrait=portraits.find(p=>references.includes(normalize(p.artist)));
    const participants=String(song.artist||"").split(",").map(normalize).filter(Boolean);
    const participant=portraits.find(p=>participants.includes(normalize(p.artist)));
    if(exact)return {...exact,kind:"portrait",role:"artista"};
    if(participant)return {...participant,kind:"portrait",role:"participante"};
    if(referencePortrait)return {...referencePortrait,kind:"portrait",role:"referência"};
    return null;
  }
  function findArtwork(song){return findCover(song)||findPortrait(song);}
  function artworkCaption(selection){
    if(selection.kind==="release")return (selection.reference?"Capa de edição de referência: ":"Capa do lançamento: ")+selection.album+" · "+selection.artist;
    return (selection.role==="referência"?"Foto do artista de referência: ":selection.role==="participante"?"Foto de participante: ":"Foto do artista: ")+selection.artist+" · "+selection.credit+" · "+selection.license;
  }
  function serviceLink(song,referenceVersion=false){
    const artist=referenceVersion ? song.refArtist : song.artist;
    return "https://open.spotify.com/search/"+encodeURIComponent([song.title,artist].filter(Boolean).join(" "));
  }
  function open() {
    if(opening)return opening;
    opening=new Promise((resolve,reject)=>{
      if(!globalThis.indexedDB){reject(Error("Armazenamento de mídia indisponível."));return;}
      const request=indexedDB.open(DB_NAME,1);
      const timeout=setTimeout(()=>reject(Error("Tempo limite lendo mídia local.")),4500);
      request.onupgradeneeded=()=>request.result.createObjectStore(STORE,{keyPath:"key"});
      request.onsuccess=()=>{clearTimeout(timeout);const db=request.result;db.onversionchange=()=>{db.close();opening=null};resolve(db);};
      request.onerror=()=>{clearTimeout(timeout);reject(request.error||Error("Não foi possível abrir a mídia local."));};
      request.onblocked=()=>{clearTimeout(timeout);reject(Error("Feche outras abas do aplicativo e tente novamente."));};
    }).catch(error=>{opening=null;throw error});
    return opening;
  }
  async function request(operation,value){
    const db=await open();
    return new Promise((resolve,reject)=>{
      let result;
      const transaction=db.transaction(STORE,["get","getAll","getAllKeys"].includes(operation)?"readonly":"readwrite");
      const timer=setTimeout(()=>{try{transaction.abort()}catch(_){}reject(Error("Tempo limite no armazenamento de mídia."))},5000);
      const store=transaction.objectStore(STORE);
      const req=["getAll","getAllKeys"].includes(operation)?store[operation]():store[operation](value);
      req.onsuccess=()=>{result=req.result};
      transaction.oncomplete=()=>{clearTimeout(timer);resolve(result)};
      transaction.onabort=transaction.onerror=()=>{clearTimeout(timer);reject(transaction.error||Error("Falha gravando mídia local."));};
    });
  }
  async function get(songId,kind){
    const id=key(songId,kind);
    if(kind==="preview")return request("get",id).then(x=>x||null);
    if(!pending.has(id))pending.set(id,request("get",id).then(x=>x||null).catch(e=>{pending.delete(id);throw e}));
    return pending.get(id);
  }
  async function put(songId,kind,blob,metadata={}){
    if(!["preview","cover"].includes(kind)||!songId||!(blob instanceof Blob)||!blob.size||blob.size>(kind==="preview"?MAX_AUDIO:MAX_COVER))throw Error("Arquivo de mídia inválido ou grande demais.");
    const record={key:key(songId,kind),songId:String(songId),kind,blob,type:blob.type||metadata.type||"",name:String(metadata.name||"").slice(0,180),duration:kind==="preview"?Number(metadata.duration)||0:0,updatedAt:metadata.updatedAt||new Date().toISOString()};
    await request("put",record);knownKeys=null;if(kind==="cover")pending.set(record.key,Promise.resolve(record));
    if(kind==="cover"){const url=coverUrls.get(record.songId);if(url)URL.revokeObjectURL(url);coverUrls.delete(record.songId);}
    return record;
  }
  async function remove(songId,kind){
    const id=key(songId,kind);await request("delete",id);pending.delete(id);knownKeys=null;
    if(kind==="cover"){const url=coverUrls.get(String(songId));if(url)URL.revokeObjectURL(url);coverUrls.delete(String(songId));}
  }
  function paintCover(container,src,caption,onFailure){
    if(!container||!src)return;
    const image=document.createElement("img");image.className="v61-cover-image";image.loading="lazy";image.decoding="async";image.alt="";image.referrerPolicy="no-referrer";
    image.addEventListener("load",()=>{if(container.isConnected)container.classList.add("has-cover")},{once:true});
    image.addEventListener("error",()=>{image.remove();container.classList.remove("has-cover");if(container.isConnected)onFailure?.()},{once:true});
    if(caption)container.title=caption;
    container.append(image);image.src=src;
  }
  async function hydrateCover(container,song,onSelection){
    if(!container||!song)return;
    let uploaded;
    try{uploaded=await get(song.id,"cover")}catch(_){}
    if(!container.isConnected)return;
    if(uploaded&&uploaded.blob){
      if(!coverUrls.has(song.id))coverUrls.set(song.id,URL.createObjectURL(uploaded.blob));
      paintCover(container,coverUrls.get(song.id),"Capa salva neste aparelho");
      onSelection?.({kind:"local"});
      return;
    }
    const selection=findArtwork(song);
    function show(item){
      container.classList.toggle("v61-portrait",item?.kind==="portrait");
      onSelection?.(item);
      if(item)paintCover(container,item.artwork,artworkCaption(item),()=>{if(item.kind==="release")show(findPortrait(song));else show(null)});
    }
    show(selection);
  }
  async function validateAudio(file){
    if(!file?.size||file.size>MAX_AUDIO)throw Error("Escolha um trecho de áudio de até 12 MB.");
    if(!file.type.startsWith("audio/")&&!/\.(mp3|m4a|wav|ogg|webm|aac|flac)$/i.test(file.name||""))throw Error("Selecione um arquivo de áudio.");
    const url=URL.createObjectURL(file),media=new Audio();media.preload="metadata";
    try {
      const duration=await new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>reject(Error("Tempo limite lendo áudio.")),7000);
        media.onloadedmetadata=()=>{clearTimeout(timeout);resolve(media.duration)};
        media.onerror=()=>{clearTimeout(timeout);reject(Error("Formato de áudio não reconhecido."))};
        media.src=url;
      });
      if(!Number.isFinite(duration)||duration<0.5||duration>30.1)throw Error("Escolha um trecho de 1 a 30 segundos.");
      return duration;
    } finally {media.removeAttribute("src");media.load();URL.revokeObjectURL(url)}
  }
  async function validateCover(file){
    if(!file?.size||file.size>MAX_COVER||!["image/jpeg","image/png","image/webp"].includes(file.type))throw Error("Escolha JPG, PNG ou WebP de até 2 MB.");
    const url=URL.createObjectURL(file),image=new Image();
    try{
      await new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>reject(Error("Tempo limite lendo a imagem.")),7000);
        image.onload=()=>{clearTimeout(timeout);resolve()};image.onerror=()=>{clearTimeout(timeout);reject(Error("Imagem inválida."))};image.src=url;
      });
      if(!image.naturalWidth||!image.naturalHeight)throw Error("Imagem inválida.");
    } finally {URL.revokeObjectURL(url)}
  }
  function download(record){
    if(!record?.blob)return;
    const a=document.createElement("a"),url=URL.createObjectURL(record.blob);
    const extension=record.kind==="cover"?({"image/jpeg":"jpg","image/png":"png","image/webp":"webp"}[record.type]||"img"):({"audio/mpeg":"mp3","audio/mp4":"m4a","audio/wav":"wav","audio/ogg":"ogg","audio/webm":"webm"}[record.type]||"audio");
    a.href=url;a.download=record.name||("cifracheck-"+record.songId+"-"+record.kind+"."+extension);
    a.click();setTimeout(()=>URL.revokeObjectURL(url),15000);
  }
  async function hasPreview(id){
    if(!knownKeys)knownKeys=request("getAllKeys").then(values=>new Set(values)).catch(error=>{knownKeys=null;throw error});
    return (await knownKeys).has(key(id,"preview"));
  }
  const api={findCover,findArtwork,artworkCaption,serviceLink,hasPreview,hydrateCover,validateAudio,validateCover,download,
    getPreview:id=>get(id,"preview"),putPreview:(id,blob,meta)=>put(id,"preview",blob,meta),deletePreview:id=>remove(id,"preview"),
    getCover:id=>get(id,"cover"),putCover:(id,blob,meta)=>put(id,"cover",blob,meta),deleteCover:id=>remove(id,"cover"),
    getAll:()=>request("getAll"),restore:(record,blob)=>put(record.songId,record.kind,blob,record),deleteSong:async id=>{await remove(id,"preview");await remove(id,"cover");}
  };
  if(typeof module!=="undefined"&&module.exports)module.exports={findCover,findArtwork,artworkCaption,serviceLink,normalize};
  if(typeof window!=="undefined")window.CifraRepertoireMedia=api;
})();
