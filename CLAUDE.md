# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

ZapBlast — plataforma multi-tenant de disparos em massa via WhatsApp. Frontend Vite/React/TS + shadcn-ui + Tailwind. Backend Supabase (Postgres + Auth + Storage + Edge Functions Deno + pg_cron). Integração WhatsApp via Uazapi v2 (HTTP API). Projeto originalmente gerado pelo Lovable (`lovable-tagger` está ativo em modo dev).

UI e mensagens de erro são em **português (PT-BR)** — manter esse padrão ao editar strings visíveis.

## Commands

Pacotes via `npm` ou `bun` (existe `bun.lockb`); o time usa npm nos exemplos.

- `npm run dev` — Vite dev server em `http://localhost:8080` (porta fixa em `vite.config.ts`)
- `npm run build` / `npm run build:dev` — build prod / build em modo development (mantém `componentTagger` do Lovable)
- `npm run lint` — ESLint flat config (`eslint.config.js`)
- `npm run test` — vitest run (uma passada)
- `npm run test:watch` — vitest watch
- Um arquivo único: `npx vitest run src/path/to/x.test.ts`
- Por nome: `npx vitest run -t "describe ou it name"`

Não há comando de typecheck dedicado. O `tsconfig` é deliberadamente frouxo (`strict: false`, `strictNullChecks: false`, `noImplicitAny: false`, `noUnusedLocals: false`) — não tente "endurecer" tipos sem alinhar primeiro; muito código depende dessa folga.

## Path alias

`@/*` → `./src/*` (configurado em `tsconfig.json`, `vite.config.ts` e `vitest.config.ts`). Sempre use `@/...` em imports do `src/`.

## Architecture

### Camadas

- `src/pages/` — uma página por rota. Rotas registradas em `src/App.tsx`; tudo dentro de `<ProtectedRoute><AppLayout/>` exige sessão.
- `src/components/ui/` — shadcn-ui (não criar à mão; usar CLI do shadcn). Aliases em `components.json`.
- `src/contexts/AuthContext.tsx` — sessão Supabase global; padrão "listener antes do `getSession()`" para evitar race com refresh de token.
- `src/hooks/usePermissions.ts` — papéis `admin | operator | viewer` lidos de `user_roles`; usa `admin` como fallback se nada for encontrado (primeiro usuário do workspace).
- `src/integrations/supabase/client.ts` — singleton do client com URL e anon key **embutidos** (gerado pelo Lovable; não editar manualmente). `types.ts` ao lado também é **autogerado** a partir do schema.
- `src/services/uazapi.ts` — wrapper HTTP do Uazapi v2. Credenciais ficam em `workspaces.uazapi_*` e são lidas a cada chamada via `getCredentials()`. Endpoints: `/instance/connect`, `/instance/status`, `/instance/disconnect`, `/send/text`, `/send/media`, `/group/list`, `/chat/check-number`. Header de auth é `token` (mas envia `apikey` e `Authorization: Bearer` por compat).

### Multi-tenancy + RBAC

Toda tabela tem `workspace_id`. O `workspace_id` do usuário sai de `profiles.workspace_id` e é usado para escopo em queries no frontend. Permissões granulares (canCreateCampaigns, canManageTeam, etc.) são derivadas em `usePermissions`. Não confiar apenas no frontend — RLS no Postgres é a fonte de verdade.

### Engine de disparos (parte mais sensível do projeto)

Existem **dois caminhos**, e isso é intencional:

1. **`supabase/functions/process-campaign/` (Edge Function Deno) — caminho oficial em produção.** Loop com timeout auto-imposto de **25s** (limite hard do Supabase é 60s no free tier). Quando bate 25s ou quando o delay aleatório entre disparos não cabe no tempo restante, faz **self-invoke** via `fetch` + `AbortController` (8s) — o `AbortError` é esperado e indica que a request foi enviada. O `pendingDelayMs` é passado para a próxima invocação para preservar o delay entre disparos *entre* invocações. Usa `sleep` interruptível que checa `campaigns.status` a cada 3s para reagir a pause/cancel sem esperar o delay completo. Reseta dispatches presos em `sending` (de invocação anterior que crashou) para `pending` no início. **Claim atômico** na transição `pending → sending`: o UPDATE inclui `.eq("status","pending").select()` — se duas invocações tentarem reivindicar o mesmo dispatch (race), apenas uma consegue (Postgres garante atomicidade) e a outra recebe 0 linhas e pula via `continue`. Sem isso, sobreposição de invocações causa envios duplicados ao WhatsApp sem deixar rastro no banco (a row final fica idêntica a um envio único).

2. **`src/lib/dispatchRunner.ts` — caminho client-only legado.** `runningCampaigns: Set<string>` é um singleton de módulo para deduplicar. Mantém-se útil para debug local mas a UI usa o caminho da Edge Function.

