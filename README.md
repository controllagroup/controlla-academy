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

## Telas do administrador

**Empresas**, **Usuários**, **Trilhas** (trilha → módulo → aula), **Liberações** e **Painel** (acompanhamento por empresa e módulo). Módulos criados pelas telas ainda não têm avaliação nem certificado; as avaliações dos módulos importados continuam valendo.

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

Enquanto o catálogo não for importado, o portal continua funcionando como antes (todos veem as mesmas trilhas). Para ativar o novo modelo:

1. Entre no portal com uma conta administradora (papel `admin` ou `gestor`).
2. Abra **Empresas** (ou **Liberações**) e use **Importar catálogo atual**. Há também **Simular**, que mostra o que seria feito sem gravar nada.

Antes de importar, se possível, exporte o Firestore (Console Firebase > Firestore > Importar/Exportar). Se a importação falhar por tempo, clique de novo: ela só acrescenta o que falta. A importação só acrescenta dados e pode ser repetida: cria a empresa **Controlla** (interna), a trilha **SAP Business One** (interna, com os 18 módulos e as aulas atuais, mantendo os mesmos ids) e vincula à Controlla as contas existentes. O papel das contas não é alterado.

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

## Limites desta etapa

Não há gestor de cliente, cadastro público, pagamento, nem medição do tempo real assistido e da velocidade dos vídeos. Isso está previsto para as próximas etapas (tempo assistido; painéis por empresa e trilha com exportação).
