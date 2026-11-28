# Análise de segurança — Controlla Academy

Data: 2026-11-28 · Escopo: todo o repositório (backend serverless, front-end, ferramenta local de cadastro, dependências, histórico do git).

## Método

- Leitura de todo o código que trata requisições, sessão, permissões e dados (`api/`, `server/`, `src/`, `admin-tool/`, `scripts/`, `firestore.rules`, `vercel.json`).
- Varredura do histórico inteiro do git por segredos (chaves privadas, chaves de API, tokens): nada encontrado. Nenhum arquivo `.env` ou chave de serviço rastreado.
- `npm audit --omit=dev`: 0 vulnerabilidades.
- Busca por `eval`, `new Function`, `document.write`, `insertAdjacentHTML` e por interpolações de HTML sem escape: nenhuma de risco.
- Testes automáticos para cada correção (113 no total) e conferência no navegador.

## O que já estava bem

- Firestore bloqueado ao navegador (`firestore.rules`); todo acesso passa pelo servidor.
- Cookie de sessão `__Host-`, `Secure`, `HttpOnly`, `SameSite=Lax`, validade de 1 hora, sessão verificada com revogação a cada requisição.
- Checagem de `Origin` em todo POST (falha fechada se o cabeçalho faltar).
- Limite de tentativas em login e recuperação de senha; resposta genérica que não revela se o e-mail existe.
- CSP com `script-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`.
- Segredos só em variáveis de ambiente (a chave de serviço marcada como Sensitive na Vercel).
- Isolamento entre empresas aplicado no servidor em todas as rotas, com testes.
- Ferramenta local `admin-tool/` presa a `127.0.0.1`, com verificação de `Host` (contra DNS rebinding) e de `Origin`.

## Achados e correções

| # | Severidade | Achado | Correção |
| --- | --- | --- | --- |
| 1 | Média | `api/handler.mjs` aceitava `?__path=//outro-site.com/...` e passava a tratar o outro site como a origem da requisição, o que anulava a checagem de `Origin` (só não era explorável porque o cookie é `SameSite=Lax`). | Nova `server/request-url.mjs`: o `__path` precisa ser um caminho do próprio site; host e protocolo são validados. Requisição inválida responde 400. |
| 2 | Média | A avaliação aceitava tentativas ilimitadas, permitindo conseguir o certificado chutando respostas. | Limite de 6 tentativas por hora por usuário e módulo (resposta 429). |
| 3 | Baixa | Faltavam cabeçalhos `Strict-Transport-Security`, `Permissions-Policy`, `Cross-Origin-Opener-Policy` e `Cross-Origin-Resource-Policy`. | Adicionados a todas as respostas (páginas, API, login, certificado, logo). |
| 4 | Baixa | Rotas de administração e de perfil não exigiam `Content-Type: application/json`. | Exigem; outro tipo responde 415. |
| 5 | Baixa | Erros do Firebase ao cadastrar usuário chegavam à tela do administrador. | Mensagem genérica (502); detalhe só no log. Falhas inesperadas viram JSON 500 padronizado. |
| 6 | Baixa | A trava do "último administrador" podia falhar se dois administradores se rebaixassem ao mesmo tempo. | Conferência e gravação na mesma transação do Firestore. |
| 7 | Baixa | Ids de aula, módulo e vídeo entravam em atributos HTML sem escape (hoje só chegam no formato seguro `[a-z0-9-]`). | `esc()` aplicado (defesa em profundidade). |
| 8 | Média (funcional) | A ferramenta local `admin-tool` criava contas sem empresa, que ficariam sem nenhuma trilha após a importação. | Contas novas entram na empresa Controlla; contas que já têm empresas não mudam. |
| 9 | Baixa | Título de trilha era inserido sem escape no filtro do catálogo (HTML injetado; o CSP impedia script). | Corrigido antes, na revisão final do ramo. |

## Riscos aceitos (decisão consciente)

- **Bloqueio de login por e-mail:** quem souber um e-mail pode causar bloqueio temporário daquela conta (10 tentativas em 10 minutos). É o preço de limitar tentativas de adivinhação de senha.
- **"Sair" não encerra outros dispositivos:** apaga o cookie do aparelho; a sessão expira em até 1 hora. A troca de senha encerra todas as sessões.
- **`x-forwarded-host` confiado:** a Vercel define esse cabeçalho; a URL agora é validada, mas não há lista fixa de domínios (para não quebrar domínio próprio futuro).
- **`style-src 'unsafe-inline'`:** necessário para estilos em atributo (barras de progresso). Scripts continuam restritos a `'self'`.
- **Conclusão de vídeo é autodeclarada** (etapa 2 trará a medição real); a avaliação final e o certificado são validados no servidor.
- **Sem segundo fator** de autenticação para usuários do portal.

## Recomendações operacionais (fora do código)

1. Ativar autenticação em dois fatores nas contas de GitHub (organização `controllagroup`), Vercel e Google/Firebase.
2. No Firebase Authentication, conferir que a **proteção contra enumeração de e-mails** está ligada e definir a **política de senha** (mínimo de 8 caracteres).
3. Configurar a expiração (TTL) de `rateLimits.expires_at` no Firestore, como pede o README.
4. Agendar exportação (backup) periódica do Firestore e girar a chave da conta de serviço periodicamente.
5. Se for usar Preview na Vercel, ativar *Deployment Protection* e lembrar que o plano Hobby não é para uso comercial.
6. Rodar `npm audit` a cada atualização de dependências e manter a Node.js 24.
7. Para contas novas, preferir o cadastro pela tela de **Usuários** (já cria o vínculo com empresas) ao `admin-tool`.

## Atualização: etapas 2 e 3 (tempo assistido, relatórios, verificação)

Novas superfícies e como foram tratadas:

| Superfície | Risco | Tratamento |
| --- | --- | --- |
| `POST /api/watch` | Relato falso de tempo/trechos | Exige sessão, Origin e JSON; aula precisa estar visível; tempo limitado pelo relógio desde o último envio; trechos limitados ao conteúdo avançado (+2 s) e só com tempo assistido; acima de 400 trechos os menores são descartados (nunca se preenchem lacunas); velocidades só da lista; 30 envios por minuto; a duração do vídeo só vale se vier do administrador ou for confirmada por duas pessoas diferentes. A medição vem do navegador e pode ser fraudada com esforço (risco aceito). |
| `GET /verificar/{id}` (público) | Enumeração e vazamento de dados | Identificador UUID aleatório; nome congelado na emissão (mudar o perfil depois não altera o que a página mostra); formato validado antes de consultar o banco; 60 consultas por 10 min por IP; mostra só nome, módulo, trilha, nota e data (sem e-mail); sem scripts; CSP restrita. |
| `GET /api/admin/relatorio` (CSV) | Injeção de fórmulas em planilha | Células que começam com `=`, `+`, `-`, `@`, tab ou retorno recebem `'`; só administrador. |
| CSP do app | Carregar a API do YouTube | `script-src` ganhou `https://www.youtube.com` e `https://s.ytimg.com` apenas nas páginas do app (não no certificado nem nas páginas públicas). |
| Perguntas da avaliação | Vazar respostas | O catálogo enviado ao navegador nunca contém perguntas; a prova recebe só enunciado e alternativas; correção no servidor. |
| Convites | Abuso de envio de e-mail | Só administrador; 3 reenvios por 30 minutos por e-mail; falha do Firebase não vaza detalhe. |