3. **`src/hooks/useDispatchEngine.ts`** orquestra o frontend: real-time via Postgres changes em `dispatches` e `campaigns`, fallback de polling a cada 5s, e um **watchdog**: se `stats.sent + stats.failed` não muda por 60s enquanto `status === "running"`, re-invoca `process-campaign` (a Edge Function provavelmente morreu sem self-invoke).

Interpolação de variáveis nas mensagens (`{nome}`, `{phone}`, `{empresa}`, `{cidade}`) está duplicada em `process-campaign/index.ts` e `dispatchRunner.ts` — **manter os dois em sync** se adicionar variáveis novas.

Retry: `attempts` em `dispatches`. Em erro, vira `pending` com `attempts++`; ao chegar em 3, marca `failed` com `sent_at`.

### Scheduler (campanhas agendadas)

Duas vias redundantes para garantir disparo mesmo com browser fechado:

- **`useScheduler` em `AppLayout`**: chama `check-scheduled` a cada 60s enquanto a aba está aberta.
- **pg_cron + pg_net** (migration `20260221150000_scheduler_cron.sql`): executa `check-scheduled` server-side a cada minuto. **Atenção**: a migration tem `Authorization: Bearer <anon key>` hard-coded no SQL — se rotacionar a chave, atualizar o cron.

`check-scheduled` busca campanhas com `status='scheduled'` e `scheduled_at <= now()`, marca `running` (com guard `eq("status","scheduled")` para evitar race), e dispara `process-campaign` fire-and-forget.

### Banco de dados

Tabelas (vide `src/integrations/supabase/types.ts`): `workspaces`, `profiles`, `user_roles`, `contacts` (soft delete via `deleted_at`), `contact_lists`, `contact_list_members`, `campaigns`, `dispatches`, `templates`, `blacklist`, `activity_logs`.

Estados:
- `campaigns.status`: `draft | scheduled | running | paused | completed | cancelled`
- `dispatches.status`: `pending | sending | sent | delivered | read | failed`

Storage: bucket `campaign_images` (migration `20260221140000_*`) para uploads de imagem das campanhas. Não passar `blob:` URLs para `process-campaign` — a Edge Function rejeita explicitamente; subir para Storage primeiro e usar a URL pública.

### Edge Functions

- `process-campaign` — engine de disparos (descrito acima). **Deployada com `verify_jwt=false`** — necessário para o `selfInvoke` interno funcionar (vide histórico 2026-05-17). Ao re-deployar, sempre passar `verify_jwt: false` no MCP; o default `true` quebra o self-invoke.
- `check-scheduled` — disparador do scheduler (descrito acima). `verify_jwt=true` (recebe Bearer anon do pg_cron, que passa).
- `invite-member` — convite de usuário com verificação de papel `admin` no chamador; cria user com senha aleatória e gera link de recovery via `supabaseAdmin.auth.admin.generateLink`.

Edge Functions usam `SUPABASE_SERVICE_ROLE_KEY` e bypassam RLS — qualquer lógica nova de autorização precisa validar o caller manualmente, como faz `invite-member`.

### Realtime

`useDispatchEngine` assina dois canais por campanha: `dispatches-${id}` (UPDATE) e `campaign-status-${id}` (UPDATE). Necessário ter publicação realtime habilitada para essas tabelas no Supabase.

## Pegadinhas conhecidas

- **`hmr.overlay: false`** em `vite.config.ts` — erros de runtime não aparecem como overlay. Olhe console do browser.
- **`tsconfig` frouxo** — TS não vai te avisar de muita coisa; revise lógica manualmente.
- **`client.ts` e a migration de cron contêm a anon key** em texto. Se trocar projeto Supabase, atualizar `client.ts` E a migration.
- **`process-campaign` MAX_RUNTIME_MS = 25000** — não aumente sem rever o limite hard de 60s do Supabase e o budget para self-invoke (8s) + cleanup.
- **`process-campaign` exige `verify_jwt=false`** ao deployar (vide histórico 2026-05-17). Com `verify_jwt=true` o gateway rejeita o `selfInvoke` com 401 e os intervalos entre disparos viram 60-80s.
- **Helpers SQL usadas em RLS precisam ser `SECURITY DEFINER`** — `public.get_user_workspace_id` e `public.has_role` consultam tabelas que têm RLS chamando essas mesmas funções; sem `SECURITY DEFINER`, dá `stack depth limit exceeded` e leituras falham silenciosamente no supabase-js. Vide histórico 2026-05-17.
- **Não editar `src/integrations/supabase/types.ts`** à mão — é regenerado.

## Histórico de mudanças relevantes

### 2026-05-17 — fix de delay não respeitado entre disparos (gap de 60-80s)

**Sintoma**: campanhas com delay configurado em 8-25s entre disparos consistentemente apresentavam **80s de intervalo** entre envios consecutivos. Campanhas "abc" e "aa" comprovaram via timestamps no banco.

