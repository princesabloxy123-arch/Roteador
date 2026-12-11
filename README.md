# Nuvem IPv4 Relay — Painel & Túnel WebSocket

Plataforma full-stack (React + Vite + Express + WebSocket Relay) para distribuir internet a partir de um aparelho provedor para dispositivos clientes e roteadores na rede local.

## 1. Subir para o GitHub com segurança

Os arquivos sensíveis (`data/gateway-state.json` com tokens e hash de senha, além de `.env`) já estão protegidos no `.gitignore` para não serem enviados ao repositório.

```bash
git init
git add .
git commit -m "Versão inicial Nuvem IPv4 Relay"
git branch -M main
git remote add origin https://github.com/SEU-USUARIO/SEU-REPOSITORIO.git
git push -u origin main
```

## 2. Aviso importante sobre Vercel vs. Render / Railway / VPS

- **Vercel:** hospeda somente a interface web estática (`dist/`). As funções serverless da Vercel **não mantêm conexões WebSocket contínuas** (`/ws-relay`) nem estado de túnel em memória entre o aparelho provedor e os receptores.
- **Onde hospedar tudo funcionando 100% (Interface + API + WebSocket `/ws-relay`):**
  Use qualquer plataforma Node.js contínua conectada ao seu GitHub — como **Render**, **Railway**, **Fly.io**, uma **VPS (Ubuntu/Debian)** ou o botão **Publish** direto da plataforma.

### Configuração recomendada no Render / Railway / VPS

- **Runtime:** Node.js 22+
- **Build Command:** `npm install && npm run build`
- **Start Command:** `NODE_ENV=production npm start`
- **Health Check:** `/api/health`
- **Variável de Ambiente (Environment Variable):**
  - `ADMIN_PASSCODE=hismiler` (ou a senha de administrador que preferir; recomendado configurar em produção para não depender de arquivo em disco temporário)
