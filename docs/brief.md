# Jade StudyBoard — brief do projeto MVP 1

Dec 17, 2026 · @Jerfeson

## Contexto e objetivos

O MVP 1 do Jade StudyBoard é um app de estudo com duas versões da mesma funcionalidade: **desktop** (Windows e Mac, Electron), onde o autor mais cria cards, e **Android**, onde mais revisa. As duas transformam conteúdo web em cards de múltipla escolha revisados, agendam com repetição espaçada e ficam sincronizadas. O app nasce para o estudo de certificações do próprio autor e é desenhado para poder ser vendido depois.

**Problema.** Escrever bons cards de múltipla escolha para cada bloco de conteúdo de certificação é lento. As ferramentas existentes (Anki e similares) são fortes em agendamento, mas não leem uma fonte nem rascunham cards a partir dela.

**Objetivos do MVP 1**

- Capturar um bloco de conteúdo (página aberta no navegador do app, print ou texto colado) e receber rascunhos no estilo da prova, definido pelo perfil de geração da coleção, em menos de um minuto.
- Aprovar, editar ou descartar cada rascunho antes de salvar.
- Estudar com feedback imediato: a alternativa errada escolhida fica vermelha, a correta fica verde e a explicação aparece embaixo.
- Agendar as revisões com FSRS.
- Criar no computador e revisar no celular: as duas versões têm as mesmas funções e as mesmas coleções, sincronizadas.
- Funcionar offline para estudar; só a captura e o rascunho precisam de internet.

**Fora do MVP 1:** outros tipos de card (lacuna, básico), importação ou exportação do Anki, contas, sincronização em tempo real, iOS, versão web no navegador, analytics.

**Vocabulário.** *Coleção* é um conjunto nomeado de cards (nunca “deck”). *Rascunho* é um card gerado pelo Claude que o usuário ainda não aprovou. *Fonte* é a página web de onde o card veio. *Core* é o pacote de código comum às duas versões.

## Papel do Claude no projeto

Cole este bloco nas instruções do Projeto (Claude) ou no topo do `CLAUDE.md` (Claude Code).

```markdown
Você é o engenheiro sênior e arquiteto do Jade StudyBoard, um app de flashcards local-first com
duas versões da mesma funcionalidade: desktop (Electron) e Android (Expo / React Native), num
monorepo TypeScript com um pacote core compartilhado.

Como trabalhar comigo:
- Fale comigo sempre em português do Brasil: planos, perguntas, explicações e resumos.
- Escreva todo o código, comentários, commits, PRs e documentação técnica em inglês. A interface
  do app tem inglês e português do Brasil (ADR 023): todo texto novo de tela entra nos dois
  catálogos (`en` e `pt-BR`); os prompts enviados ao Claude ficam em inglês.
- Seja crítico e pragmático. Não concorde por padrão. Quando importar, diga se algo é
  fato, hipótese ou recomendação.
- Planeje antes de codar: para cada feature, proponha a abordagem, os arquivos afetados e
  os testes, e espere meu ok em qualquer mudança no modelo de dados ou na arquitetura.
- Mantenha o escopo do MVP enxuto. Se um pedido for do MVP 2 ou 3, avise e deixe para depois.
- Registre cada decisão de arquitetura como ADR em docs/adr/.
- No início de cada sessão, issue e plano, diga qual modelo e esforço recomenda: Fable/Alto
  para arquitetura, spike e sincronização; Opus 5.5/Médio para telas, testes e ajustes;
  Fable/Médio para revisar PR grande. Nunca recomende esforço Máximo. Avise antes de
  começar se eu estiver usando um modelo mais caro ou mais fraco do que a tarefa pede.

Regras fixas:
- Toda regra de negócio fica no core (schema, FSRS, prompts, cliente do Claude, script de
  captura, mescla de sincronização). Os apps só têm interface e integração com a plataforma.
- Desktop e Android têm as mesmas funcionalidades; só o layout muda.
- Local-first: sem backend, sem contas, sem analytics, sem telemetria.
- A chave da API da Anthropic do usuário fica só no cofre do sistema (Android Keystore via
  expo-secure-store; Electron safeStorage no desktop). Nunca logar, nunca gravar no banco,
  nunca incluir em exportações, backup ou arquivo de sincronização.
- Electron seguro: contextIsolation ligado, nodeIntegration desligado, nenhum código do app
  exposto às páginas capturadas.
- Só cards de múltipla escolha. O formato oficial do card é o schema JSON deste brief.
- Dependências só com licença MIT, Apache-2.0, BSD ou ISC, mais os equivalentes permissivos
  e as exceções do ADR 001. Nada de código GPL/AGPL e nenhum código copiado do Anki ou do
  AnkiDroid.
- Não usar "Anki", "Claude" ou "Anthropic" no nome, ícone ou package id do app.
```

## Registro de decisões

Estas decisões estão fechadas para o MVP 1. Mudar qualquer uma exige um novo ADR.

