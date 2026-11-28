# Empresas, trilhas e liberação (etapa 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transformar o portal em plataforma multiempresa: a Controlla cadastra empresas (interna/externa), trilhas (interna/externa/mista), usuários (várias empresas) e libera trilhas por empresa; o usuário vê só o que foi liberado às suas empresas; certificado profissional com a identidade da Controlla.

**Architecture:** Trilhas, módulos, empresas e vínculos passam para o Firestore. Regras de acesso são funções puras (`server/access.mjs`), testadas com `node:test` e um Firestore falso em memória. Uma camada `server/dispatch.mjs` resolve o acesso do usuário a cada requisição e entrega ao `src/worker.js` (que continua sendo empacotado por `scripts/build.mjs`); as rotas de administração ficam em `server/admin.mjs`. O front-end continua em JavaScript puro, com a administração num módulo carregado só para administradores.

**Tech Stack:** Node 24 (ESM, `node:test`), Firebase Admin (Firestore + Auth), Vercel (função `api/handler.mjs`), JS puro no navegador.

**Spec:** `docs/superpowers/specs/2026-11-28-empresas-trilhas-design.md`

## Global Constraints

- Node `24.x`, módulos ESM, sem framework e sem dependências novas.
- Firestore continua bloqueado ao navegador (`firestore.rules` inalterado); todo acesso passa pelo servidor, que valida permissão a cada requisição.
- Mantidos: checagem de `Origin` (`validOrigin`), cookie `__Host-academy-session`, limite de tentativas, CSP (`script-src 'self'`), tamanhos máximos de entrada.
- Links de aula: `https` apenas; hosts permitidos `youtu.be`, `youtube.com`, `www.youtube.com`, `drive.google.com`; sem usuário, senha ou porta; id de vídeo com 11 caracteres `[\w-]{11}`; ids de aula/módulo/trilha/empresa no formato `[a-z0-9-]+`.
- Tipos de aula: `video` (YouTube) e `material` (Drive, sem vídeo).
- Papéis armazenados `admin|usuario`; os antigos `gestor|colaborador` são aceitos (`gestor` = `admin`).
- Empresa `type`: `interna|externa`. Trilha `classification`: `interna|externa|mista`. Trilha `interna` só pode ser liberada a empresa `interna`; `externa` e `mista` a qualquer empresa.
- Nada é apagado: empresas, trilhas, módulos, aulas e usuários só são desativados (`active:false`).
- Cache de ~60 s (`ttlMs=60000`) só para trilhas e módulos; contas e empresas são lidas ao vivo.
- Textos da interface em português do Brasil. Mensagens de erro da API em português.
- Ações de administrador gravam `updated_by` (uid) e `updated_at` (ISO).

## Review Focus

1. Usuário em duas empresas que receberam a mesma trilha: aparece uma vez, com os dois nomes de empresa (Task 3).
2. Usuário sem empresa ativa, ou com todas desativadas: catálogo vazio e mensagem clara, sem erro (Tasks 3 e 9).
3. Nome da pessoa com HTML, aspas ou `&` no certificado: precisa sair escapado (Task 8).
4. Administrador rebaixando a si mesmo ou desativando o último administrador: recusado (Tasks 1, 5 e 6).
5. Produção ainda não migrada: todos continuam vendo o catálogo atual até o administrador importar; ninguém perde acesso no deploy (Tasks 3 e 9).

---

## File Structure

| Arquivo | Responsabilidade |
|---|---|
| `server/access.mjs` (novo) | Regras puras: papéis, liberação por classificação, trilhas visíveis, guarda do último admin |
| `server/validate.mjs` (novo) | Validação/normalização de empresa, trilha, módulo, aula, usuário; geração de ids |
| `server/catalog.mjs` (novo) | Leitura de trilhas/módulos com cache, `loadAccess`, catálogo do usuário |
| `server/migrate.mjs` (novo) | Importação idempotente do `catalog.json` e vínculo das contas |
| `server/users.mjs` (novo) | Criar/atualizar/desativar usuário no Auth + `accounts` |
| `server/admin.mjs` (novo) | Rotas `/api/admin/*` |
| `server/certificate.mjs` (novo) | HTML do certificado |
| `server/dispatch.mjs` (novo) | Resolve acesso e encaminha para admin ou `worker` |
| `server/auth.mjs` (mod.) | Usuário com `companyIds`/`active`; login recusa conta inativa; exporta `validOrigin` |
| `src/worker.js` (mod.) | Usa catálogo por usuário (`env.access`), histórico, `/api/team` com empresas |
| `src/app.js`, `src/style.css`, `src/index.html` (mod.) | Área do usuário: empresas, certificados, navegação |
| `src/admin.js` (novo) | Telas de administração |
| `scripts/build.mjs`, `scripts/create-account.mjs` (mod.) | Embute `admin.js`; script de conta usa `users.mjs` |
| `scripts/dev.mjs` (novo) | Servidor local com Firestore falso para conferir telas |
| `test/**` (novo) | Testes e auxiliares (`test/helpers/fake-db.mjs`, `fake-auth.mjs`) |

