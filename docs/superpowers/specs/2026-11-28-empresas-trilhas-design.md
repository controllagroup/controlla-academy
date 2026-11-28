# Controlla Academy: empresas, trilhas e liberação (etapa 1)

Data: 2026-11-28 · Estado: proposta para aprovação

## Intenção e por quê

O portal hoje é um treinamento interno de SAP Business One: 18 módulos, 253 aulas num arquivo fixo (`src/catalog.json`), todos os usuários veem tudo, e o progresso é só "abriu" e "marcou como concluído".

A Controlla quer usar a mesma plataforma para dois públicos: o treinamento interno e **clientes** que consomem cursos, como numa plataforma de venda de cursos (Hotmart, Udemy), mas sem checkout. Quem controla tudo é a Controlla. O cliente não administra nada, nem os próprios usuários. A Controlla cadastra a empresa, libera as trilhas para ela e cadastra os usuários. Quando o usuário entra, vê só as trilhas liberadas para a(s) empresa(s) dele.

Por quê: vender e entregar treinamento a clientes sem mexer em código a cada cliente ou curso novo, e manter o treinamento interno separado do externo.

## Metas

- Administrador Controlla cadastra, edita e desativa **empresas**, com tipo `interna` ou `externa`.
- Administrador cadastra **trilhas, módulos e aulas** pela tela, com classificação da trilha: `interna`, `externa` ou `mista`.
- Administrador **libera trilhas para empresas**.
- Administrador cadastra **usuários** pela tela, ligados a **uma ou mais empresas**, com papel `administrador` ou `usuario`.
- O usuário, ao entrar, vê suas empresas e somente as trilhas liberadas para elas. Se estiver em duas empresas, vê as trilhas das duas juntas, com o nome da empresa em cada trilha.
- Todo o conteúdo e o progresso atuais continuam funcionando (migração sem perda).

## Não metas (nesta etapa)

- Gestor ou administrador do cliente. Não existe papel de gestor de cliente.
- Cadastro público, autoatendimento, pagamento ou checkout.
- Medir tempo assistido e velocidade dos vídeos (etapa 2).
- Painéis por empresa/trilha e exportação em CSV (etapa 3). O painel de equipe atual continua, só para administradores.
- Marca/cores por cliente, prazos, lembretes por e-mail.

## Anti-metas (seria falha mesmo que funcione)

- Um usuário ver trilha, aula, progresso ou nome de outra empresa à qual não pertence.
- Uma trilha `interna` aparecer para empresa externa.
- Qualquer tela ou rota de administração acessível por quem não é administrador.
- Perder o progresso, as avaliações ou os certificados já emitidos.

## Restrições

- Stack atual: Vercel (função Node 24 em `api/handler.mjs`), Firestore, Firebase Authentication, front-end em JavaScript puro (`src/app.js`), sem framework. Evoluir nele, sem trocar de tecnologia.
- O Firestore continua bloqueado ao navegador (`firestore.rules`); todo acesso passa pelo backend, que valida permissão a cada requisição.
- Segurança existente deve ser mantida: checagem de `Origin`, cookie de sessão, limite de tentativas, CSP e a lista de hosts permitidos para links (YouTube e Drive).
- A Vercel está no plano Hobby, que não é para uso comercial. Com clientes pagantes é preciso o plano Pro. Decisão do dono do negócio, fora deste escopo.

## Abordagens consideradas

- **A. Evoluir o portal, tudo no Firestore (escolhida).** Trilhas e aulas passam do arquivo para o banco, com telas de administração no portal atual. Prós: mesma tecnologia, sem perder o que funciona, atende "cadastrar trilhas pela tela". Contras: mais trabalho de tela, e o `app.js` cresce.
- B. Só empresas e usuários no banco, trilhas no arquivo. Mais rápido, mas cadastrar trilha exigiria editar arquivo e publicar. Não atende o pedido.
- C. Trocar por plataforma pronta (Moodle etc.). Perde o portal atual e o controle do visual e do tempo assistido.

Aprovada pelo dono: **A, em três etapas**; este documento cobre a etapa 1.

## Desenho (etapa 1)

### Hierarquia de conteúdo

Trilha → módulo → aula. Hoje há 18 módulos, todos com `track: "SAP Business One"`. Eles viram **uma trilha** com 18 módulos. A liberação é feita **por trilha**.

### Dados (Firestore)

- `companies/{id}`: `name`, `type` (`interna|externa`), `active`, `track_ids[]` (trilhas liberadas), `created_at`, `updated_at`.
- `tracks/{id}`: `title`, `description`, `classification` (`interna|externa|mista`), `order`, `active`.
- `modules/{id}`: `track_id`, `title`, `order`, `active`, `lessons[]` (cada aula: `id`, `title`, `description`, `url`, `video`, `type`). Os ids atuais (`b1-2`, `s0-r3`…) são preservados, pois o progresso e as avaliações dependem deles.
- `accounts/{uid}`: ganha `company_ids[]` e `role` passa a ser `admin|usuario`. O valor antigo `gestor` é aceito como `admin`. O campo `name` obrigatório (já corrigido no código).
- `learners/{uid}/progress|assessments` não mudam.

### Regras de acesso (aplicadas no servidor, em toda rota)

- Trilhas visíveis de um usuário = união das `track_ids` das empresas **ativas** dele, só trilhas `active`.
- Classificação: trilha `interna` só pode ser liberada para empresa `interna`; `externa` e `mista` podem ir para qualquer empresa (inclusive a interna). A regra é checada ao liberar e de novo ao listar.
- Para abrir módulo, registrar progresso, responder avaliação ou ver certificado, a aula/módulo precisa pertencer a uma trilha visível ao usuário; caso contrário 404.
- Rotas de administração exigem `role=admin`; senão 403.
- Usuário sem nenhuma empresa ativa ou sem trilhas vê uma mensagem clara, sem erro.