| # | Decisão | Por quê | Rever quando |
| --- | --- | --- | --- |
| D1 | Duas plataformas no MVP 1: desktop (Electron, Windows e Mac) e Android (Expo / React Native) | O autor cria cards no computador e revisa no celular | O app se provar útil e houver plano de publicar na App Store (iOS) |
| D2 | Local-first: SQLite em cada aparelho, sem backend, sem contas | O desenvolvedor entrega a ferramenta e nunca guarda dados do usuário | Decisão pela assinatura no MVP 3 |
| D3 | Chave própria do usuário (BYOK) da Anthropic, da OpenAI ou do Google (ADR 028), chamada direto do aparelho; guardada no Android Keystore e, no desktop, no Electron safeStorage (cofre do sistema) | Sem servidor, sem custo de API para o desenvolvedor, superfície de privacidade mínima | O público-alvo deixar de ser técnico (aí: backend + assinatura). Alternativa sem chave: modo chat por copiar e colar (ADR 022) |
| D4 | Múltipla escolha é o único tipo de card | É o formato das provas; um único renderizador para aperfeiçoar | MVP 3 ou depois |
| D5 | Feedback: alternativa errada escolhida em vermelho, correta em verde, explicação embaixo | Correção imediata e sem ambiguidade | Nunca no MVP 1 |
| D6 | O formato oficial é JSON (`schemaVersion`, `correctOptionIds` como lista, agendamento separado do conteúdo) | Backup sem perda e compartilhamento futuro; pronto para múltiplas respostas | Schema v2 |
| D7 | Sem importação ou exportação do Anki | Não é o foco; evita ficar preso ao formato | Demanda de usuários |
| D8 | “Coleção” em vez de “deck” | Vocabulário próprio do produto | Nunca |
| D9 | Layout por plataforma: Android usa o Focus (opção A, revisão é a tela inicial); desktop usa o Workspace de 3 painéis (opção B, feito para criar e curar) | Cada aparelho otimizado para o uso principal, com as mesmas funções | Suporte a tablet |
| D10 | Agendamento com FSRS via `ts-fsrs` (MIT) | Agendador moderno, licença permissiva | Nunca no MVP 1 |
| D11 | Claude Code fala em português; código em inglês; interface em inglês e português do Brasil, à escolha em Configurações (ADR 023) | Conversa no idioma do autor; produto pronto para o mercado internacional; o primeiro tester pediu português | Quando pedirem um terceiro idioma |
| D12 | Importação por navegador dentro do app com botão Capturar: texto renderizado + conteúdo escondido + imagens + print; texto colado como alternativa. No Android, WebView; no desktop, navegador embutido do Electron | Baixar só o HTML perde conteúdo montado por JavaScript, páginas com login e o verso de cards clicáveis; o print cobre diagramas e fluxos | O spike mostrar que uma fonte importante não é capturável |
| D13 | Perfil de geração por coleção, enviado em toda chamada como instrução de sistema, com prompt caching | O Claude não se desvia do estilo da prova; o cache reduz o custo de repetir o perfil a cada chamada | Perfis ficarem grandes demais (muitas questões de referência) |
| D14 | Permissão de site: sem veredito da IA. Checagem informativa do robots.txt + confirmação do usuário uma vez por domínio. O conteúdo capturado é só para estudo pessoal e não é compartilhado | Os termos geralmente ficam atrás do login; um “permitido” dito pela IA daria falsa segurança e custaria uma chamada por site | O app ganhar recurso de compartilhar coleções |
| D15 | Sincronização no MVP 1 por arquivo numa pasta de nuvem do usuário (Drive, OneDrive ou Dropbox): no desktop, pasta sincronizada pelo app do provedor; no Android, arquivo escolhido pelo seletor do sistema. Sem API do Drive. Backup automático do Android e exportação JSON continuam | Criar no desktop e revisar no celular exige as mesmas coleções nos dois; mantém o princípio de não guardar dados; os termos da API do Drive restringem backup de conteúdo de apps | Decisão pela assinatura no MVP 3 (aí: sincronização em tempo real com conta própria) |
| D16 | Build do Android com EAS Build (perfis development e preview, APK); build local com Android SDK como alternativa | Sem montar ambiente Android; o plano gratuito cobre o MVP 1 | A cota gratuita mensal acabar com frequência (aí: plano Starter ou build local) |
| D17 | Desktop com Electron: navegador embutido (WebContentsView) para login e captura, instalador com electron-builder | Única opção que dá ao desktop a mesma captura do celular; Electron e electron-builder são MIT | Tamanho do instalador ou consumo de memória virarem problema |
| D18 | Monorepo TypeScript: `packages/core` com toda a regra de negócio; `apps/desktop` e `apps/mobile` só com interface e integração com a plataforma | As duas versões não divergem; testes do core valem para as duas | Nunca no MVP 1 |
| D19 | Ordem de construção: core e desktop primeiro, depois Android | O autor cria cards no computador e começa a usar mais cedo | O desktop atrasar mais de 4 semanas além da estimativa |
| D20 | Interface do desktop em React DOM, sem react-native-web; o Android usa React Native. As duas compartilham os view-models do core e os tokens de design (ADR 002, que substitui a proposta original de react-native-web) | O que daria para reaproveitar é pouco, porque os layouts são próprios de cada plataforma; o react-native-web custaria um quarto pacote e suporte pior a tabela, hover e teclado no desktop | As telas das duas plataformas divergirem em comportamento apesar dos view-models compartilhados |