---

### Task 1: Regras de acesso puras

**Files:**
- Create: `server/access.mjs`, `test/access.test.mjs`
- Modify: `package.json` (script `"test": "node --test test/"`)

**Interfaces:**
- Produces:
  - `normalizeRole(role: unknown): 'admin'|'usuario'` — `'admin'` e `'gestor'` → `'admin'`; qualquer outro → `'usuario'`.
  - `canRelease(classification: string, companyType: string): boolean`.
  - `visibleTracks(companies: Company[], tracks: Track[]): Map<string, string[]>` — `Company={id,name,type,active,track_ids?:string[]}`, `Track={id,active,classification}`; chave = id da trilha, valor = nomes das empresas (ordenados, sem repetir) que a liberam. Só empresas ativas, trilhas ativas e liberações em que `canRelease` é verdadeiro.
  - `canDemoteOrDeactivate(accounts: {id:string,role:string,active?:boolean}[], targetId: string): boolean` — falso se `targetId` é o único admin ativo.

- [ ] **Step 1: Write the failing tests** em `test/access.test.mjs`: `normalizeRole('gestor')==='admin'`, `normalizeRole('colaborador')==='usuario'`, `normalizeRole(undefined)==='usuario'`; `canRelease('interna','externa')===false`, `canRelease('mista','externa')===true`, `canRelease('externa','interna')===true`; `visibleTracks` com duas empresas ativas liberando a mesma trilha devolve `['Alfa','Beta']` (uma entrada só); empresa inativa, trilha inativa e trilha `interna` liberada a empresa `externa` ficam de fora; `canDemoteOrDeactivate([{id:'a',role:'admin'}],'a')===false`, com um segundo admin ativo é `true`, com o segundo admin `active:false` é `false`.
- [ ] **Step 2: Run** `npm test` — Expected: FAIL (módulo inexistente).
- [ ] **Step 3: Implement** as quatro funções em `server/access.mjs` e adicionar o script `test` ao `package.json`.
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: regras de acesso por empresa e trilha`.

### Task 2: Validação e ids

**Files:**
- Create: `server/validate.mjs`, `test/validate.test.mjs`

**Interfaces:**
- Produces (todas retornam `{ok:true,value}` ou `{ok:false,error:string}`; o `value` é normalizado: textos aparados, e-mail minúsculo):
  - `validateCompany(input): Result<{name,type,active}>` — nome 1–120, `type` em `interna|externa`, `active` padrão `true`.
  - `validateTrack(input): Result<{title,description,classification,active,order}>` — título 1–120, descrição ≤500, classificação válida, `order` inteiro ≥0 (padrão 0).
  - `validateModule(input): Result<{track_id,title,active,order}>` — `track_id` no formato de id.
  - `validateLesson(input): Result<{title,description,url,type,video,active,order}>` — regras de link das Global Constraints; para `video`, `video` é derivado de `url` (`youtu.be/ID` ou `youtube.com/watch?v=ID`); para `material`, só `drive.google.com` e `video:''`; título 1–200, descrição ≤1000.
  - `validateUser(input): Result<{email,name,role,company_ids,active}>` — e-mail válido (`validEmail`), nome 1–200, `role` via `normalizeRole`, `company_ids` array de ids sem repetição (máx. 50).
  - `makeId(title: string, taken: Set<string>): string` — slug minúsculo sem acentos (`[a-z0-9-]+`, máx. 40) + `-` + 4 caracteres aleatórios `[a-z0-9]`; repete até não colidir com `taken`.

- [ ] **Step 1: Write the failing tests:** `validateLesson` recusa `http://youtu.be/abcdefghijk`, `https://evil.com/x`, `https://youtu.be:8080/abcdefghijk`, `https://user:pw@youtu.be/abcdefghijk`, id de vídeo curto; aceita `https://youtu.be/UrP9RoujCHY` com `video==='UrP9RoujCHY'` e `https://www.youtube.com/watch?v=UrP9RoujCHY`; `material` em `drive.google.com` ok e em `youtu.be` recusado. `validateUser` normaliza `' Ana@X.com '` para `ana@x.com`, mapeia `gestor` para `admin`, recusa e-mail inválido. `validateCompany` recusa tipo `outra`. `makeId('Módulo Básico!',new Set())` casa `/^modulo-basico-[a-z0-9]{4}$/` e nunca devolve um id presente em `taken`.
- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement** em `server/validate.mjs`, reutilizando `validEmail`/`normalizeEmail` de `server/accounts.mjs` e `normalizeRole` de `server/access.mjs`.
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: validacao de entradas e geracao de ids`.

### Task 3: Armazém de catálogo e acesso do usuário

**Files:**
- Create: `server/catalog.mjs`, `test/catalog.test.mjs`, `test/helpers/fake-db.mjs`, `test/helpers/fake-auth.mjs`

**Interfaces:**
- Consumes: `visibleTracks` (Task 1).
- Produces:
  - `createFakeDb(seed?: Record<string,Record<string,object>>)`: `collection(n).doc(id)` com `get()` (`{exists,id,data()}`), `set(obj,{merge}?)`, `update(obj)`; `collection(n).get()` (`{docs:[{id,data(),ref}]}`); `doc.collection(sub)`; `collectionGroup(name).get()`; `runTransaction(fn)` com `transaction.get/set/update`. `createFakeAuth(users?)`: `getUserByEmail`, `createUser`, `updateUser`, `revokeRefreshTokens` (lançam `{code:'auth/user-not-found'}` quando não existe).
  - `createCatalogStore(db, opts?: {ttlMs?:number, now?:()=>number}): {load(): Promise<{tracks: Track[], modules: Module[]}>, invalidate(): void, isMigrated(): Promise<boolean>}` — `load` lê `tracks` e `modules` e guarda em cache por `ttlMs` (padrão 60000); `isMigrated` lê `meta/migration` ao vivo. `Module={id,track_id,title,order,active,lessons:Lesson[]}`, `Lesson={id,title,description,url,video,type,active,order}`.
  - `loadAccess(db, store, user, legacyCatalog): Promise<Access>` com `Access={legacy:boolean, companies:{id,name,type}[], catalog:CatalogModule[], lessonIds:Set<string>, moduleById:Map<string,CatalogModule>, allModules:Map<string,{id,title,track:string}>}`. `CatalogModule={id,title,track:string,track_id:string,companies:string[],lessons:Lesson[]}` (mesmo formato do catálogo antigo, mais `track_id` e `companies`; só aulas e módulos `active`, ordenados por `order`). `user={id,companyIds:string[]}`. Se `!isMigrated()`: `legacy:true`, `catalog` = `legacyCatalog` para todos, `companies:[]`. Empresas do usuário são lidas ao vivo; `allModules` inclui módulos de qualquer estado (para certificados).

- [ ] **Step 1: Write the failing tests** (com `createFakeDb`): (a) migrado, usuário nas empresas `alfa` e `beta` ambas com a trilha `t1`: `catalog` traz o módulo de `t1` **uma vez** com `companies` `['Alfa','Beta']`; (b) `companyIds:[]` ⇒ `catalog:[]`, `companies:[]`, sem lançar; (c) empresa `alfa` `active:false` ⇒ `catalog:[]`; (d) aula `active:false` não aparece e não entra em `lessonIds`; (e) trilha `interna` liberada à empresa `externa` não aparece; (f) sem `meta/migration` ⇒ `legacy:true` e `catalog` igual ao legado; (g) `allModules` inclui módulo de trilha desativada; (h) cache: com `now` controlado, uma segunda `load()` dentro de 60 s não relê (contar chamadas ao banco) e após 61 s relê; `invalidate()` força releitura.
- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement** `createFakeDb`, `createFakeAuth`, `createCatalogStore` e `loadAccess`.
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: catalogo por empresa com cache de conteudo`.

