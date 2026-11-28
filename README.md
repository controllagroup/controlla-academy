# Controlla Academy

Plataforma de treinamento da Controlla para a equipe interna e para clientes. A Controlla cadastra **empresas**, **trilhas** (módulos e aulas) e **usuários**, e libera cada trilha para as empresas que podem vê-la. O usuário entra e vê apenas as trilhas liberadas às empresas dele. Cada módulo pode ter avaliação de cinco perguntas e certificado a partir de 80%.

A aplicação usa Firebase Authentication (login e redefinição de senha) e Firestore em `southamerica-east1` (dados), e roda na Vercel.

## Como funciona

| Conceito | Regra |
| --- | --- |
| **Empresa** | Tipo `interna` (Controlla) ou `externa` (cliente). Pode ser desativada. |
| **Trilha** | Classificação `interna`, `externa` ou `mista`. Contém módulos, que contêm aulas (vídeo do YouTube ou material do Drive). |
| **Liberação** | Trilha → empresa. Trilha `interna` só pode ser liberada a empresa `interna`; `externa` e `mista` a qualquer empresa. |
| **Usuário** | Papel `admin` (Controlla, faz tudo) ou `usuario`. Pode pertencer a **várias empresas** e vê as trilhas de todas elas, com o nome da empresa em cada módulo. |
| **Cliente** | Não administra nada, nem os próprios usuários. Não existe gestor de cliente. |
| **Histórico** | Certificados emitidos continuam acessíveis ao usuário (em "Meu progresso") mesmo que a trilha seja ocultada. Progresso e avaliações ficam guardados, mas só são exibidos enquanto a trilha estiver visível. |
| **Nada é apagado** | Empresas, trilhas, módulos, aulas e usuários só são desativados. |

Os papéis antigos `gestor` e `colaborador` continuam sendo aceitos (`gestor` = `admin`).

## Meu perfil

Todo usuário tem a tela **Meu perfil**: edita o **nome completo** (é o nome impresso nos certificados, inclusive nos já emitidos) e **altera a senha** (exige a senha atual, mínimo de 8 caracteres, limite de 5 tentativas a cada 15 minutos; as outras sessões são encerradas). E-mail e empresas são definidos pela Controlla.

## Tempo assistido e velocidade

O player usa a API oficial do YouTube e mede, a cada segundo de reprodução: tempo real, velocidade e trechos do vídeo cobertos (sem contar o que foi pulado nem o que foi rever). O navegador envia os dados a cada 15 s, ao pausar e ao fechar; o servidor recusa o que é fisicamente impossível (mais tempo que o relógio, trechos além do conteúdo avançado). Com 90% do vídeo coberto a aula é concluída automaticamente. Em cada trilha o administrador pode ligar **"Exigir 90% do vídeo assistido para concluir a aula"**; ligada, a conclusão manual só vale com a cobertura mínima.

- A duração vem do campo "Duração" da aula (opcional) ou é **confirmada quando duas pessoas diferentes** reportam a mesma duração (±3 s); um relato isolado nunca define o tamanho do vídeo. Em trilhas que exigem assistir, informe a duração das aulas para a regra valer de imediato. A cobertura exige tempo realmente avançado (sem tempo, não há trechos). O player padrão do YouTube chega a 2x; 3x só existe com extensões do navegador, e o sistema registra a velocidade real.
- A medição vem do navegador: dá para fraudar com esforço; o limite de plausibilidade reduz o abuso casual. Se um bloqueador impedir a API do YouTube, o vídeo toca normalmente e a tela avisa que não há medição.

## Liberação por módulo e aula

Em **Liberações**, cada empresa recebe trilhas inteiras e pode esconder módulos e aulas específicos (árvore trilha → módulo → aula). Um módulo ou aula aparece para quem pertence a ao menos uma empresa que o libera.

## Perguntas, avaliação e certificado

Em **Trilhas → módulo → Avaliação do módulo** o administrador cadastra as perguntas (1 a 4 alternativas incorretas, até 30 perguntas). As alternativas são embaralhadas pelo servidor e a resposta correta nunca vai ao navegador. Aprovação com 80% de acertos; até 6 tentativas por hora. A avaliação própria só vale a partir de **5 perguntas** (antes disso continua valendo o banco antigo, `src/questions.txt`, se houver) e só é liberada depois de concluir ao menos um vídeo do módulo.