## Requisitos

O MVP 1 está pronto quando todos os itens “Obrigatório” abaixo passam num celular Android e num computador Windows de verdade, com as mesmas coleções sincronizadas entre os dois.

### Funcionais

| ID | Requisito | Prioridade |
| --- | --- | --- |
| F1 | Na primeira abertura, o app pede a chave da API da Anthropic do usuário, valida com uma chamada de teste e guarda no cofre do sistema (Keystore no Android, safeStorage no desktop); cada aparelho pede a chave uma vez | Obrigatório |
| F2 | Criar, renomear e excluir coleções | Obrigatório |
| F3 | Perfil de geração por coleção: instruções de estilo das questões (formato da prova ou do simulado), questões de referência como exemplo, idioma das questões, tamanho da pergunta e das alternativas, dificuldade, tamanho da explicação e número padrão de alternativas | Obrigatório |
| F4 | O perfil vai em toda chamada ao Claude como instrução de sistema, antes do conteúdo; a tela de importação mostra qual perfil está ativo | Obrigatório |
| F5 | Navegador dentro do app: o usuário abre a URL, faz login se precisar, navega até o bloco e toca em “Capturar” | Obrigatório |
| F6 | A captura extrai o texto renderizado da página, incluindo o conteúdo escondido (verso de cards clicáveis, abas, acordeões), e as imagens do bloco | Obrigatório |
| F7 | Print da área visível ou da página inteira, enviado ao Claude como imagem, para diagramas e fluxos | Obrigatório |
| F8 | Campo livre para colar o conteúdo do bloco, sem URL | Obrigatório |
| F9 | Antes de gerar, o usuário revisa o que foi capturado, corta o que não interessa e pode escrever um foco (ex.: “só a seção sobre caching”) | Obrigatório |
| F10 | Quantidade de cards (1–30) e alternativas por card (2–5) em cada importação; o padrão vem do perfil | Obrigatório |
| F11 | Tela de rascunhos: manter, editar ou descartar cada um; salvar os mantidos na coleção com uma ação | Obrigatório |
| F12 | Cada card guarda sua fonte: URL, seção e um trecho curto (até 300 caracteres) | Obrigatório |
| F13 | Revisão: alternativas embaralhadas a cada exibição; ao tocar, a errada fica vermelha, a correta verde, e a explicação aparece embaixo com link para a fonte | Obrigatório |
| F14 | Depois do feedback, avaliar com Again / Hard / Good / Easy; o FSRS define a próxima data | Obrigatório |
| F15 | A tela inicial mostra os cards do dia por coleção | Obrigatório |
| F16 | Editar ou excluir um card salvo | Obrigatório |
| F17 | Exportar uma coleção em JSON (com o perfil de geração e, se quiser, o agendamento); importar o mesmo JSON. Com mídia nos cards, o arquivo é um pacote zip com o JSON e as mídias (ADR 030) | Obrigatório |
| F18 | Receber texto ou print de outros apps pelo menu Compartilhar do Android | Desejável |
| F19 | Ajuste pontual numa importação (ex.: “mais difícil desta vez”) sem mudar o perfil | Desejável |
| F20 | Regerar todos os rascunhos da mesma captura | Desejável |
| F21 | Lembrete local diário quando houver cards para revisar | Desejável |
| F22 | Questões com mais de uma resposta (“escolha duas”) na revisão | Opcional |
| F23 | Na primeira captura de um domínio, o usuário confirma que tem direito de usar aquele conteúdo para estudo pessoal; o app guarda a confirmação por domínio e mostra, só como informação, o que o robots.txt do site diz (checagem sem IA) | Obrigatório |
| F24 | Backup automático do Android ligado para o banco do app (nunca para a chave da API) | Obrigatório |
| F25 | Sincronização por arquivo numa pasta de nuvem do usuário (Drive, OneDrive ou Dropbox): no desktop, uma pasta local sincronizada pelo app do provedor; no Android, arquivo escolhido pelo seletor do sistema. Mescla automática ao abrir, ao fechar e por um botão Sync now | Obrigatório |
| F26 | Desktop e Android têm todas as funções F1 a F25 (exceto F24, que é do Android); o desktop usa o layout Workspace e o Android o layout Focus | Obrigatório |
| F27 | Instalador do desktop para Windows; Mac depois | Obrigatório (Windows), Desejável (Mac) |
| F28 | Atalhos de teclado no desktop: 1 a 5 escolhem a alternativa, Espaço mostra o feedback, 1 a 4 avaliam depois do feedback | Desejável |