### Task 4: Migração do catálogo atual

**Files:**
- Create: `server/migrate.mjs`, `test/migrate.test.mjs`

**Interfaces:**
- Consumes: `createFakeDb` (Task 3).
- Produces: `importLegacy({db, legacyCatalog, now, dryRun}): Promise<{company:'created'|'exists', track:'created'|'exists', modules:number, accounts:number}>` — cria, **sem sobrescrever o que já existe**: empresa `controlla` (`name:'Controlla'`, `type:'interna'`, `active:true`, `track_ids:['sap-business-one']`), trilha `sap-business-one` (`title:'SAP Business One'`, `classification:'interna'`, `active:true`, `order:0`), um documento `modules/{id}` por módulo do catálogo preservando `id` do módulo e das aulas, `active:true`, `order` = posição; para cada `accounts/*` sem `company_ids`, grava `company_ids:['controlla']` (sem tocar em `role`); por fim grava `meta/migration` `{done_at, modules, accounts}`. Em `dryRun:true` conta o que faria e **não grava nada** (nem `meta/migration`).

- [ ] **Step 1: Write the failing tests:** em banco com 2 contas (`gestor` e `colaborador`) e catálogo de 2 módulos: `importLegacy` cria empresa, trilha, 2 módulos com ids originais e aulas intactas; contas ganham `company_ids:['controlla']` e `role` fica `gestor`/`colaborador`; `meta/migration` existe; segunda execução devolve `modules:0, accounts:0`, `company:'exists'` e não duplica; módulo editado antes (título alterado) não é sobrescrito; conta que já tinha `company_ids:['x']` não é alterada; `dryRun:true` devolve contagens e deixa o banco igual.
- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement** `importLegacy` em `server/migrate.mjs` (escritas em lotes de até 400 operações).
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: migracao idempotente do catalogo atual`.

### Task 5: Usuários (Auth + conta) e sessão

**Files:**
- Create: `server/users.mjs`, `test/users.test.mjs`
- Modify: `server/auth.mjs`, `scripts/create-account.mjs`

**Interfaces:**
- Consumes: `validateUser` (Task 2), `canDemoteOrDeactivate` (Task 1), `createFakeDb`/`createFakeAuth` (Task 3).
- Produces:
  - `upsertUser({auth, db}, input, actorId): Promise<{uid:string, created:boolean}>` — valida com `validateUser` (erro ⇒ lança `Error` com a mensagem); procura no Auth por e-mail; cria (sem senha, `emailVerified:false`) ou atualiza `displayName` e `disabled = !active`; grava `accounts/{uid}` `{email,name,role,company_ids,active,updated_by,updated_at}` com `merge`; se `active:false`, chama `auth.revokeRefreshTokens(uid)`. Regras: e-mail existente atualiza (não duplica); se a alteração rebaixa para `usuario` ou desativa o único admin ativo (`canDemoteOrDeactivate`), lança `Error('Não é possível remover o último administrador.')`; se `uid===actorId` e o novo papel não é `admin`, lança `Error('Você não pode remover seu próprio acesso de administrador.')`.
  - `server/auth.mjs`: `authenticate` devolve `{id,email,name,manager,companyIds,active}` (`manager = normalizeRole(role)==='admin'`, `email`/`name` com os fallbacks atuais, `companyIds = data.company_ids ?? []`) e `null` se `data.active===false`; o login responde 403 `Esta conta está desativada.` quando `accounts.active===false`; `validOrigin` passa a ser exportado.
  - `scripts/create-account.mjs` passa a chamar `upsertUser` (mantém o uso `npm run conta -- email "Nome" colaborador|gestor`, aceitando `admin|usuario`; sem empresa informada, vincula `controlla`).

- [ ] **Step 1: Write the failing tests** para `upsertUser`: cria usuário novo (Auth + `accounts` com `company_ids`); mesmo e-mail duas vezes não duplica e atualiza empresas; `active:false` marca `disabled:true` no Auth e chama `revokeRefreshTokens`; rebaixar o único admin lança a mensagem acima; admin tentando se rebaixar (`actorId===uid`) lança a mensagem acima; com dois admins, rebaixar um é permitido; e-mail inválido lança erro de validação.
- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement** `server/users.mjs`; ajustar `authenticate`, login e `export` em `server/auth.mjs`; atualizar `scripts/create-account.mjs`. Verificar sintaxe com `node --check server/auth.mjs`.
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: cadastro de usuarios com empresas e desativacao`.