O certificado traz o endereço `/verificar/{identificador}`, uma página **pública** que confirma nome, módulo, trilha, aproveitamento e data (sem e-mail). **O nome impresso é o da data da aprovação** (o cadastro público mostra o mesmo): peça às pessoas que corrijam o nome em Meu perfil antes da avaliação. Para atualizar certificados já emitidos depois de corrigir um nome, use **Usuários → Atualizar nome nos certificados**. Certificados antigos entram no cadastro público ao aplicar a importação (Manutenção do catálogo).

## Nota, quiz do vídeo e tempo de resposta

Depois de **concluir** o vídeo (assistido ou marcado como concluído) a pessoa vê a nota de 1 a 5 estrelas e o quiz daquele vídeo; antes disso o quiz nem aparece. O administrador cadastra as perguntas em **Cadastro de treinamentos → aula** (até 10 por vídeo) e acompanha nota média e acerto no **Painel → Qualidade dos vídeos**.

**Tempo de resposta:** na aula (quiz do vídeo) e no treinamento (avaliação final) há o campo de minutos, de 1 a 180; vazio ou 0 = sem limite. Com tempo, as perguntas só chegam quando a pessoa clica em *Começar*; o relógio é do servidor (tolerância de 15 s) e, quando acaba, o navegador envia o que foi marcado (em branco conta como erro). A avaliação final só aparece quando todos os vídeos do treinamento estão concluídos.

## Retomar, prazos e cadastro em lote

**Retomar de onde parou:** o vídeo volta ao ponto em que a pessoa saiu (exceto nos primeiros 10 s e nos últimos 15 s) e o botão *Continuar* abre a aula aberta mais recentemente que ainda não foi concluída.

**Prazos:** em **Liberações**, dentro de cada trilha liberada, o administrador define o prazo (data) por empresa. O aluno vê o prazo nos cartões, no treinamento e num aviso na tela inicial; se a pessoa está em mais de uma empresa, vale o prazo mais próximo. No **Painel → Prazos e atrasos** ficam os atrasados primeiro, com exportação em CSV. A data de hoje é a de Brasília.

**Cadastro em lote:** em **Usuários → Cadastrar vários usuários de uma vez**, cole ou carregue um CSV com *nome;e-mail* (até 100 por vez) e marque as empresas. Use *Conferir a lista* para ver o que aconteceria sem gravar nada. Todos entram como aluno; quem já existe só ganha as empresas novas; só as pessoas novas recebem o convite por e-mail.

## Convites por e-mail

Ao cadastrar um usuário novo, o portal envia o e-mail de definição de senha do Firebase; há também **Reenviar convite** (3 por 30 minutos por e-mail). Para personalizar o texto: Console Firebase > Authentication > Modelos > Redefinição de senha.

## Painel e relatórios

O **Painel** mostra, com filtros por empresa e trilha: totais por empresa, por trilha e por usuário (aulas concluídas, tempo assistido, vídeo coberto, velocidade média, certificados). Os botões **Exportar** geram CSV (`;` como separador, vírgula decimal, UTF-8 com BOM) para planilha, com proteção contra injeção de fórmulas.

## Treinamentos e trilhas

Um **treinamento** (curso) tem aulas e avaliação; uma **trilha** agrupa treinamentos. Em **Cadastro de treinamentos** o administrador cadastra o treinamento, escolhe a trilha no campo **Trilha** (ou deixa "sem trilha" e vincula depois) e pode trocar de trilha a qualquer momento. Treinamentos sem trilha não aparecem para ninguém. Em **Trilhas**, além de editar a trilha, é possível ver seus treinamentos, cadastrar um novo ali ou **vincular um treinamento já cadastrado**. Depois, a trilha é liberada às empresas em **Liberações**.

## Telas do administrador

**Empresas**, **Usuários**, **Trilhas**, **Cadastro de treinamentos**, **Liberações** e **Painel** (acompanhamento por empresa e módulo). Módulos criados pelas telas ganham avaliação e certificado quando o administrador cadastra as perguntas; as avaliações dos módulos importados continuam valendo.

## Preparar o Firebase

