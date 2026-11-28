# Controlla Academy

Portal interno de treinamento SAP Business One com 18 módulos, avaliações de cinco perguntas, acompanhamento de progresso e certificados a partir de 80%. A aplicação usa Firebase Authentication para login e redefinição de senha e Firestore em `southamerica-east1` para armazenar contas e progresso.

## Preparar o Firebase

1. No projeto `controlla-academy`, habilite **Authentication > Provedores de acesso > E-mail/senha**.
2. Em **Configurações do projeto**, crie um app Web e copie a **chave da API da Web** (`apiKey`). Cadastre-a no ambiente como `FIREBASE_API_KEY`.
3. Em **Contas de serviço**, gere uma chave do Firebase Admin SDK. Mantenha o JSON privado e configure-o como `FIREBASE_SERVICE_ACCOUNT_JSON` no ambiente. Nunca o envie por chat, e-mail nem o inclua no repositório.
4. Publique `firestore.rules`. As regras bloqueiam leitura e gravação diretas pelo navegador; o backend usa o Admin SDK.
5. O aplicativo usa `accounts/{uid}`, `learners/{uid}`, subcoleções `progress` e `assessments`, além de `rateLimits`. Configure a expiração TTL para `rateLimits.expires_at`.

O Firestore cria coleções e documentos quando recebe a primeira gravação; não há tabelas nem uma migração de schema. Para liberar login, cada usuário deve ter `accounts/{uid}` com os campos `email`, `name`, `role` (`colaborador` ou `gestor`) e `updated_at`. O portal cria `learners/{uid}` no primeiro acesso e as subcoleções de progresso e avaliações conforme a pessoa usa os módulos.

## Configurar a Vercel

O projeto Vercel `controlla-academy` já foi criado. Configure as variáveis abaixo em **Settings > Environment Variables**, nos ambientes Preview e Production:

| Variável | Valor |
| --- | --- |
| `FIREBASE_PROJECT_ID` | `controlla-academy` (já incluída no projeto) |
| `FIREBASE_API_KEY` | Chave da API Web do Firebase |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | JSON integral da chave de serviço do Firebase Admin SDK; marcar como Sensitive |

A implantação usa Node.js 24, executa `npm ci`, compila os arquivos do site e encaminha as rotas à função `api/handler.mjs`. Após alterar variáveis, crie uma nova implantação.

## Criar ou promover contas

Não há cadastro público. Uma pessoa administradora cria/libera contas pelo comando abaixo, executado localmente com acesso ao projeto Firebase:

```sh
npm ci
npm run build
npm run conta -- pessoa@controllagroup.com "Nome da Pessoa" colaborador
npm run conta -- gestor@controllagroup.com "Nome do Gestor" gestor
```

O comando cria o usuário no Firebase Authentication sem senha e grava seu papel em `accounts/{uid}`. A pessoa usa **Criar ou redefinir senha** no portal para receber do Firebase o link de criação de senha. Conceda o papel `gestor` apenas a quem deve consultar o acompanhamento da equipe.

## Acesso e domínio

O projeto Vercel está protegido pelo SSO da equipe. Para colaboradores sem conta Vercel, use um domínio próprio validado no projeto ou solicite a alteração da proteção de acesso do projeto. O login do aplicativo continua exigindo uma conta liberada no Firebase.

## Migração e validação

A implantação na Vercel não importa automaticamente os usuários ou dados da versão local para Windows. Antes da entrada em produção, cadastre as contas e faça a validação funcional de login, reset por e-mail, progresso, avaliações, painel do gestor e certificados. Se a versão Windows já tiver dados de uso, exporte e valide o mapeamento antes da migração.