### Task 6: API de administração, parte A (visão geral, empresas, liberações, importação, usuários)

**Files:**
- Create: `server/admin.mjs`, `test/admin.test.mjs`

**Interfaces:**
- Consumes: `validateCompany`, `validateUser`, `makeId` (Task 2); `canRelease` (Task 1); `importLegacy` (Task 4); `upsertUser` (Task 5); `createCatalogStore` (Task 3).
- Produces: `handleAdmin(request: Request, url: URL, ctx: {db, auth, store, user, legacyCatalog, validOrigin:(request,url)=>boolean}): Promise<Response>` — para qualquer rota `/api/admin/*`: sem `ctx.user.manager` ⇒ 403 `Disponível para administradores.`; método `POST` com origem inválida ⇒ 403; corpo JSON limitado a 16 KB; rota desconhecida ⇒ 404. Respostas em JSON com `Cache-Control: private, no-store`. Rotas desta tarefa:
  - `GET /api/admin/overview` → `{migrated:boolean, companies, tracks, modules, users}` (inclui inativos e todas as aulas).
  - `POST /api/admin/empresas` `{id?,name,type,active}` → cria (id gerado por `makeId`) ou atualiza; devolve a empresa. Mudar `type` para `externa` com trilha `interna` já liberada ⇒ 400 `Remova primeiro as trilhas internas liberadas a esta empresa.`
  - `POST /api/admin/liberacoes` `{company_id, track_ids}` → substitui `track_ids` da empresa; 400 com `A trilha "<título>" é interna e não pode ser liberada a uma empresa externa.` se `!canRelease`; 404 para empresa/trilha inexistente.
  - `POST /api/admin/usuarios` `{email,name,role,company_ids,active}` → `upsertUser(..., user.id)`; erros de `upsertUser` viram 400; ids de empresa inexistentes ⇒ 400.
  - `POST /api/admin/migrar` `{simular?:boolean}` → `importLegacy` e `store.invalidate()`; devolve o resumo.
  - Toda escrita grava `updated_by`/`updated_at` e chama `store.invalidate()`.

