const test=require('node:test'),assert=require('node:assert/strict');
const {findCover,findArtwork,artworkCaption,serviceLink}=require('../public/js/repertoire-media.js');
test('real cover exact reference matches; ambiguous or unrelated titles do not match',()=>{
 const song={title:"Duas Vezes Você",artist:"Cover original do ensaio",refArtist:"Bruno & Marrone"};
 const cover=findCover(song);
 assert.ok(cover&&cover.kind==="release"&&cover.reference);
 assert.match(cover.artwork,/^https:\/\/coverartarchive\.org\/release\/[a-f0-9-]+\/front-250$/);
 assert.match(artworkCaption(cover),/edição de referência/);
 assert.equal(findCover({title:song.title,artist:"Exercício"}),null);
 assert.equal(findCover({title:song.title+" remix",artist:"Bruno & Marrone"}),null);
});
test('portrait fallback identifies actual, participating or reference artist with attribution',()=>{
 const actual=findArtwork({title:"Música de exemplo",artist:"Bruno & Marrone"});
 assert.equal(actual.kind,"portrait");assert.equal(actual.role,"artista");
 assert.match(actual.licenseUrl,/creativecommons.org/);assert.match(actual.source,/commons.wikimedia.org/);
 const participant=findArtwork({title:"Exemplo",artist:"Dupla fictícia, Zezé Di Camargo & Luciano"});
 assert.equal(participant.role,"participante");
 const reference=findArtwork({title:"Exercício",artist:"Artista fictício",refArtist:"Henrique & Juliano / Desconhecido"});
 assert.equal(reference.role,"referência");assert.match(artworkCaption(reference),/referência/);
 assert.equal(findArtwork({title:"Exercício",artist:"Artista fictício"}),null);
});
test('official links search metadata only, encoded title/artist and no audio URL',()=>{
 const song={title:"Luz & som",artist:"Teste",refArtist:"Outro"};
 const actual=serviceLink(song),ref=serviceLink(song,true);
 assert.equal(actual,"https://open.spotify.com/search/Luz%20%26%20som%20Teste");
 assert.match(ref,/Outro$/);assert.notEqual(actual,ref);
});
