const test = require('node:test');
const assert = require('node:assert/strict');
const t = require('../public/js/v5-tools.js');
test('campo harmônico maior e menor natural',()=>{
 assert.deepEqual(t.scale(0,'major'),[0,2,4,5,7,9,11]);
 assert.deepEqual(t.field(0,'major'),['C','Dm','Em','F','G','Am','Bdim']);
 assert.deepEqual(t.field(9,'minor'),['Am','Bdim','C','Dm','Em','F','G']);
});
test('capotraste preserva a altura da tônica em todos os tons',()=>{
 for(let root=0;root<12;root++)for(const minor of [false,true]){
  const positions=t.capos(root,minor);
  assert.equal(positions.length,8);
  for(const p of positions){const shape=t.notes.indexOf(minor?p.shape.slice(0,-1):p.shape);assert.equal((shape+p.fret)%12,root);}
 }
});
test('tap tempo usa a duração média dos intervalos válidos',()=>{
 assert.equal(t.tempoFromTaps([0,500,1000,1500]),120);
 assert.equal(t.tempoFromTaps([0]),null);
 assert.equal(t.tempoFromTaps([0,1000,2000]),60);
});
test('formas propostas satisfazem exatamente as notas da qualidade e filtro sem pestana',()=>{
 const tuning=[40,45,50,55,59,64];
 for(let root=0;root<12;root++)for(const q of Object.keys(t.qualities)){
  const expected=t.qualities[q].map(x=>(x+root)%12).sort((a,b)=>a-b);
  for(const sh of t.findVoicings(root,q,true)){
   assert.equal(sh.frets.length,6);
   const pitches=[...new Set(sh.frets.flatMap((f,i)=>f<0?[]:[(tuning[i]+f)%12]))].sort((a,b)=>a-b);
   assert.deepEqual(pitches,expected);
   assert(sh.frets.filter(f=>f>0).length<=4);
  }
 }
 assert(t.findVoicings(0,'',true).length>0);
});