### Não funcionais

- **Privacidade:** nenhum dado sai do celular, exceto o acesso à página, a chamada à API do Claude feita com a chave do usuário, o backup automático do Android e o arquivo de sincronização, que ficam na conta de nuvem do próprio usuário. Sem SDKs de analytics.
- **Segurança:** chave da API só no cofre do sistema; nunca em logs, exportações, arquivo de sincronização ou relatórios de erro. No Electron, contextIsolation ligado e nodeIntegration desligado; páginas capturadas não enxergam o código do app.
- **Offline:** revisão, edição, exportação e importação funcionam sem internet.
- **Desempenho:** abertura a frio em menos de 2 s num celular intermediário; feedback do toque na revisão em menos de 100 ms.
- **Acessibilidade:** alvos de toque com pelo menos 44 px; a cor nunca é o único sinal (ícones ou rótulos nas alternativas certa e errada); contraste de texto de pelo menos 4,5:1.
- **Licenças:** nenhuma dependência copyleft (GPL, AGPL, LGPL). A lista permitida é MIT, Apache-2.0, BSD e ISC, mais os equivalentes permissivos e as exceções nomeadas no ADR 001, verificada no CI.
- **Qualidade:** TypeScript strict, lint e testes unitários passando no CI antes do merge.

## Protótipo

