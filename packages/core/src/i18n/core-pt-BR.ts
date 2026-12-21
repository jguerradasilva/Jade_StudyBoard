// The texts the core gives the screens, in Brazilian Portuguese (ADR 023).
import type { CoreMessages } from './core-en';

export const corePtBR: CoreMessages = {
  claudeErrors: {
    'invalid-key': 'A chave da API não foi aceita. Confira a chave em Configurações.',
    permission:
      'Esta chave da API não tem permissão para isso. Confira a chave e o modelo em Configurações.',
    billing: 'A conta da Anthropic está sem crédito. Adicione crédito no Anthropic Console.',
    'rate-limit': 'O limite de uso da API foi atingido. Espere um pouco e tente de novo.',
    unavailable: 'A API do Claude não está disponível agora. Tente de novo daqui a pouco.',
    network: 'Não foi possível acessar a API do Claude. Confira a conexão com a internet.',
    timeout: 'O pedido demorou demais e foi interrompido. Tente de novo ou peça menos cards.',
    cancelled: 'O pedido foi cancelado.',
    'bad-request': 'A API do Claude não aceitou o pedido.',
    refusal: 'O modelo se recusou a criar cards a partir deste conteúdo.',
    truncated: 'A resposta foi cortada antes de terminar. Peça menos cards.',
    'invalid-response': 'Não foi possível ler a resposta como cards. Tente de novo.',
    'nothing-to-draft':
      'A captura quase não tem texto nem imagens, então não há de onde criar cards.',
  },
  apiErrors: {
    'invalid-key': (api) =>
      `${api}: a chave da API não foi aceita. Confira a chave em Configurações.`,
    permission: (api) =>
      `${api}: esta chave da API não tem permissão para isso. Confira a chave e o modelo em Configurações.`,
    billing: (api) => `${api}: a conta está sem crédito ou sem cota. Confira a página de cobrança.`,
    'rate-limit': (api) =>
      `${api}: o limite de uso da API foi atingido. Espere um pouco e tente de novo.`,
    unavailable: (api) => `${api}: a API não está disponível agora. Tente de novo daqui a pouco.`,
    network: (api) => `${api}: não foi possível acessar a API. Confira a conexão com a internet.`,
    timeout: () => 'O pedido demorou demais e foi interrompido. Tente de novo ou peça menos cards.',
    cancelled: () => 'O pedido foi cancelado.',
    'bad-request': (api) => `${api}: a API não aceitou o pedido.`,
    refusal: () => 'O modelo se recusou a criar cards a partir deste conteúdo.',
    truncated: () => 'A resposta foi cortada antes de terminar. Peça menos cards.',
    'invalid-response': () => 'Não foi possível ler a resposta como cards. Tente de novo.',
    'nothing-to-draft': () =>
      'A captura quase não tem texto nem imagens, então não há de onde criar cards.',
  },
  drafting: {
    busy: 'Já há um pedido de rascunhos em andamento.',
    noKeyFor: (api, assistant) =>
      `Adicione sua chave de API (${api}) em Configurações, ou escolha lá o chat do ${assistant}.`,
    noModelFor: (api) => `Escolha um modelo (${api}) em Configurações.`,
    noUsableCards: 'A resposta não trouxe nenhum card aproveitável. Tente de novo.',
    noDraftsToCheck: 'Não há rascunhos para revisar.',
    draftClosed: 'Este rascunho não está mais aberto.',
    chatUnreadable: (assistant) =>
      `Esta não é a resposta pedida. Copie a resposta inteira do ${assistant}, com o bloco de código JSON, e cole de novo.`,
    noPromptWaiting: 'Nenhum prompt está esperando resposta.',
    chooseAnswerFirst: 'Escolha uma resposta primeiro.',
  },
  interval: (parts) => {
    switch (parts.unit) {
      case 'lt-minute':
        return '<1min';
      case 'm':
        return `${parts.value}min`;
      case 'mo':
        return parts.value === '1' ? '1 mês' : `${parts.value} meses`;
      case 'y':
        return parts.value === '1' ? '1 ano' : `${parts.value} anos`;
      default:
        return `${parts.value}${parts.unit}`;
    }
  },
  nextReview: {
    today: 'Hoje',
    tomorrow: 'Amanhã',
    inDays: (days) => `Em ${String(days)} dias`,
    inMonths: (months) => `Em ${String(months)} meses`,
    inYears: (years, one) => (one ? 'Em 1 ano' : `Em ${years} anos`),
  },
  pastedText: 'Texto colado',
  sharedText: 'Texto compartilhado',
  cardGone: 'Este card não existe mais.',
  collectionGone: 'Esta coleção não existe mais.',
  reminder: {
    title: 'Hora de revisar',
    body: (n) =>
      n === 1
        ? '1 card está esperando por você hoje.'
        : `${String(n)} cards estão esperando por você hoje.`,
  },
  sync: {
    unknownTime: 'em um momento desconhecido',
    justNow: 'agora há pouco',
    minutesAgo: (n) => `há ${String(n)} min`,
    hoursAgo: (n) => `há ${String(n)} h`,
    onDay: (day) => `em ${day}`,
    notSetUp: 'A sincronização não está configurada',
    running: 'Sincronizando…',
    notYet: 'Ainda não sincronizado',
    failed: 'A sincronização falhou: veja Configurações',
    synced: (when) => `Sincronizado ${when}`,
    problems: {
      'not-json':
        'O arquivo de sincronização deste aparelho está corrompido; nada foi sincronizado nem gravado.',
      'newer-version':
        'O arquivo de sincronização foi gravado por uma versão mais nova do Jade StudyBoard. Atualize o app neste aparelho para sincronizar.',
      invalid:
        'O arquivo de sincronização deste aparelho não é válido; nada foi sincronizado nem gravado.',
      'contains-api-key':
        'Algo nas suas coleções parece uma chave de API, então o arquivo de sincronização não foi gravado.',
    },
    received: (what) => `Recebidos: ${what}.`,
    sent: (what) => `Enviados: ${what}.`,
    inSync: 'Tudo já estava sincronizado.',
    skipped: (n, names) =>
      n === 1
        ? `1 arquivo foi ignorado: ${names}.`
        : `${String(n)} arquivos foram ignorados: ${names}.`,
    mediaReceived: (n) =>
      n === 1 ? '1 arquivo de mídia recebido.' : `${String(n)} arquivos de mídia recebidos.`,
    mediaSent: (n) =>
      n === 1 ? '1 arquivo de mídia enviado.' : `${String(n)} arquivos de mídia enviados.`,
    mediaWaiting: (n) =>
      n === 1
        ? '1 arquivo de mídia dos cards ainda não está na pasta.'
        : `${String(n)} arquivos de mídia dos cards ainda não estão na pasta.`,
    mediaFailed: 'Não foi possível copiar os arquivos de mídia desta vez.',
    kinds: {
      collections: ['coleção', 'coleções'],
      sources: ['fonte', 'fontes'],
      cards: ['card', 'cards'],
      reviewLogs: ['revisão', 'revisões'],
      devices: ['aparelho', 'aparelhos'],
      studyItems: ['anotação de estudo', 'anotações de estudo'],
      studyLogs: ['sessão de estudo', 'sessões de estudo'],
    },
  },
  profile: {
    questionLength: { short: 'Curta', medium: 'Média', long: 'Longa' },
    questionStyle: { direct: 'Direta', scenario: 'Cenário', mixed: 'Mista' },
    difficulty: { foundational: 'Básica', exam: 'Prova', hard: 'Difícil' },
    explanationLength: { short: 'Curta', detailed: 'Detalhada' },
    languages: {
      en: 'Inglês',
      'pt-BR': 'Português (Brasil)',
      'pt-PT': 'Português (Portugal)',
      es: 'Espanhol',
      fr: 'Francês',
      de: 'Alemão',
      it: 'Italiano',
      ja: 'Japonês',
    },
  },
  draftVia: {
    api: (company) => `Chave de API (${company})`,
    chat: (assistant) => `Chat do ${assistant} (copiar e colar)`,
  },
  importIssue: {
    file: 'Arquivo',
    card: (n, where, message) => `Card ${String(n)} (${where}): ${message}`,
    tooLarge: (mb) => `Arquivo: tem mais de ${String(mb)} MB.`,
    notJson: 'não é um JSON válido',
    otherFormat: (version, read) =>
      `este arquivo usa o formato de exportação ${String(version)}, e esta versão do app lê o formato ${String(read)}`,
  },
  music: {
    notAccepted:
      'Use um endereço do YouTube Music, de um vídeo ou playlist do YouTube, ou do Spotify (playlist, álbum, faixa, artista ou podcast).',
    limit: (n) => `Já existem ${String(n)} playlists salvas. Remova uma antes.`,
    gone: 'Esta playlist não está mais salva.',
    services: { youtubeMusic: 'YouTube Music', spotify: 'Spotify' },
    kinds: {
      playlist: 'playlist',
      album: 'álbum',
      track: 'faixa',
      artist: 'artista',
      podcast: 'podcast',
      episode: 'episódio',
      page: 'página',
    },
    untitled: (service, kind) => `${kind.charAt(0).toUpperCase()}${kind.slice(1)} do ${service}`,
  },
  media: {
    linkNotAccepted:
      'Use um endereço do YouTube, ou um endereço https que termine em .mp4, .webm, .mp3, .m4a, .ogg ou .wav.',
    fileTooLarge: (mb) =>
      `O arquivo tem mais de ${String(mb)} MB. Para um vídeo mais longo, use um link.`,
    fileEmpty: 'O arquivo está vazio.',
    fileNotMedia:
      'Este não é um arquivo de vídeo ou áudio que o app consegue usar. Use mp4, webm, mp3, m4a, ogg ou wav.',
    fileMismatch: (format) =>
      `O arquivo não contém o que o nome diz (.${format}). Confira o arquivo, ou salve de novo nesse formato.`,
    fileGone: 'O arquivo não está mais no app. Escolha de novo.',
    packageNotZip: 'Arquivo: não é um pacote do app (um arquivo zip com o collection.json dentro).',
    packageNoCollection: 'Arquivo: o pacote não tem o collection.json.',
    packageTooLarge: 'O pacote teria mais de 4 GB. Exporte menos cards, ou use links.',
  },
  robots: {
    allowed: (rule) => `O robots.txt do site permite a leitura automática desta página (${rule}).`,
    disallowed: (rule) =>
      `O robots.txt do site pede que leitores automáticos não leiam esta página (${rule}).`,
    noRule: 'O robots.txt do site não tem regra para esta página.',
    unreachable: 'Não foi possível ler o robots.txt do site.',
  },
  validation: {
    blank: 'não pode ficar em branco',
    httpAddress: 'precisa ser um endereço http ou https',
    languageTag: 'precisa ser uma tag de idioma, como "en" ou "pt-BR"',
  },
  course: {
    busy: 'Já existe uma rodada de curso em andamento.',
    noPages: 'Marque pelo menos uma página do curso.',
    tooManyPages: (max: number) =>
      `Uma rodada lê no máximo ${String(max)} páginas. Desmarque algumas e rode o restante depois.`,
    otherSite: 'Uma rodada só lê páginas do site do curso.',
    needsConsent: 'Confirme antes que você pode usar o conteúdo deste site para estudo pessoal.',
    stopped: 'A rodada foi interrompida.',
    leftSite: (title: string) =>
      `"${title}" terminou em outro site, o que normalmente quer dizer que o curso pediu login. Entre na sua conta pelo navegador e comece a rodada de novo.`,
    didNotLoad: 'A página não carregou.',
    littleText: 'Quase não há texto nesta página: não há do que gerar cards.',
    noQuestions: 'Nenhuma questão de múltipla escolha foi encontrada nesta página.',
    answerNotShown: 'A página não mostra o gabarito: confira antes de manter.',
    styleNotDescribed:
      'Não foi possível descrever o estilo; o perfil recebeu só o que foi contado nas questões.',
  },
  capture: {
    pageText: 'Texto da página',
    text: 'Texto',
    words: (n) => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'palavra' : 'palavras'}`,
    hiddenBlocks: (n) =>
      `${String(n)} ${n === 1 ? 'bloco' : 'blocos'} · cards de virar, abas, painéis fechados`,
    drawing: 'desenho',
    imageKind: 'imagem',
    hiddenFlag: 'oculta',
    wholePage: (n) => `página inteira · ${String(n)} ${n === 1 ? 'parte' : 'partes'}`,
    visibleArea: 'área visível',
    navigation: (n) => `${String(n)} ${n === 1 ? 'bloco' : 'blocos'} · navegação`,
    paste: {
      tooLong: 'o texto é longo demais',
      tooManyParagraphs: 'o texto tem parágrafos demais',
      noText: 'não há texto para ler',
      unreadable: 'não foi possível ler o texto',
    },
    pageCut: 'A página é muito longa: o final dela não foi lido.',
    frameCut: 'Um quadro incorporado é muito longo: o final dele não foi lido.',
    hidden: 'Conteúdo oculto',
    embedded: 'Conteúdo incorporado',
    image: (id) => `Imagem ${String(id)}`,
    screenshot: 'Captura de tela',
    menus: 'Menus e rodapé',
  },
  study: {
    pomodoro: {
      phases: { focus: 'Foco', shortBreak: 'Pausa curta', longBreak: 'Pausa longa' },
      finished: {
        focus: { title: 'Período de foco concluído', body: 'Hora de uma pausa.' },
        shortBreak: { title: 'A pausa acabou', body: 'Pronto para o próximo período de foco?' },
        longBreak: { title: 'A pausa longa acabou', body: 'Pronto para uma nova rodada?' },
      },
    },
    noteColors: {
      yellow: 'Amarelo',
      green: 'Verde',
      blue: 'Azul',
      pink: 'Rosa',
      gray: 'Cinza',
    },
    eventKinds: { study: 'Sessão de estudo', exam: 'Prova', other: 'Outro' },
    eventForm: {
      titleRequired: 'Dê um título ao compromisso.',
      titleTooLong: 'O título é longo demais.',
      dateInvalid: 'Escolha uma data.',
      timeInvalid: 'Use um horário como 09:30.',
      durationInvalid: 'Use uma duração de 5 minutos a 24 horas.',
      durationNeedsTime: 'Defina um horário de início para dar uma duração ao compromisso.',
      notesTooLong: 'As anotações são longas demais.',
    },
    noteGone: 'Esta nota não existe mais.',
    eventGone: 'Este compromisso não existe mais.',
    untitledPage: 'Página sem título',
    pageGone: 'Esta página não existe mais.',
    inkTools: { pen: 'Caneta', highlighter: 'Marca-texto' },
    inkColors: {
      ink: 'Preto',
      red: 'Vermelho',
      blue: 'Azul',
      green: 'Verde',
      yellow: 'Amarelo',
      pink: 'Rosa',
    },
    inkSizes: { fine: 'Fino', medium: 'Médio', thick: 'Grosso' },
  },
};