- [ ] **Step 1: Write the failing tests** (com `new Request`, fake db/auth): não admin ⇒ 403 em todas as rotas; `POST` com `Origin` diferente ⇒ 403; criar empresa devolve id `[a-z0-9-]+` e persiste; `type:'outra'` ⇒ 400; liberar trilha `interna` a empresa `externa` ⇒ 400 com a mensagem; liberar `mista` a `externa` ⇒ 200 e `track_ids` gravado; `overview` traz inativos e `migrated:false` antes da importação e `true` depois de `migrar`; `migrar` com `simular:true` não grava; criar usuário com empresa inexistente ⇒ 400; admin rebaixando a si mesmo ⇒ 400 com a mensagem de `upsertUser`; corpo acima de 16 KB ⇒ 400.
- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement** `handleAdmin` com uma tabela de rotas `Map<'MÉTODO /caminho', handler>`.
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: API de administracao de empresas, liberacoes e usuarios`.

### Task 7: API de administração, parte B (trilhas, módulos, aulas)

**Files:**
- Modify: `server/admin.mjs`, `test/admin.test.mjs`

**Interfaces:**
- Consumes: `validateTrack`, `validateModule`, `validateLesson`, `makeId` (Task 2); `canRelease` (Task 1); `handleAdmin` (Task 6).
- Produces (mesmas garantias da Task 6):
  - `POST /api/admin/trilhas` `{id?,title,description,classification,active,order}` — cria/atualiza. Reclassificar para `interna` uma trilha já liberada a empresa `externa` ⇒ 400 `Remova primeiro a liberação desta trilha para empresas externas.`
  - `POST /api/admin/modulos` `{id?,track_id,title,active,order}` — `track_id` inexistente ⇒ 404; novo módulo nasce com `lessons:[]`.
  - `POST /api/admin/aulas` `{module_id, lesson:{id?,title,description,url,type,active,order}}` — dentro de transação adiciona (id gerado por `makeId`, imutável) ou atualiza a aula no array `lessons` do módulo; `id` informado mas inexistente ⇒ 404; nunca remove aulas.

- [ ] **Step 1: Write the failing tests:** criar trilha `mista`; reclassificar para `interna` trilha liberada a empresa `externa` ⇒ 400; módulo em trilha inexistente ⇒ 404; adicionar aula válida gera id `[a-z0-9-]+` e a aula aparece em `overview`; atualizar aula mantém o mesmo `id`; aula com `url` `http://` ⇒ 400; aula com host fora da lista ⇒ 400; desativar aula (`active:false`) a mantém no array; duas adições seguidas geram ids distintos.
- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement** as três rotas em `server/admin.mjs`.
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: API de administracao de trilhas, modulos e aulas`.

### Task 8: Certificado profissional

**Files:**
- Create: `server/certificate.mjs`, `test/certificate.test.mjs`

**Interfaces:**
- Produces: `certificateHtml(data: {name:string, moduleTitle:string, trackTitle:string, score:number, issuedAt:string, certificateId:string}): string` — documento HTML completo (`<!doctype html>`), A4 paisagem, **sem scripts**. Conteúdo e layout: fundo com `<svg>` em linha (faixas diagonais em azul-marinho `#040b2d`/`#04155d`, detalhe em verde `#2fd39a`, marca-d'água suave em padrão geométrico), moldura dupla, faixa azul-marinho no topo com `<img src="/controlla-logo.png" alt="Controlla">`, texto "CONTROLLA ACADEMY", título "Certificado de Conclusão", nome em destaque, módulo e trilha, "Aproveitamento de N%" (`score*20`) e "N de 5 acertos", data por extenso em `America/Sao_Paulo`, identificador, rodapé "Controlla Group", fonte Ubuntu (já permitida pelo CSP) e regras `@media print` com `print-color-adjust:exact` e `@page{size:A4 landscape;margin:0}`. Todo texto dinâmico passa por escape HTML.

