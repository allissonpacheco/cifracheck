# Cifracheck

Aplicação estática offline para cifras, playlists, palco e afinador.

## Rodar localmente

```powershell
node serve.js
```

Abra <http://127.0.0.1:8000/>.

## Estrutura

- `public/index.html`: marcação e referências aos estilos e ao módulo de entrada.
- `public/js/`: dados, áudio, acordes, afinador e controladores do aplicativo.
- `public/data/`: catálogo base e dados locais da resenha.
- `public/service-worker.js`: PWA com cache v9.

## Cloudflare Pages

Publique a pasta `public/` como diretório de saída. Não há comando de build nem dependências npm.