### Telas de administração (novas, só para administrador)

1. **Empresas:** listar, criar, editar, desativar; marcar interna/externa; ver trilhas liberadas e usuários.
2. **Usuários:** criar (e-mail, nome, papel, empresas), editar vínculos, desativar/reativar. A pessoa define a senha pelo fluxo existente "Criar ou redefinir senha".
3. **Trilhas:** criar/editar trilha com classificação, módulos e aulas (título, descrição, link do YouTube ou Drive, tipo), ordenação, ativar/desativar.
4. **Liberações:** marcar quais trilhas cada empresa recebe (validando a regra de classificação).

### Telas do usuário

Início e Treinamentos passam a mostrar só as trilhas visíveis, agrupadas por empresa quando houver mais de uma. "Meu progresso" considera só conteúdo visível.

### Migração

Script idempotente (`npm run migrar`): cria a empresa **Controlla (interna)**, importa `catalog.json` para `tracks/modules`, libera a trilha SAP para a Controlla, e vincula todas as contas existentes à Controlla (`gestor` vira `admin`, `colaborador` vira `usuario`). Pode rodar de novo sem duplicar.

### Validação e segurança no servidor

A validação de links (hosts permitidos, id de vídeo com 11 caracteres, ids no formato `[a-z0-9-]+`) hoje só roda no build; passa a rodar também ao salvar aulas pela tela. Entradas têm tamanho máximo. Ações de administrador registram quem fez e quando (`updated_by`, `updated_at`).

### Avaliações

O banco de perguntas (`questions.txt`) continua embutido no build, por id de módulo. Módulos criados pela tela **não têm avaliação** nesta etapa; a tela de módulo funciona sem ela e o certificado só existe onde há avaliação.

## Etapas seguintes (fora deste documento)

2. Tempo real assistido e velocidade (API do player do YouTube; o YouTube padrão só vai até 2x).
3. Painéis por empresa/trilha e exportação.

## Decisões minhas (para o dono conferir)

- Uma trilha SAP única importada com os 18 módulos, classificada como `interna` por padrão (editável).
- `externa` e `mista` liberáveis a qualquer empresa; só `interna` é restrita a empresas internas.
- Desativar empresa/trilha/usuário em vez de apagar; nada é apagado de verdade.
- Papéis armazenados como `admin|usuario`, aceitando `gestor|colaborador` antigos.
- Leitura de trilhas/módulos com cache curto (cerca de 60 s) na função, para não ler o banco inteiro a cada requisição; o cache é invalidado quando o administrador salva.

## Decisões adicionais após a revisão (calls minhas, a conferir)

1. **Administrador e visibilidade.** Nas telas de administração o `admin` não passa pelo filtro de empresa: vê todas as empresas, usuários, trilhas (inclusive inativas e não liberadas) e o painel de equipe lista todos os usuários. Na área de aprendizado ele é um usuário comum: vê as trilhas liberadas às empresas dele. Uma única função decide a visibilidade; as rotas de administração usam outra, explícita.
2. **Histórico preservado.** Certificados emitidos, avaliações e progresso continuam acessíveis ao próprio usuário mesmo se a trilha for desativada, desliberada, reclassificada ou se ele sair da empresa; a rota de certificado é exceção à regra de visibilidade e "Meu progresso" mostra esse histórico. Atividade nova (abrir aula, marcar, responder avaliação) exige a trilha visível.
3. **Progresso é por usuário.** Se duas empresas do usuário receberam a mesma trilha, ela aparece uma vez, com os nomes das duas empresas, e usa um só registro de progresso.
4. **Cache só de conteúdo.** O cache de ~60 s guarda apenas trilhas e módulos. Contas e empresas (vínculos e liberações) são lidas ao vivo, então remover acesso vale na hora. Uma edição de conteúdo (por exemplo, um link) pode levar até 60 s para aparecer em outras instâncias; isso é aceito, sem promessa de invalidação global.
5. **Edição de aulas e módulos.** Nunca se apaga; só desativa ou reordena. Ids novos são gerados pelo sistema (formato `[a-z0-9-]+`, a partir do título mais sufixo aleatório) e são imutáveis. O percentual de conclusão conta apenas aulas ativas.
6. **Usuários e Firebase Auth.** Desativar usuário desativa a conta no Firebase Authentication, revoga as sessões e marca `active=false` em `accounts`; o servidor também confere o campo a cada requisição. Cadastrar um e-mail que já existe atualiza a conta e soma as empresas, sem duplicar. Um administrador não pode rebaixar a si mesmo nem desativar o último administrador.
7. **Ordem segura de lançamento.** (a) Backup do Firestore; (b) rodar a migração com `--simular` (mostra o que faria) e depois de verdade; ela é só aditiva: acrescenta `company_ids`, cria empresa/trilhas/módulos e **não altera** `role`; (c) só então publicar o código novo, que aceita `gestor|colaborador` e `admin|usuario`. Assim nenhum usuário atual fica sem acesso entre a migração e o deploy. O `catalog.json` permanece no repositório como fonte da importação.
8. **Tipos de aula** são os do catálogo atual: `video` (YouTube, com id de 11 caracteres) e `material` (Google Drive, sem vídeo). Hoje: 252 vídeos e 1 material. Nada além disso nesta etapa.

## O que fica para quem construir

Formato exato das telas, divisão em arquivos, nomes de rotas, estratégia de testes e ordem de implementação.
