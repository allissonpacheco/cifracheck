/* CC0 instrument recordings: Meta Nylon Guitar; see sounds/nylon/NOTICE.md. */
(() => {
  const tuning=[40,45,50,55,59,64];
  let bankPromise=null,bank=null;
  const cache=new Map();
  async function prepare(context){
    if(bank)return bank;
    if(!bankPromise) bankPromise=(async()=>{
      const res=await fetch("./sounds/nylon/manifest.json");if(!res.ok)throw new Error("Amostras de violão indisponíveis.");
      const manifest=await res.json();
      const buffers=await Promise.all(tuning.map(async(_,i)=>{
        const response=await fetch("./sounds/nylon/string-"+i+".mp3");
        if(!response.ok)throw new Error("Amostra de corda indisponível.");
        return context.decodeAudioData(await response.arrayBuffer());
      }));
      bank={manifest,buffers};return bank;
    })().catch(err=>{bankPromise=null;throw err});
    return bankPromise;
  }
  function select(frequency,stringIndex){
    if(!bank)throw new Error("Amostras ainda não carregadas.");
    const midi=69+12*Math.log2(frequency/440);
    const list=bank.manifest.notes;
    const rows=Number.isInteger(stringIndex)?list.filter(n=>n.i===stringIndex):list;
    return rows.reduce((best,n)=>!best||Math.abs(n.midi-midi)<Math.abs(best.midi-midi)?n:best,null);
  }
  function render(context,frequency,stringIndex){
    const n=select(frequency,stringIndex), key=n.i+":"+n.fret+":"+frequency.toFixed(2)+":"+context.sampleRate;
    if(cache.has(key))return cache.get(key);
    const src=bank.buffers[n.i], rate=src.sampleRate, ratio=frequency/n.frequency;
    const begin=Math.round(n.fret/2*bank.manifest.span*rate), end=Math.min(src.length,begin+Math.round(bank.manifest.span*rate));
    const output=context.createBuffer(1,Math.floor((end-begin)/ratio),rate);
    const a=src.getChannelData(0), b=output.getChannelData(0);
    for(let i=0;i<b.length;i++){const pos=begin+i*ratio,k=Math.floor(pos);b[i]=a[k]*(1-(pos-k))+(a[Math.min(end-1,k+1)]||0)*(pos-k)}
    if(cache.size>=80)cache.delete(cache.keys().next().value);
    cache.set(key,output);return output;
  }
  window.CifraNylon={prepare,render,select,tuning};
})();