1. No projeto `controlla-academy`, habilite **Authentication > Provedores de acesso > E-mail/senha**.
2. Em **Configurações do projeto**, crie um app Web e copie a **chave da API da Web** (`apiKey`) para `FIREBASE_API_KEY`.
3. Em **Contas de serviço**, gere uma chave do Firebase Admin SDK e configure o JSON como `FIREBASE_SERVICE_ACCOUNT_JSON`. Nunca o envie por chat, e-mail nem o inclua no repositório.
4. Publique `firestore.rules`. As regras bloqueiam leitura e gravação diretas pelo navegador; o backend usa o Admin SDK.
5. Coleções usadas: `accounts/{uid}`, `companies`, `tracks`, `modules`, `meta`, `learners/{uid}` (com `progress` e `assessments`) e `rateLimits`. Configure a expiração TTL em `rateLimits.expires_at`.

## Configurar a Vercel

Variáveis em **Settings > Environment Variables** (Production e, se usar, Preview):

| Variável | Valor |
| --- | --- |
| `FIREBASE_PROJECT_ID` | `controlla-academy` |
| `FIREBASE_API_KEY` | Chave da API Web do Firebase |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | JSON integral da chave de serviço (marcar como Sensitive) |

A implantação usa Node.js 24, roda `npm ci`, compila os arquivos do site e encaminha as rotas à função `api/handler.mjs`. Cada push na `main` gera um deploy de produção. Após alterar variáveis, faça um novo deploy.

## Primeiro uso após a publicação: importar o catálogo atual

Enquanto o catálogo não for importado, o portal continua funcionando como antes (todos veem as mesmas trilhas). **A importação é feita automaticamente na primeira vez que um administrador abre uma tela de administração** (com aviso na tela); se falhar, aparece o botão manual. Para fazer manualmente:

1. Entre no portal com uma conta administradora (papel `admin` ou `gestor`).
2. Abra **Empresas** (ou **Liberações**) e use **Importar catálogo atual**. Há também **Simular**, que mostra o que seria feito sem gravar nada.

Depois de importado, a área **Manutenção do catálogo** (em Empresas e Liberações) permite simular e reaplicar a importação: corrige trilhas importadas antes (a trilha nova é liberada às empresas que já viam a antiga e herda a classificação) e preenche o cadastro público de certificados antigos. Antes de importar, se possível, exporte o Firestore (Console Firebase > Firestore > Importar/Exportar). Se a importação falhar por tempo, clique de novo: ela só acrescenta o que falta. A importação só acrescenta dados e pode ser repetida: cria a empresa **Controlla** (interna), uma trilha interna para cada origem do catálogo antigo (**SAP Business One** e **Especializações**, mantendo os mesmos ids de módulos e aulas) e vincula à Controlla as contas existentes. O papel das contas não é alterado. Escritas em lotes de 400.

## Cadastrar empresas, trilhas e usuários

Use as telas do administrador. Depois de cadastrar um usuário, a pessoa usa **Criar ou redefinir senha** na tela de login para definir a senha.

Também é possível criar um usuário pelo terminal, localmente, com o `.env` preenchido:

```sh
npm ci
npm run conta -- pessoa@empresa.com "Nome da Pessoa" usuario controlla
npm run conta -- admin@controllagroup.com "Nome do Admin" admin controlla
```

O último argumento é opcional e aceita várias empresas separadas por vírgula. Se o e-mail já existir, o comando só soma as empresas e preserva nome, papel e situação; para promover ou desativar alguém, use a tela **Usuários**.

## Desenvolvimento

```sh
npm test      # testes automáticos (node:test, Firestore falso em memória)
npm run dev   # http://localhost:3100/?as=admin  (também: controlla, duas, sem)
```

`npm run dev` usa dados de exemplo em memória, sem Firebase nem credenciais, e serve apenas em `localhost`.

## Certificado

Layout A4 paisagem com a identidade da Controlla (logo, faixas azul-marinho e verde, fundo, moldura e selo). Para gerar PDF, abra o certificado e use Imprimir > Salvar como PDF, em A4 paisagem.

## Limites conhecidos

Não há gestor de cliente, cadastro público nem pagamento. Prazos, lembretes por e-mail, logo do cliente no certificado e trilhas em sequência ficam para uma próxima fase.
