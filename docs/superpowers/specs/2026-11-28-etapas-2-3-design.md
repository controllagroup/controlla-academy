# Controlla Academy: etapas 2 e 3 e lacunas (desenho curto)

Data: 2026-11-28 · O dono pediu "implementar tudo" da lista de lacunas, sem mais perguntas. As decisões abaixo são minhas, para conferir.

## Escopo

1. **Tempo assistido e velocidade** (etapa 2).
2. **Liberação por módulo e aula** por empresa.
3. **Perguntas editáveis** pela tela, para qualquer módulo.
4. **Relatórios e exportação CSV**, painéis por empresa e por trilha (etapa 3).
5. **Convite por e-mail** ao cadastrar usuário e botão de reenviar.
6. **Verificação pública do certificado**.
7. Ajustes: importação em lotes, "Especializações" como trilha própria, lista de usuários na tela Empresas, atualização do menu do administrador após importar, histórico de trilhas ocultas em "Meu progresso", sem leitura do Firestore em arquivos estáticos.

Fora do escopo (não pedido): prazos, lembretes por e-mail, logo do cliente no certificado, trilhas em sequência, gestor de cliente.

## Decisões

### Tempo assistido
- O player passa a usar a **API do player do YouTube** (CSP liberando `https://www.youtube.com`). O navegador mede, a cada segundo de reprodução: tempo real (`wall`), velocidade (`rate`) e trechos do vídeo cobertos. Envia a cada 15 s, ao pausar, ao terminar e ao fechar.
- Servidor (`POST /api/watch`): valida (aula visível, tipos, limites), não aceita mais tempo do que o relógio permite desde o último envio (`wall <= decorrido + 3 s`, máx. 120 s), exige que os trechos cobertos não passem do conteúdo avançado (`Σ rate × segundos`), e guarda em `learners/{uid}/watch/{aula}`: `wall_seconds`, `content_seconds`, `rates` (segundos reais por velocidade), `intervals` (trechos únicos), `unique_seconds`, `duration`, `max_rate`, `last_position`.
- **Duração** da aula: campo opcional `duration` na aula (admin pode informar); senão a primeira duração reportada fica guardada em `lesson_meta/{aula}` e relatos que diferem mais de 3 s são ignorados.
- **Conclusão:** continua manual. A trilha ganha a opção **"Exigir 90% assistido para concluir"** (padrão desligado). Se ligada, o servidor recusa a conclusão manual abaixo de 90% de cobertura única; ao atingir 90% a aula é concluída automaticamente.
- O YouTube padrão só oferece até 2x; 3x só existe com extensões. O sistema registra a velocidade real, qualquer que seja.
- Limite honesto: a medição vem do navegador. Dá para fraudar com esforço; o limite de plausibilidade reduz abuso casual.

### Liberação granular
- Empresa ganha `hidden_modules[]` e `hidden_lessons[]` (esconder dentro de trilhas liberadas). Módulo visível se alguma empresa que libera a trilha não o escondeu; aula idem. A tela Liberações ganha árvore trilha → módulo → aula.

### Perguntas editáveis
- `modules/{id}.questions[]` (`id`, `question`, `options` 2 a 5, `answer`). Se o módulo tem perguntas próprias, elas valem; senão vale o banco antigo (`questions.txt`). Aprovação: **80%** das perguntas (4 de 5 no banco antigo). Respostas corretas nunca vão ao navegador.
- Registros guardam `certified_total` e o certificado mostra `score de total`.

### Ajustes após a revisão independente
- Cobertura de vídeo só existe com tempo assistido; acima de 400 trechos descartam-se os menores (sem preencher lacunas).
- A duração do vídeo só vale se informada pelo administrador ou confirmada por duas pessoas diferentes (±3 s).
- Perguntas próprias só substituem o banco antigo a partir de 5; avaliação exige ao menos um vídeo visível concluído.
- O nome no certificado e na página pública é o da emissão; o administrador pode atualizá-lo (reemissão).
- A importação preenche o cadastro público de certificados antigos e, ao mover módulos de trilha, libera a trilha nova às empresas que viam a antiga e herda a classificação.

### Convite, verificação, relatórios
- Cadastro novo envia o e-mail de definição de senha do Firebase; botão **Reenviar convite** (3 por 30 min por e-mail).
- `certificates/{id}` (registro público mínimo: nome, módulo, trilha, nota, data) criado na aprovação (e preenchido sob demanda para antigos). `GET /verificar/{id}` é público, sem e-mail, limitado por IP, e o certificado imprime o endereço.
- Relatórios CSV (resumo por usuário e detalhe por aula) só para administrador, com proteção contra injeção de fórmulas em planilhas.

### Ajustes
- Importação em lotes de 400; módulos "Especializações" viram trilha própria (módulos ainda intocados da importação são movidos).
- "Meu progresso" mostra o histórico de módulos ocultados (aulas concluídas e melhor nota).