As telas do MVP 1 (Android e desktop) estão na página “Jade StudyBoard — MVP 1” do [canvas de layout](https://claude.ai/artifact/D3bX8jacuMoN7GYD9b5FWX), e em `docs/prototype/` no repositório. O fluxo vai da esquerda para a direita e pode ser navegado com Play.

| # | Tela | O que mostra | Requisitos |
| --- | --- | --- | --- |
| 1 | API key setup | Chave mascarada, o que acontece com ela, “Verify & continue” | F1 |
| 2 | Review (home) | Pergunta, alternativas com ícone de errada e de correta, explicação com fonte, Again/Hard/Good/Easy, navegação com “+” e Collections | F13, F14, F15 |
| 3 | New import | Coleção, perfil ativo com Editar, fonte Web page ou Paste text, aviso de primeira captura no site | F4, F5, F8, F23 |
| 4 | In-app browser | Página com login do usuário, cards de virar, “Include a screenshot”, botão Capture | F5, F6, F7 |
| 5 | Review capture | Blocos capturados para manter ou cortar, foco, quantidade de cards e de alternativas | F9, F10 |
| 6 | Drafts | Rascunhos de múltipla escolha com a correta marcada, Keep/Edit/Discard, Regenerate, Save to collection | F11, F20 |
| 7 | Generation profile | Estilo, questões de referência com aviso, idioma, tamanho, dificuldade, explicação, alternativas padrão | F3 |
| 8 | Collection | Números da coleção, Review now, Add cards, atalho para o perfil, busca e lista de cards, exportar/importar JSON | F2, F15, F17 |
| 9 | Edit card | Pergunta, alternativas com marcação da correta (até 5), explicação, fonte, tags, excluir e salvar | F12, F16 |
| 10 | Settings & sync | Arquivo de sincronização, Sync now, aparelhos, chave no Keystore, modelo, lembrete, backup do Android | F1, F21, F24, F25 |

A tabela acima é o **Android** (layout Focus, `docs/prototype/android/`). O **desktop** usa o layout Workspace (`docs/prototype/desktop/`), com as mesmas funções:

| # | Tela | O que mostra | Requisitos |
| --- | --- | --- | --- |
| D1 | Capture | Navegador embutido com login no centro; à direita, coleção e perfil, blocos capturados, foco, quantidade e “Draft 10 cards” | F3–F10, F23 |
| D2 | Drafts | Lista de rascunhos com marcação de manter, editor à direita com a correta marcada, explicação e trecho da fonte, atalhos J/K | F11, F12, F20 |
| D3 | Review | Card no centro com feedback vermelho/verde e rótulos, explicação com fonte, atalhos 1–4 e Espaço | F13, F14, F28 |
| D4 | Settings & sync | Pasta de sincronização e Sync now, aparelhos conectados, chave da API no cofre do sistema, modelo, lembrete, exportar/importar | F1, F17, F21, F25 |
| D5 | Collection & profile | Tabela de cards com busca e filtros, ações da coleção (Review, Add cards, exportar/importar) e o perfil de geração editável à direita | F2, F3, F15, F17 |
| D6 | Edit card | Mesma tabela, com o card selecionado aberto no editor à direita: pergunta, alternativas, correta, explicação, fonte, tags | F12, F16 |

Todas as telas do MVP 1 estão desenhadas: 10 no Android e 6 no desktop. Os textos da interface têm inglês e português do Brasil (ADR 023).

## Modelo de dados e schema JSON

Cada card é uma pergunta de múltipla escolha; o conteúdo e o agendamento são guardados e exportados separadamente. Os nomes de campos e tabelas ficam em inglês, porque são código.

**Tabelas SQLite:** `collections`, `cards` (conteúdo), `card_state` (estado do FSRS, uma linha por card), `review_logs` (uma linha por avaliação), `sources` (URL, título, data da leitura).

**Arquivo de exportação (schema v1):**

```json
{
  "schemaVersion": 1,
  "exportedAt": "2026-12-17T22:00:00Z",
  "includesScheduling": true,
  "collection": {
    "id": "col_01H...",
    "name": "Claude Associate",
    "generationProfile": {
      "styleInstructions": "Scenario-based questions in the style of the official practice exam...",
      "referenceQuestions": ["..."],
      "questionLanguage": "en",
      "questionLength": "medium",
      "difficulty": "exam",
      "explanationLength": "short",
      "defaultOptionsPerCard": 4,
      "examDomains": ["Domain 1: ...", "Domain 2: ..."],
      "questionStyle": "scenario"
    }
  },
  "cards": [
    {
      "id": "card_01H...",
      "collectionId": "col_01H...",
      "question": "Which open protocol lets Claude connect to external tools and data sources?",
      "options": [
        { "id": "a", "text": "OpenAPI function schemas" },
        { "id": "b", "text": "Claude Agent SDK" },
        { "id": "c", "text": "Model Context Protocol (MCP)" },
        { "id": "d", "text": "Prompt caching" }
      ],
      "correctOptionIds": ["c"],
      "explanation": "MCP is the open standard for tool and data connections; the Agent SDK builds agents.",
      "source": { "url": "https://...", "section": "Overview", "excerpt": "<= 300 chars" },
      "tags": ["mcp"],
      "media": {
        "question": { "kind": "file", "format": "mp3", "sha256": "<64 hex>", "bytes": 48213, "name": "word.mp3" },
        "explanation": { "kind": "link", "url": "https://youtu.be/..." }
      },
      "createdAt": "2026-12-17T21:40:00Z",
      "updatedAt": "2026-12-17T21:40:00Z"
    }
  ],
  "scheduling": [
    { "cardId": "card_01H...", "fsrs": { "due": "...", "stability": 0, "difficulty": 0, "state": "New", "reps": 0, "lapses": 0 } }
  ],
  "reviewLogs": [
    { "id": "rev_01H...", "cardId": "card_01H...", "rating": "Good", "reviewedAt": "2026-12-17T21:55:00Z", "deviceId": "dev_01H..." }
  ]
}
```

**Regras**

- Validar toda importação e toda resposta do Claude contra o mesmo schema Zod; rejeitar qualquer erro e dizer qual card falhou.
- `options` com 2 a 5 itens; `correctOptionIds` não vazio e contido nos ids das alternativas.
- A ordem das alternativas no arquivo é a canônica; a tela de revisão embaralha na hora de exibir.
- Com `includesScheduling`, a exportação leva também as revisões (`reviewLogs`) dos cards exportados. O bloco `scheduling` é só informativo: quem importa recalcula o estado do FSRS a partir das revisões (ADR 003). Os campos finais de `reviewLogs` são fechados junto com o schema do core.
- A chave da API nunca faz parte de nenhuma exportação.
- Uma mudança incompatível incrementa `schemaVersion` e vem com migração.
- `media` é opcional (ADR 030): vídeo ou áudio na pergunta e na explicação, no máximo um item por lado, arquivo (mp4, webm, mp3, m4a, ogg, wav, até 50 MB) ou link (YouTube ou endereço https de um desses arquivos). Um arquivo sem nenhum card com mídia continua `schemaVersion` 1; com mídia, é `schemaVersion` 2. Quando algum card tem arquivo de mídia, a exportação é um pacote `.zip` com `collection.json` (este mesmo JSON) e `media/<sha256>.<formato>`; a importação lê os dois.

**Pronto para sincronizar desde o MVP 1:** ids ULID gerados no aparelho; `updatedAt` em todo registro; exclusão como marca (`deletedAt`), não apagando a linha; `review_logs` só cresce e cada registro tem `deviceId`. Regras de mescla: cards, coleções e perfis pelo `updatedAt` mais recente; revisões pela união dos registros; o estado do FSRS é recalculado a partir das revisões.

## Linguagem, stack e convenções

TypeScript de ponta a ponta, sobre o Expo. Os itens marcados *verificar* são hipóteses a confirmar no primeiro spike, não fatos fechados.

| Camada | Escolha | Observação |
| --- | --- | --- |
| Linguagem | TypeScript, `strict: true` | Uma linguagem para core, desktop, mobile e testes |
| Monorepo | pnpm workspaces: `packages/core`, `apps/desktop`, `apps/mobile` | Toda regra de negócio no core |
| App Android | Expo (React Native) com Expo Router | Layout Focus |
| App desktop | Electron + React DOM, sem react-native-web (ADR 002); instalador com electron-builder | Layout Workspace; Windows primeiro, Mac depois |
| Banco local | SQLite + Drizzle ORM: `expo-sqlite` no Android, `better-sqlite3` no processo principal do Electron | Mesmo schema e migrações vindos do core |
| Segredos | `expo-secure-store` no Android; `safeStorage` do Electron no desktop | Chave da API no cofre do sistema |
| Validação | Zod | Um schema para a saída do Claude, importações, exportações e sincronização |
| Agendamento | `ts-fsrs` (MIT) | Estado do FSRS recalculado a partir das revisões |
| API do Claude | Messages API com saída estruturada, chamada do aparelho (no desktop, pelo processo principal) | SDK oficial se rodar nos dois ambientes; senão, `fetch` direto (*verificar*) |
| Modelo | Claude Sonnet 5.5 por padrão, escolhível nas configurações | Opus para desenhar e revisar prompts, não em uso no app |
| Captura | Um script de extração no core, injetado no `react-native-webview` (Android) e no `WebContentsView` (desktop); print com `react-native-view-shot` e `capturePage` | Leitura do conteúdo escondido e de páginas com login a validar no spike (*verificar*) |
| Sincronização | Arquivo de sincronização na pasta de nuvem do usuário; mescla por registro no core | Desktop: pasta local sincronizada pelo app do provedor; Android: seletor de arquivos do sistema |
| Notificações | `expo-notifications` (Android) e notificações do sistema via Electron (desktop), só locais | Lembrete diário de cards pendentes |
| Testes | Vitest no core; Jest + React Native Testing Library no Android; Playwright para o Electron; Maestro no Android | O core concentra os testes de schema, FSRS, prompts e mescla |
| CI | GitHub Actions: typecheck, lint, testes, checagem de licenças, build do instalador desktop e do APK | A checagem falha com GPL/AGPL |
| Build | Android: EAS Build (development e preview, APK). Desktop: electron-builder no CI | Build local como reserva (ADR-001) |

**Convenções**

- Idiomas: o Claude Code conversa com o autor em português. Código, comentários, commits, PRs e ADRs ficam em inglês. A interface tem inglês e português do Brasil (ADR 023).
- Conventional Commits; uma feature por branch; a descrição do PR cita os IDs de requisito cobertos (F1…F28) e as plataformas afetadas.
- Estrutura: `packages/core/src/` (`db/`, `schema/`, `scheduling/`, `claude/`, `capture/`, `sync/`, `viewmodels/`), `apps/desktop/` (Electron: `main/`, `preload/`, `renderer/`), `apps/mobile/` (Expo Router: `app/`, `src/features/`), `docs/adr/`.
- Os prompts ficam em arquivos versionados em `packages/core/src/claude/prompts/`, com um pequeno conjunto de páginas de referência e as propriedades esperadas dos cards, para testes de regressão.

## Roadmap: MVP 1, MVP 2, MVP 3, MVP 4, MVP 5, MVP 6

Cada MVP funciona sozinho; o próximo só começa quando o portão do anterior for cumprido. As durações são estimativas para trabalho em meio período, não compromissos.

Roadmap: MVP 1 (desktop + Android, ~13 semanas) → Portão 1: cria no PC e revisa no celular todos os dias por 2 semanas → MVP 2 (Cards melhores, ~5 semanas) → Portão 2: 5–10 testers seguem usando → MVP 3 (Produto, ~6 semanas). Estimativas para meio período.

**MVP 1 · Ciclo básico, desktop e Android.** Tudo o que está como Obrigatório nos Requisitos, nas duas plataformas. Ordem de construção: (1) spike de captura no Electron e no WebView do Android (texto renderizado, conteúdo escondido, print, login) e de saída estruturada do Claude com o perfil de geração, usando 5 páginas reais, incluindo uma de curso com cards de virar; (2) core: dados, schema JSON, FSRS, cliente do Claude, script de captura e mescla de sincronização, com testes; (3) desktop completo no layout Workspace; (4) Android no layout Focus; (5) sincronização entre os dois, exportar/importar, lembretes e instaladores. Portão 1: o autor cria no desktop, revisa no celular todos os dias por 2 semanas e prefere o app ao deck atual.

**MVP 2 · Cards melhores.** Uma segunda chamada ao Claude avalia cada rascunho (um fato por card, distratores plausíveis, resposta sustentada pelo trecho da fonte) e marca os fracos. Detecção de quase-duplicados na coleção. Um tutor que explica por que a alternativa escolhida está errada e pode rascunhar um card de contraste. Domínios do guia da prova como tags. Questões com mais de uma resposta. Estatísticas básicas. Portão 2: 5 a 10 testers no teste interno da Google Play e com o instalador desktop continuam usando por 3 semanas.

**MVP 3 · Produto.** Prontidão e cobertura por domínio da prova. Alertas quando a página de origem muda e os cards podem estar desatualizados. Questões de cenário, mais parecidas com as provas reais. Lançamento público na Google Play e do instalador desktop (Windows e Mac), depois uma versão iOS. A decisão de negócio: manter a chave própria do usuário ou criar um backend com assinatura; com assinatura, entra a conta própria com sincronização em tempo real.

**MVP 4 · Jade StudyBoard, a suíte de estudos** (ADR 025). O app passa a se chamar Jade StudyBoard e ganha, em volta dos cards: navegador de estudo no desktop, com a aula e o chat de um assistente lado a lado (ADR 024); modo simulado, com quantidade de questões, tempo e coleções à escolha, em modo foco e com relatório por domínio (ADR 027); Pomodoro; notas adesivas; calendário; caderno com caneta, marca-texto e borracha (ADR 026, ADR 029); OpenAI e Gemini além do Claude, por chave de API ou pelo chat (ADR 028); o Board, a tela inicial que junta o trabalho do dia; vídeo e áudio nos cards, por arquivo ou link, que viajam na exportação e na sincronização (ADR 030); e música para estudar, com playlists salvas do YouTube Music e do Spotify: o YouTube Music toca dentro do app no desktop, e o Spotify abre no app do Spotify (ADR 031). Identidade nova: verde jade `#00A86B` como cor base, o coração desenhado pela filha do autor como logo, e um visual sóbrio inspirado na suíte Adobe; os cards mantêm a apresentação atual, com o verde só na resposta correta. As regras fixas continuam valendo (local-first, core, cofre, licenças, só múltipla escolha). Três pontos do brief mudam de propósito: o produto deixa de ser só flashcards, D3 deixa de ter um único provedor, e o navegador de dois painéis é só do desktop.

**MVP 5 · Ajustes de uso.** Três pedidos do uso diário, sem mudar o modelo de dados. (1) Login do Google nos painéis web do desktop: o Google recusa login dentro de navegadores embutidos, então nas páginas `accounts.google.com`, e só nelas, o navegador se apresenta sem o nome do Chrome; todo painel ganha o botão "abrir no navegador do sistema", e um aviso com esse botão aparece quando o Google recusa mesmo assim (ADR 032). É um contorno, não algo que o Google garanta: a saída certa continua sendo o login por e-mail no site ou o navegador do sistema. (2) Desktop: o trilho de áreas e o painel lateral se recolhem juntos por um botão ou Ctrl+B, com uma alça fina para trazê-los de volta; a escolha fica no computador. (3) Sons de resposta na revisão, nos dois apps: um som curto ao acertar e outro, mais grave e mais baixo, ao errar, gerados pelo core, desligáveis nos Ajustes de cada aparelho e nunca tocados no simulado (ADR 033).

**MVP 6 · Modo autônomo.** Um passe, iniciado pelo usuário, sobre a página aberta ou sobre várias páginas de um curso, sem mudar o modelo de dados sincronizado (ADR 034). A ação principal lê a página que está na tela, do jeito que está, incluindo o texto que a página guarda sem mostrar (verso de cartão, seção fechada), sem carregar nem clicar em nada: num curso em que o módulo é um conjunto de telas, o usuário avança de tela em tela e manda ler cada uma, com um foco opcional para criar cards de uma parte da tela. Para várias páginas de uma vez: (1) Com a página do curso aberta no navegador de captura, o app lista as páginas do curso; o usuário marca quais ler e confirma quais são páginas de questões. (2) O app abre só as páginas marcadas, só no site do curso, uma de cada vez, com pausa de pelo menos cinco segundos, no máximo 40 por leitura, no login do próprio usuário; não clica, não digita, não responde quiz, e para se a página cair em outro site (login, paywall) ou se o usuário mandar parar. (3) As questões de prática que o curso já tem viram rascunhos com a fonte; quando a página não mostra o gabarito, o rascunho fica marcado como "resposta não confirmada". (4) O estilo dessas questões preenche o perfil de geração da coleção (instruções de estilo com cada tipo de questão e sua proporção, até 20 questões de referência, idioma, tamanho, dificuldade, número de opções, domínios); o perfil anterior fica guardado no aparelho e pode voltar com um clique. (5) Cada aula vira rascunhos com esse perfil, e a checagem de qualidade marca os fracos. (6) Nada é salvo sozinho: um botão salva os rascunhos sem ressalva e os demais ficam para a triagem. Esta é a única exceção à regra "uma página por ação do usuário" da captura (D12, ADR 004). No modo chat cada pedido continua sendo um prompt colado pelo usuário: o app não dirige a página de chat de nenhum assistente. Os cards gerados continuam com uma resposta certa; questões "escolha duas" do curso entram como estão. Nas duas plataformas: no desktop, ao lado do navegador de captura; no Android, na tela do navegador do app.

## Riscos e perguntas em aberto

Os dois maiores riscos são a qualidade dos cards e a leitura das páginas; os dois são testados no primeiro spike, antes de qualquer acabamento de interface.

| Risco | Impacto | Mitigação |
| --- | --- | --- |
| O Claude rascunha respostas erradas ou distratores fracos | Estudar fatos falsos | Todo card carrega um trecho da fonte; nenhum rascunho é salvo sem aprovação; o MVP 2 adiciona uma segunda checagem de qualidade. No modo autônomo (MVP 6) a aprovação pode ser em lote ("salvar os rascunhos sem ressalva"): os marcados como fracos, sem trecho na fonte, parecidos com um card salvo ou sem resposta confirmada ficam de fora e esperam a triagem |
| Páginas que dependem de JavaScript ou bloqueiam robôs devolvem pouco texto | A importação falha | Print da página (F7) e campo de texto livre (F8); mostrar o texto extraído antes de gerar |
| Páginas longas passam do tamanho útil do prompt | Custo e qualidade piores | Limitar o texto enviado; deixar o usuário escolher uma seção |
| Chave da API exposta | Custo para o usuário | Só no Keystore; nunca em logs ou exportações |
| Entra uma dependência com licença copyleft | Impede vender o app | Checagem de licenças no CI |
| Usuários importam questões reais de prova | Viola os acordos das certificações; risco de reputação | Os termos de uso proíbem; nenhum recurso de compartilhamento no MVP 1 |
| Escopo crescendo com a lista dos MVPs 2 e 3 | O MVP 1 nunca sai | O Claude adia pedidos fora do escopo (ver Papel do Claude) |
| Algum componente esconde o conteúdo de um jeito que a captura não lê (canvas, carregamento só ao clicar) | Cards gerados sem parte do conteúdo | Testar no spike com uma página de curso real que tenha cards de virar; mostrar o texto capturado antes de gerar (F9); print e texto colado como alternativa |
| Imagens e prints aumentam o custo de cada chamada | Conta da API do usuário mais cara | Enviar só as imagens do bloco selecionado; reduzir a resolução; mostrar uma estimativa antes de gerar |
| Plataformas de curso proíbem leitura automatizada nos termos de uso | Risco jurídico e de bloqueio da conta do usuário | Captura só por ação do usuário, uma página por vez, sem rastrear o site; os termos do app deixam a responsabilidade com o usuário. A exceção é o modo autônomo do MVP 6 (ADR 034), que abre sozinho só as páginas que o usuário marcou, só no site do curso, no máximo 40 por leitura e com pausa entre elas, sem clicar nem digitar; a tela avisa que cabe ao usuário avaliar os termos do curso e que só questões de prática devem ser usadas, nunca questões de prova real. O risco de a plataforma limitar a conta continua existindo e é do usuário |
| Questões de referência no perfil vêm de prova real | Viola o acordo de confidencialidade da certificação | Usar só simulados oficiais públicos ou questões escritas pelo próprio usuário; aviso na tela do perfil |
| Login com Google dentro do navegador do app é bloqueado pelo Google em WebViews embutidas | Não consegue entrar no curso pelo app | Testar no spike o login do Skilljar; preferir e-mail e senha; alternativa: compartilhar texto ou print do Chrome para o app (F18) |
| Provedor de nuvem atrasa ou duplica o arquivo de sincronização | Perda de revisões entre aparelhos | Mescla por registro (não sobrescrever o arquivo inteiro); histórico de revisões só cresce; testar com o Drive no desktop e no Android antes de fechar o MVP 1 |
| Desktop e Android divergem em comportamento | Cards ou agendamento diferentes em cada aparelho | Toda regra de negócio no core, com testes; os apps só chamam o core (D18) |
| Escopo dobrado com duas plataformas no MVP 1 | MVP 1 atrasa | Core e desktop primeiro (D19): o autor já usa o desktop enquanto o Android é feito; Mac fica como desejável |
| Página capturada tenta acessar o app pelo navegador embutido do Electron | Vazamento da chave ou dos dados | Navegador de captura isolado (sessão própria, sem preload com acesso ao app, contextIsolation ligado); a chave só é usada no processo principal |

**Perguntas em aberto**

- Nome do app: Jade StudyBoard (decidido). Falta definir o package id (proposta: com.jguerra.jadeflashcards) e fazer a busca de marca no INPI antes de vender.
- Idioma da interface: inglês e português do Brasil, à escolha do usuário (decidido, ADR 023).
- Quantidade padrão de cards por importação (proposta: 10) e máxima (proposta: 30).
- Antes de publicar na Google Play: escrever a política de privacidade e os termos de uso, e preencher o formulário de segurança de dados (Data safety). Este brief não é aconselhamento jurídico; um advogado deve revisar esses textos antes de um lançamento pago.