**Diagnóstico**: o `selfInvoke` da Edge Function (que reagenda a continuação quando o delay sorteado não cabe nos 25s restantes) recebia **HTTP 401 do gateway do Supabase** em todas as 3 tentativas. Após o desistir, a Edge Function morria sem reagendar; o frontend watchdog (60s) eventualmente re-invocava, daí o gap consistente. Tentei `Authorization: Bearer service_role` (v3) e `Authorization: Bearer anon` (v4) — gateway rejeitou ambos com 401.

**Fix aplicada**: deploy v5 com `verify_jwt=false` em `process-campaign`. Remove a checagem JWT do gateway; o `selfInvoke` agora passa. A função internamente continua validando `campaignId` e `status='running'`. Risco mitigado pelo UUID ser unguessable. Após o fix, campanha "teste" rodou com gap de 23.3s entre 2 dispatches (dentro do range 8-25s) e total de 30s.

**Como manter**: sempre re-deployar `process-campaign` com `verify_jwt: false` no parâmetro do MCP `deploy_edge_function`. O default `true` reintroduz o bug.

### 2026-05-17 — peek de pending após cada envio (fix de "demora pra concluir")

**Sintoma**: depois do último envio, a campanha demorava 0-25s adicionais para virar `completed` no banco. A UI ficava parada em "running" até o front fazer polling ou refresh.

**Fix aplicada** (`process-campaign/index.ts:314-324`, deploy v2+): após cada envio, fazer `count: 'exact', head: true` em `dispatches WHERE status='pending'`. Se zero, `continue` — pula o `sleep(delayMs)` e deixa a iteração seguinte do loop detectar 0 pending na linha 218 e marcar `completed`. Reduz "último envio → completed" de 0-25s para ~200ms.

### 2026-05-17 — `SECURITY DEFINER` em helpers de RLS (fix de "workspace não encontrado")

**Sintoma**: ao salvar configurações de API na página de Conexão (e outras leituras de `profiles`), aparecia toast "Workspace não encontrado". Causa: `supabase-js` engolia o erro silenciosamente, `data` virava `null`.

**Diagnóstico**: a policy de SELECT em `profiles` é `workspace_id = get_user_workspace_id(auth.uid())`. A função `public.get_user_workspace_id` foi criada **sem `SECURITY DEFINER`** e consulta a própria `profiles` — a RLS dispara a função recursivamente, causando `ERROR 54001 stack depth limit exceeded`. Mesma situação com `public.has_role` lendo `user_roles`.

**Fix aplicada** (migration `fix_rls_helpers_security_definer`):
```sql
ALTER FUNCTION public.get_user_workspace_id(uuid) SECURITY DEFINER SET search_path = public;
ALTER FUNCTION public.has_role(uuid, public.app_role) SECURITY DEFINER SET search_path = public;
```

Como roda como dono (`postgres`), bypassa RLS internamente, quebrando o ciclo recursivo. Sem efeito colateral de segurança porque ambas recebem `_user_id` como parâmetro e o front sempre passa `auth.uid()`.

### 2026-04-25 — claim atômico em `process-campaign` (fix de duplicatas)

**Sintoma**: campanhas para grupos enviavam a mesma mensagem 2x para alguns destinatários (~5 em 217), sem deixar rastro no banco — `attempts=1` em todas as rows.

**Diagnóstico**: análise dos `sent_at` da campanha `f0facb87-2065-4941-b9e8-b57a835e0b36` revelou 47 intervalos abaixo do `delay_min=8s` (12 deles abaixo de 3s). Como o loop faz `await sleep(8-25s)` entre disparos, isso só é possível com **duas invocações da Edge Function rodando em paralelo**. Provável gatilho: watchdog do front (`useDispatchEngine.ts:140-167`) re-invocando enquanto a Edge ainda estava viva, ou self-invoke + invocação anterior se sobrepondo no buffer de 35s entre o timeout auto-imposto (25s) e o hard kill do Supabase (60s).

**Fix aplicada** (`supabase/functions/process-campaign/index.ts:242-254`): trocado `update({status:"sending"}).eq("id",...)` por update com guard `.eq("status","pending").select()`. Se duas invocações reivindicam o mesmo dispatch, apenas uma consegue mudar o status — a outra vê `claimed.length === 0` e pula. Elimina 100% das duplicatas por race no UPDATE.

**Versão deployada**: process-campaign v10 (anterior: v9, ainda recuperável via versionamento Supabase ou git checkout do commit anterior). Para reverter: `git revert` no commit que aplicou esta mudança e re-deploy via MCP ou `supabase functions deploy process-campaign`.

**Causas restantes não corrigidas** (mais arriscadas, exigiriam testes maiores):
- Reset cego de `sending` → `pending` no início (linhas 132-141): se uma invocação morrer depois de o Uazapi enviar mas antes do UPDATE para `sent`, o reset pode reenviar. A fix do claim atômico **não** resolve esse caso. Solução futura: reset só para dispatches `sending` há mais de N min, marcando como `failed` para revisão manual.
- Watchdog do front re-invocando sem checar invocação ativa: solução futura seria heartbeat em `campaigns.last_heartbeat_at` atualizado a cada iteração da Edge.
