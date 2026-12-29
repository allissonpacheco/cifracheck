# Cifracheck

Aplica??o est?tica offline para cifras, playlists, palco e afinador.

## Rodar localmente

    node serve.js

Abra http://127.0.0.1:8000/.

## Estrutura

- public/index.html: marca??o e refer?ncias aos estilos e ao m?dulo de entrada.
- public/js/: carregamento dos dados, ?udio, acordes e inicializa??o sequencial dos controladores existentes.
- public/data/: cat?logo base e dados locais da resenha.
- public/service-worker.js: PWA com cache v8.

Os controladores cl?ssicos s?o carregados em sequ?ncia para conservar a ordem e o estado compartilhado do app legado durante a migra??o para m?dulos ES.

## Cloudflare Pages

Publique a pasta public/ como diret?rio de sa?da. N?o h? comando de build nem depend?ncias npm.