- [ ] **Step 1: Write the failing tests:** saída contém `/controlla-logo.png`, `<svg`, `@page`, `Certificado de Conclusão`, `Aproveitamento de 80%` para `score:4`, `4 de 5 acertos`, o `certificateId` e `Controlla Group`; com `name:'<script>alert(1)</script> & "Zé"'` a saída **não** contém `<script` e contém `&lt;script&gt;` e `&amp;`; nunca contém a string `<script`; data de `'2026-11-28T15:00:00.000Z'` aparece como `28 de novembro de 2026`.
- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement** `certificateHtml` (CSS e SVG embutidos no próprio HTML; sem imagens externas além do logo).
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: certificado profissional com identidade Controlla`.

### Task 9: Integração: dispatch, worker e handler

**Files:**
- Create: `server/dispatch.mjs`, `test/dispatch.test.mjs`
- Modify: `src/worker.js`, `api/handler.mjs`, `scripts/build.mjs` (exportar o catálogo legado para o dispatch)

**Interfaces:**
- Consumes: `loadAccess`, `createCatalogStore` (Task 3), `handleAdmin` (Task 6/7), `certificateHtml` (Task 8), `validOrigin` (Task 5).
- Produces:
  - `dispatch(request: Request, ctx: {app:{fetch(request:Request, env:object, user:object|null):Promise<Response>}, db, auth, store, user:object|null, legacyCatalog, validOrigin}): Promise<Response>` — sem `user` ⇒ `app.fetch(request,{},null)` (mantém redirect/401); `/api/admin/*` ⇒ `handleAdmin`; demais ⇒ `access = await loadAccess(...)` e `app.fetch(request,{firestore:db, access, certificateHtml}, user)`.
  - `src/worker.js` passa a usar `env.access` no lugar das constantes `catalog`, `lessonIds` e `modules`: `/api/home` devolve `{user, catalog: access.catalog, companies: access.companies, certificates, progress, manager, legacy: access.legacy, migrated: !access.legacy}` onde `certificates` = avaliações com `certificate_id` do usuário `[{module_id,title,track,certified_at,certified_score}]` (título via `access.allModules`, inclusive de módulos hoje ocultos); `progress` só das aulas visíveis; `POST /api/progress`, avaliação e prova exigem módulo/aula em `access`, senão 404 `Conteúdo indisponível.`; `GET /api/certificados/:id` usa `access.allModules` (**exceção de visibilidade**, só do próprio usuário) e `env.certificateHtml`; `/api/team` (só admin) passa a incluir `companies:[{id,name}]` e, em cada aprendiz, `company_ids`; o painel lê `accounts` para isso.
  - O servidor de assets só serve `/admin.js` a administradores (preparado na Task 12; aqui apenas o gancho `assets.get('/admin.js')` condicionado a `user.manager`).
  - `api/handler.mjs` chama `dispatch` no lugar de `app.fetch`, criando `store` uma vez por instância.

- [ ] **Step 1: Write the failing tests** (fake db, `app.fetch` real não é usado; usar um `app` simulado que devolve `env`): sem usuário ⇒ `app.fetch` chamado com `user=null`; rota `/api/admin/overview` com usuário comum ⇒ 403 sem chamar `app`; usuário comum em rota normal ⇒ `env.access` presente e `env.certificateHtml` função; usuário sem empresas ⇒ `env.access.catalog` vazio (sem lançar); banco não migrado ⇒ `env.access.legacy===true`.
- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement** `dispatch`; refatorar `src/worker.js` conforme a interface (remover o uso das constantes estáticas, mantendo `bank` e as respostas existentes); trocar a chamada no `api/handler.mjs`; ajustar `scripts/build.mjs` para também gerar `dist/server/legacy-catalog.json` (cópia validada de `catalog.json`) lido pelo handler. Conferir: `npm run build` conclui sem erro e `node --check api/handler.mjs server/dispatch.mjs`.
- [ ] **Step 4: Run** `npm test` e `npm run build` — Expected: PASS e build sem erros.
- [ ] **Step 5: Commit** `feat: acesso por empresa aplicado em todas as rotas`.

### Task 10: Servidor local de conferência

**Files:**
- Create: `scripts/dev.mjs`, `.claude/launch.json` (configuração `dev` na porta 3100)

**Interfaces:**
- Consumes: `dispatch` (Task 9), `createFakeDb`/`createFakeAuth` (Task 3), `importLegacy` (Task 4), o app empacotado `dist/server/index.js`.
- Produces: `npm run dev` sobe `http://localhost:3100` com banco em memória já populado (migração aplicada, empresas `Controlla` interna e `Cliente Exemplo` externa, três usuários: admin, usuário Controlla, usuário em duas empresas); o usuário é escolhido por `?as=admin|controlla|duas` e fica no cookie `dev-user`; **apenas** `localhost`. Não usa Firebase nem credenciais.

- [ ] **Step 1: Implement** `scripts/dev.mjs` e o script `"dev": "npm run build && node scripts/dev.mjs"` no `package.json`; recusar iniciar se `process.env.VERCEL` estiver definido.
- [ ] **Step 2: Run** `npm run dev` em segundo plano e `curl -s -o /dev/null -w "%{http_code}" http://localhost:3100/` — Expected: `200`.
- [ ] **Step 3: Commit** `chore: servidor local de conferencia com Firestore falso`.

### Task 11: Área do usuário (front-end)

**Files:**
- Modify: `src/app.js`, `src/style.css`, `src/index.html` (título `Controlla Academy | Treinamento`)

**Interfaces:**
- Consumes: resposta de `/api/home` da Task 9.
- Produces: início e "Treinamentos" listam só `state.catalog`; cada card de módulo mostra a(s) empresa(s) (`companies`) como etiqueta; seção "Meus certificados" em "Meu progresso" com link `/api/certificados/:module_id` (abre em nova aba), também para módulos ocultos; usuário sem trilhas vê `Você ainda não tem trilhas liberadas. Fale com a Controlla.`; o menu do rodapé mostra o papel `Administrador`/`Usuário` e as empresas; o texto fixo "SAP Business One" nos subtítulos passa a ser genérico; o fluxo de "managers/setup" legado é removido do front-end.

- [ ] **Step 1: Implement** as mudanças no front-end.
- [ ] **Step 2: Run** `npm run dev`, abrir `http://localhost:3100/?as=duas` no navegador do app e conferir: etiquetas com as duas empresas, seção de certificados, mensagem de vazio com `?as=sem` (acrescentar esse usuário ao `scripts/dev.mjs`). Expected: telas corretas e sem erros no console.
- [ ] **Step 3: Commit** `feat: area do usuario com empresas e certificados`.

### Task 12: Telas de administração (front-end)

**Files:**
- Create: `src/admin.js`
- Modify: `scripts/build.mjs` (embutir `admin.js`), `src/worker.js` (servir `/admin.js` só a administradores), `src/app.js` (importar `admin.js` sob demanda), `src/style.css`

**Interfaces:**
- Consumes: rotas `/api/admin/*` das Tasks 6 e 7.
- Produces: `export function adminPage(section: 'empresas'|'usuarios'|'trilhas'|'liberacoes'|'painel', ctx: {api, esc, flash, state}): Promise<string>` e `export function bindAdmin(root: HTMLElement, ctx): void`; itens de menu **Empresas, Usuários, Trilhas, Liberações, Painel** (só para administrador); empresas: lista, criar/editar/desativar, tipo; usuários: lista com busca, criar/editar (e-mail, nome, papel, empresas marcáveis), desativar; trilhas: lista de trilhas → módulos → aulas com formulários, classificação e ativar/desativar; liberações: por empresa, caixas de seleção de trilhas (as `interna` desabilitadas para empresa externa); painel: tabela atual de equipe com coluna e filtro por empresa; faixa de aviso com botão **Importar catálogo atual** quando `migrated:false`, chamando `POST /api/admin/migrar` (com opção "Simular").

- [ ] **Step 1: Implement** `src/admin.js` e as ligações no build/worker/app.
- [ ] **Step 2: Run** `npm run dev` e, em `?as=admin`, percorrer: criar empresa externa, criar trilha `mista`, módulo, aula (link do YouTube), liberar à empresa, criar usuário com duas empresas; trocar para `?as=duas` e confirmar que a trilha aparece. Em `?as=controlla`, `GET /admin.js` ⇒ 403/404 e menus de administração ausentes. Expected: fluxo completo sem erros no console.
- [ ] **Step 3: Commit** `feat: telas de administracao de empresas, usuarios, trilhas e liberacoes`.

### Task 13: Documentação, publicação e verificação em produção

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Atualizar o `README.md`** (modelo de empresas/trilhas/papéis, importação do catálogo pelo botão, `npm run conta` com empresa, `npm test`, `npm run dev`).
- [ ] **Step 2: Run** `npm test && npm run build` — Expected: tudo passa.
- [ ] **Step 3: Revisão final** do diff completo (`git diff 1d75cd5..HEAD --stat` e leitura de `server/` e `src/worker.js`) por um revisor independente; corrigir o que apontar.
- [ ] **Step 4: Publicar:** `git push origin main`; acompanhar o deploy na Vercel até **Ready**.
- [ ] **Step 5: Verificar produção sem sessão:** `curl` em `/login` ⇒ 200; `/api/home` ⇒ 401; `/api/admin/overview` ⇒ 401; `/admin.js` ⇒ 401.
- [ ] **Step 6: Importação (ação da pessoa administradora):** entrar no portal, abrir **Painel**, usar **Importar catálogo atual**; conferir no log da Vercel ausência de erros e que o usuário vê as trilhas. O produto continua funcionando antes da importação (modo legado).
- [ ] **Step 7: Commit** `docs: README com empresas, trilhas e rotinas`.

---

## Self-review

- **Cobertura da spec:** empresas (T6, T12), trilhas/módulos/aulas pela tela com classificação (T7, T12), liberação por empresa e regra interna/externa (T1, T6, T7), usuários multiempresa e papéis (T5, T6, T12), visibilidade e histórico/certificados (T3, T9), migração idempotente e segura (T4, T13), cache só de conteúdo (T3), desativar sem apagar e proteção do último admin (T1, T5, T6), tipos de aula (T2), certificado (T8), painel de equipe (T9, T12).
- **Desvio assumido da spec, item 7 (ordem de lançamento):** a migração roda por botão de administrador em vez de script local, porque o computador de desenvolvimento não tem a chave de serviço. Compensação: modo legado até a importação (T3, T9) e migração só aditiva (T4); não há backup automático.
- **Consistência de tipos:** `Access`, `CatalogModule`, `Company`, `Track`, `Module`, `Lesson` definidos na T3 e usados nas T6 a T9 com os mesmos nomes; `manager` continua sendo o indicador de administrador no objeto de usuário (T5).
- **Proporção:** plano mantém apenas assinaturas, testes e valores fixados pela spec.
