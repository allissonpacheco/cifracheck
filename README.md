# Cifra Check V5

Estúdio de bolso para repertório pessoal, playlists, palco e ferramentas de estudo de violão. Aplicação estática, sem build ou dependências npm.

## Rodar localmente

```sh
node serve.js
```

Abra http://127.0.0.1:8000/. Use um perfil de teste ou janela isolada: o repertório, as playlists e as guias ficam no armazenamento do navegador. Não conecte o Supabase de produção a testes.

## Testar

```sh
node --test tests/*.cjs
```

Os testes verificam as funções teóricas isoladas, a integridade do shell da PWA e os pontos de entrada das ferramentas. Para a validação manual veja [V5 — checklist](docs/V5.md).

## Estrutura

- `public/index.html`: interface.
- `public/js/`: estado, acordes, áudio, afinador e controladores; `v5-tools.js` contém a central de ferramentas.
- `public/styles/v5.css`: camada de identidade visual V5.
- `public/data/`: catálogo e dados iniciais; não alterados pela V5.
- `public/manifest.webmanifest` e `public/service-worker.js`: instalação e cache offline v15.

## Publicação

A versão publicada usa um endereço workers.dev. Mantenha a origem e a integração atuais do Cloudflare; confirme o projeto, branch e comando de publicação no painel antes de realizar deploy. A pasta estática é `public/`; nenhum comando de build é necessário para gerar os arquivos.

Esta branch de desenvolvimento não pressupõe migração para Pages, alteração do hostname ou publicação na produção. Não limpe armazenamento local para atualizar a aplicação; exporte um backup e valide a restauração antes de qualquer migração.
