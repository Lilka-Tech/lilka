# Prompt: Deploy da API Lilka em produção (Codex)

Use este documento como prompt completo para configurar Google Cloud, VPS Hostinger e publicar a API remota do Lilka em **`https://api.lilka.tech`**.

---

## Contexto do projeto

- **Repositório:** Lilka (monorepo TypeScript, Bun, NestJS + tRPC)
- **API remota:** `src/server/api/` — porta **3001**, endpoint tRPC em `/trpc`
- **App local:** Electron em `src/client/lilka/` — consome a API via `VITE_API_URL`
- **Auth MVP:** Google OIDC → API emite **access token (15 min)** + **refresh token (7 dias)**
- **Banco produção:** PostgreSQL (já existe instância na VPS)
- **Domínio:** `lilka.tech` (DNS na Hostinger) — subdomínio alvo: **`api.lilka.tech`**

---

## O que você deve entregar

1. OAuth Google configurado (Web client para GIS + instruções para Desktop client futuro)
2. PostgreSQL com database `lilka_api` e usuário dedicado
3. Container Docker `lilka-api` convivendo com outros containers existentes
4. Nginx reverse proxy + TLS (Let's Encrypt) para `api.lilka.tech`
5. Migrations aplicadas e smoke test passando
6. Arquivo `.env` de produção documentado (sem commitar segredos)

---

## Parte 1 — Google Cloud Console

### 1.1 Projeto e consent screen

1. Acesse [Google Cloud Console](https://console.cloud.google.com/)
2. Crie ou selecione projeto **"Lilka"**
3. **APIs & Services → OAuth consent screen**
   - User Type: **External**
   - App name: `Lilka`
   - Support email: email do owner
   - Scopes: `openid`, `email`, `profile`
   - Test users: adicione emails dos beta testers enquanto app estiver em "Testing"

### 1.2 Credenciais OAuth

Crie **OAuth 2.0 Client ID**:

| Tipo | Uso | Authorized JavaScript origins |
|------|-----|-------------------------------|
| **Web application** | Dev Vite + futuro site | `http://localhost:5173`, `https://api.lilka.tech` (se servir UI) |
| **Desktop app** (fase 2) | Electron empacotado | N/A — usa loopback OAuth |

Anote o **Client ID** (`xxxxx.apps.googleusercontent.com`).

> **Nota importante:** O app Electron em produção carrega via `file://` e o botão `@react-oauth/google` **não funciona** empacotado. Para MVP inicial, teste com dev server ou implemente OAuth desktop (PKCE + loopback) no processo main. O Client ID Web serve para dev e para validação server-side do ID token.

**Não é necessário Client Secret** para o fluxo atual (verificação de ID token via JWKS no servidor).

### 1.3 Variáveis derivadas

```bash
GOOGLE_CLIENT_ID=xxxxx.apps.googleusercontent.com
# Mesmo valor no client:
VITE_GOOGLE_CLIENT_ID=xxxxx.apps.googleusercontent.com
```

---

## Parte 2 — PostgreSQL na VPS

### 2.1 Criar database (se ainda não existir)

Conecte ao Postgres existente (container ou host):

```sql
CREATE USER lilka_api WITH PASSWORD 'SENHA_FORTE_AQUI';
CREATE DATABASE lilka_api OWNER lilka_api;
GRANT ALL PRIVILEGES ON DATABASE lilka_api TO lilka_api;
\c lilka_api
GRANT ALL ON SCHEMA public TO lilka_api;
```

### 2.2 Connection string

Se Postgres está em **outro container Docker** na mesma VPS:

```bash
docker ps
docker network ls

# Exemplo se postgres container se chama "postgres" na rede "web":
DATABASE_URL=postgresql://lilka_api:SENHA@postgres:5432/lilka_api
```

Se Postgres está no **host** (fora do Docker):

```bash
DATABASE_URL=postgresql://lilka_api:SENHA@host.docker.internal:5432/lilka_api
```

No `docker-compose.yml`, adicione se necessário:

```yaml
extra_hosts:
  - "host.docker.internal:host-gateway"
```

Requisito: **PostgreSQL 13+** (migration usa `gen_random_uuid()`).

---

## Parte 3 — Segredos e env de produção

Gere segredo JWT:

```bash
openssl rand -base64 48
```

Crie `/opt/lilka-api/.env` na VPS (não commitar):

```bash
NODE_ENV=PRD
PORT=3001

DATABASE_URL=postgresql://lilka_api:SENHA@HOST:5432/lilka_api
DATABASE_SSL=false
DATABASE_MIGRATE_ON_START=false

GOOGLE_CLIENT_ID=xxxxx.apps.googleusercontent.com
API_JWT_SECRET=RESULTADO_DO_OPENSSL_MIN_32_CHARS
API_ACCESS_TOKEN_TTL=15m
API_REFRESH_TOKEN_TTL_DAYS=7

# NUNCA em produção:
# API_DEV_AUTH=true
```

---

## Parte 4 — Docker na VPS

### 4.1 Clonar/atualizar repo

```bash
cd /opt/lilka-api
git clone <repo-url> .   # ou git pull
```

### 4.2 Build e migration (ordem obrigatória)

```bash
cd /opt/lilka-api
export $(grep -v '^#' .env | xargs)

docker compose build lilka-api
docker compose run --rm lilka-api bun run dist/migrate.js
docker compose up -d lilka-api
docker compose logs -f lilka-api
```

Confirme tabelas:

```bash
docker exec -it <postgres-container> psql -U lilka_api -d lilka_api -c '\dt'
docker exec -it <postgres-container> psql -U lilka_api -d lilka_api -c 'SELECT * FROM migrations;'
```

### 4.3 Coexistência com outros containers

- Binding atual: `127.0.0.1:3001:3001` — só acessível via nginx no host
- Se nginx também está em Docker, crie rede compartilhada:

```bash
docker network create lilka-net 2>/dev/null || true
```

Adicione ao `docker-compose.yml`:

```yaml
networks:
  default:
    external: true
    name: lilka-net
```

Conecte nginx e postgres à mesma rede; use `proxy_pass http://lilka-api:3001`.

---

## Parte 5 — DNS e Nginx

### 5.1 DNS (Hostinger)

| Tipo | Nome | Valor |
|------|------|-------|
| A | `api` | `<IP público da VPS>` |

### 5.2 Nginx

```nginx
server {
    listen 80;
    server_name api.lilka.tech;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name api.lilka.tech;

    ssl_certificate     /etc/letsencrypt/live/api.lilka.tech/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/api.lilka.tech/privkey.pem;

    client_max_body_size 20m;
    proxy_read_timeout 120s;

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

```bash
sudo certbot --nginx -d api.lilka.tech
sudo nginx -t && sudo systemctl reload nginx
```

---

## Parte 6 — Smoke tests

```bash
curl -sI https://api.lilka.tech/trpc
```

Client:

```bash
VITE_GOOGLE_CLIENT_ID=<mesmo do servidor>
VITE_API_URL=https://api.lilka.tech/trpc
```

Fluxo: Login Google → getMyProfile → createProject → syncProject.

---

## Parte 7 — Pendência Electron

Login `@react-oauth/google` não funciona com `file://`. Implementar OAuth desktop (PKCE + loopback) ou servir renderer em `http://localhost` registrado no Google.

---

## Checklist final

- [ ] Google OAuth configurado
- [ ] `API_JWT_SECRET` 32+ chars
- [ ] Migrations rodadas
- [ ] `api.lilka.tech` com HTTPS
- [ ] `API_DEV_AUTH` ausente
- [ ] Backup Postgres

---

## Comandos no repo

```bash
bun run db:api:migrate
docker compose build lilka-api
docker compose run --rm lilka-api bun run dist/migrate.js
docker compose up -d lilka-api
```
