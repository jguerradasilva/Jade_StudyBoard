// The phone's texts in Brazilian Portuguese (ADR 023).
import type { MobileMessages } from './en';

function count(n: number, one: string, many: string): string {
  return `${String(n)} ${n === 1 ? one : many}`;
}

export const ptBR: MobileMessages = {
  common: {
    cancel: 'Cancelar',
    close: 'Fechar',
    delete: 'Excluir',
    later: 'Depois',
    cards: (n) => count(n, 'card', 'cards'),
    importRefused: 'Este arquivo não foi importado. Nada foi alterado:',
  },
  nav: {
    settings: 'Configurações',
    stats: 'Estatísticas',
    collection: 'Coleção',
    profile: 'Perfil de geração',
    browser: 'Navegador',
    captureReview: 'Revisar captura',
    drafts: 'Rascunhos',
    editCard: 'Editar card',
    tabs: { index: 'Revisar', create: 'Nova importação', collections: 'Coleções' },
  },
  database: {
    cannotOpen: 'O Jade Flashcards não consegue abrir os seus dados',
    tooNew:
      'Os seus dados foram salvos por uma versão mais nova do Jade Flashcards. Atualize o app e tente de novo.',
    failed: 'O banco de dados não pôde ser aberto. Os seus dados não foram alterados.',
  },
  language: {
    title: 'Idioma',
    legend: 'Idioma do app',
    followSystem: 'Igual ao do celular',
    hint: 'O idioma do app. O idioma dos seus cards é definido no perfil de cada coleção.',
  },
  apiKey: {
    setupTitle: 'Conecte sua chave da API da Anthropic',
    setupLead:
      'O Jade Flashcards cria cards com o Claude usando a sua própria chave. Revisar não precisa de chave.',
    setupSafety:
      'A chave fica no Keystore deste celular. Ela não é salva nos seus dados, não entra em backups, exportações nem no arquivo de sincronização, e só é enviada para a API da Anthropic.',
    verifyContinue: 'Verificar e continuar',
    noKeyHint:
      'Não tem chave da API? Use a sua assinatura do Claude: o Jade dá um prompt para você compartilhar com o app do Claude, e você cola a resposta do Claude de volta.',
    useChat: 'Usar o chat do Claude',
    fieldLabel: 'Chave da API da Anthropic',
    cannotStore: 'A chave não pôde ser guardada neste celular.',
    checking: 'Verificando a chave',
    createKey: 'Criar uma chave no Console da Anthropic',
    noKeyStored: 'Não há chave da API neste celular.',
    title: 'Chave da API da Anthropic',
    stored: 'Guardada no Android Keystore deste celular. Fora dos backups.',
    missing: 'Ainda não há chave da API neste celular. Ela é necessária para criar cards.',
    verifySave: 'Verificar e salvar',
    testing: 'Testando a chave',
    test: 'Testar chave',
    replace: 'Trocar chave',
    add: 'Adicionar chave',
    works: '✓ A chave funciona.',
  },
  chat: {
    title: 'Pergunte ao Claude no chat',
    shareStep:
      '1. Compartilhe o prompt com o app do Claude, ou escolha Copiar e cole-o numa conversa nova.',
    shared: 'Compartilhado',
    share: 'Compartilhar prompt',
    shareFailed: 'O prompt não pôde ser compartilhado. Tente de novo.',
    openClaude: 'Abrir claude.ai',
    pasteStep: '2. Copie a resposta inteira do Claude e cole abaixo.',
    imagesLeftOut: (n) =>
      n === 1
        ? '1 imagem ficou de fora: o modo chat envia só texto.'
        : `${String(n)} imagens ficaram de fora: o modo chat envia só texto.`,
    answer: 'Resposta do Claude',
    answerPlaceholder: 'Cole a resposta aqui',
    useAnswer: 'Usar esta resposta',
  },
  settings: {
    about: (version) =>
      `Versão ${version}. Os seus cards ficam neste celular. O Android faz backup dos seus cards e revisões com a sua conta Google; a chave da API e o id do aparelho ficam de fora.`,
    unknownVersion: 'desconhecida',
    syncTitle: 'Sincronização',
    syncLead:
      'Escolha a pasta do seu drive na nuvem (Google Drive, OneDrive, Dropbox) com a qual o seu computador sincroniza. Cada aparelho guarda o próprio arquivo nela e lê os dos outros.',
    folder: (name) => `Pasta: ${name ?? 'nenhuma escolhida'}`,
    chooseFolder: 'Escolher pasta',
    changeFolder: 'Trocar pasta',
    syncNow: 'Sincronizar agora',
    lastSync: (when, message) => `Última sincronização ${when}. ${message}`,
    otherDevices: (list) => `Outros aparelhos: ${list}`,
    platforms: { desktop: 'computador', android: 'celular Android' },
    deviceWrote: (when) => `, gravou ${when}`,
    stopSync: 'Parar de sincronizar',
    syncError:
      'A pasta de sincronização não pôde ser lida ou gravada. Confira se ela ainda existe, ou escolha-a de novo.',
    viaTitle: 'Como o Jade pergunta ao Claude',
    viaLegend: 'Perguntar ao Claude com',
    viaChat:
      'Em cada pedido o Jade dá um prompt para você compartilhar com o app do Claude; você cola a resposta de volta. Sem chave da API e sem custo além do seu plano do Claude. Imagens ficam de fora.',
    viaApi:
      'O Jade envia cada pedido à API do Claude com a sua chave. Você paga à Anthropic pelo que usar.',
    modelTitle: 'Modelo',
    modelLead: 'Cria cards neste celular. Os seus outros aparelhos têm o próprio.',
    modelLegend: 'Modelo para criar cards',
    reminderTitle: 'Lembrete diário',
    reminderSwitch: 'Me lembrar quando houver cards esperando',
    reminderTime: 'Horário',
    reminderHint: 'Relógio de 24 horas, por exemplo 09:00 ou 18:30.',
    reminderSet: 'Definir',
    notificationsOff:
      'As notificações estão desligadas para o Jade Flashcards. Ligue-as nas configurações do celular.',
    reminderOn: (time) => `Lembrete definido para as ${time} nos dias com cards para estudar.`,
    reminderOff: 'Lembrete desligado.',
    reminderChannel: 'Revisão diária',
  },
  review: {
    ratings: { Again: 'De novo', Hard: 'Difícil', Good: 'Bom', Easy: 'Fácil' },
    markCorrect: 'Correta',
    markYours: 'Sua resposta',
    correct: 'Correto.',
    notCorrect: (answers, several) =>
      `Incorreto. ${several ? 'As respostas corretas' : 'A resposta correta'}: ${answers}.`,
    theCorrect: (answers, several) =>
      `${several ? 'As respostas corretas' : 'A resposta correta'}: ${answers}.`,
    choose: (n, selected) =>
      `Escolha ${String(n)}. ${String(selected)} ${selected === 1 ? 'selecionada' : 'selecionadas'}.`,
    due: (reviewed, total) => `${String(reviewed)} / ${String(total)} para hoje`,
    source: (where) => `Fonte · ${where}`,
    allCollections: 'Todas as coleções',
    collection: 'Coleção',
    scopeLabel: (name) => `Coleção: ${name}. Trocar`,
    check: 'Conferir',
    show: 'Mostrar a resposta',
    ratingsGroup: 'Quão bem você sabia?',
    ratingLabel: (rating, interval) => `${rating}, de novo em ${interval}`,
    tutorAsking: 'Perguntando ao tutor…',
    tutorAsk: 'Por que minha resposta está errada?',
    tutor: 'Tutor',
    contrast: 'Um card para diferenciá-las',
    added: 'Adicionado à coleção.',
    addCard: 'Adicionar este card',
    doneTitle: 'Pronto por hoje',
    nothingTitle: 'Nada para revisar hoje',
    reviewed: (n) => `${count(n, 'card revisado', 'cards revisados')}. Até amanhã.`,
    waitingHint: 'Cards novos e revisões do dia aparecem aqui.',
    startHint: 'Crie uma coleção e depois adicione cards com o botão +.',
    pickerTitle: 'Revisar',
  },
  stats: {
    shortDate: (month, day) =>
      `${String(day)} ${['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][month] ?? ''}`,
    reviews: (n) => count(n, 'revisão', 'revisões'),
    cards: (total, fresh, learning, review) =>
      `${count(total, 'card', 'cards')}: ${String(fresh)} novos, ${String(learning)} aprendendo, ${String(review)} em revisão.`,
    ready: (percent) => `Preparo: ${percent}`,
    covered: (covered, total) => `${String(covered)} de ${String(total)} domínios têm cards`,
    outside: (n) => `${count(n, 'card', 'cards')} sem domínio`,
    domainCards: (cards, studied) =>
      `${count(cards, 'card', 'cards')}, ${String(studied)} ${studied === 1 ? 'estudado' : 'estudados'}`,
    allCollections: 'Todas as coleções',
    collection: 'Coleção',
    dueToday: 'para hoje',
    reviewedToday: 'revisados hoje',
    streak: 'dias seguidos',
    remembered: (remembered, reviewed, days) =>
      `lembrados (${String(remembered)} de ${String(reviewed)}, ${String(days)} dias)`,
    cardsTitle: 'Cards',
    domainsTitle: 'Domínios da prova',
    domainsEmpty:
      'Adicione os domínios do guia da prova ao perfil desta coleção para ver o quanto você está preparado em cada um.',
    domainLabel: (name, percent, cards) => `${name}: ${percent} de preparo, ${cards}`,
    gaps: (names) => `Ainda sem cards: ${names}.`,
    lastDays: (n) => `Revisões, últimos ${String(n)} dias`,
    showChart: 'Mostrar gráfico',
    showTable: 'Mostrar tabela',
    inAll: (reviews) => `${reviews} no total.`,
    dayReviews: (day, reviews) => `${day}: ${reviews}.`,
    day: 'Dia',
    reviewsColumn: 'Revisões',
    chartLabel: (n) =>
      `Revisões por dia, ${String(n)} no total. Mostre a tabela para ver cada dia.`,
    today: 'Hoje',
  },
  collections: {
    title: 'Coleções',
    describe: (cards, toStudy) =>
      toStudy === 0
        ? count(cards, 'card', 'cards')
        : `${count(cards, 'card', 'cards')} · ${String(toStudy)} para estudar hoje`,
    nameUnusable: 'Este nome não pode ser usado.',
    newCollection: 'Nova coleção',
    name: 'Nome da coleção',
    namePlaceholder: 'Por exemplo, Biologia',
    create: 'Criar coleção',
    importJson: 'Importar JSON',
    importLabel: 'Importar uma coleção de um arquivo JSON',
    empty: 'Ainda não há coleções.',
    difficulty: (label) => `dificuldade: ${label.toLowerCase()}`,
    options: (n) => count(n, 'opção', 'opções'),
    questions: (label) => `pergunta ${label.toLowerCase()}`,
    newCard: 'Novo',
    exported: (cards, reviews) =>
      reviews === null
        ? `${count(cards, 'card exportado', 'cards exportados')}.`
        : `${count(cards, 'card exportado', 'cards exportados')} e ${count(reviews, 'revisão', 'revisões')}.`,
    saved: (n) => `${count(n, 'card salvo', 'cards salvos')}.`,
    goneTitle: 'Esta coleção não existe mais',
    goneBody: 'Ela foi excluída. Volte para a lista.',
    rename: 'Renomear coleção',
    renameButton: 'Renomear',
    deleteCollection: 'Excluir coleção',
    deleteAsk: (name, cards) =>
      `Excluir ${name} e ${cards === 1 ? 'o seu card' : `os seus ${String(cards)} cards`}? Os rascunhos que esperam por ela também são excluídos.`,
    cardsLabel: (n) => (n === 1 ? 'card' : 'cards'),
    dueToday: 'para hoje',
    sourcesLabel: (n) => (n === 1 ? 'fonte' : 'fontes'),
    reviewNow: 'Revisar agora',
    addCards: 'Adicionar cards',
    profile: 'Perfil de geração',
    noneMarked: 'Nenhum card está mais marcado.',
    changedCards: (n) =>
      n === 1
        ? '1 card cita um texto que não estava na página quando ela foi capturada de novo: confira-o.'
        : `${String(n)} cards citam textos que não estavam na página quando ela foi capturada de novo: confira-os.`,
    showAll: 'Mostrar todos os cards',
    showThem: 'Mostrar',
    search: 'Buscar cards',
    searchPlaceholder: 'Palavras da pergunta, das opções ou das tags',
    matches: (n) => count(n, 'card encontrado', 'cards encontrados'),
    exportJson: 'Exportar JSON',
    withReviews: 'Incluir o histórico de revisões, para levar a programação junto',
    withReviewsLabel: 'Incluir o histórico de revisões',
    export: 'Exportar…',
    actions: 'Ações da coleção',
    noCards: 'Ainda não há cards. Adicione cards de uma página ou de um texto.',
    noMatch: 'Nenhum card tem todas essas palavras.',
    opensEditor: 'Abre o editor do card',
    pageChanged: 'Página mudou',
  },
  importNotes: {
    imagesNotSent: (n) =>
      n === 1
        ? 'Há 1 imagem na página. O celular ainda não envia imagens: mantenha a captura de tela para o que ela mostra.'
        : `Há ${String(n)} imagens na página. O celular ainda não envia imagens: mantenha a captura de tela para o que elas mostram.`,
    sourceChanged: (n) =>
      n === 1
        ? 'Esta página mudou: 1 card salvo cita um texto que não está mais nela. Ele está marcado na coleção.'
        : `Esta página mudou: ${String(n)} cards salvos citam textos que não estão mais nela. Eles estão marcados na coleção.`,
    drafted: (n) => `${count(n, 'rascunho', 'rascunhos')} para revisar.`,
    unverified: (n) =>
      n === 1
        ? '1 trecho não foi encontrado na página: confira-o.'
        : `${String(n)} trechos não foram encontrados na página: confira-os.`,
    rejected: (n) =>
      n === 1
        ? '1 card ficou de fora: uma verificação falhou.'
        : `${String(n)} cards ficaram de fora: uma verificação falhou.`,
    fallback: 'Outro modelo respondeu: o escolhido recusou.',
  },
  newImport: {
    title: 'Nova importação',
    draftsWaiting: 'Rascunhos esperando',
    drafts: (n) => `${count(n, 'rascunho', 'rascunhos')} ›`,
    noCollectionTitle: 'Crie uma coleção primeiro',
    noCollectionBody: 'Os cards vão para uma coleção. Crie uma e depois volte aqui.',
    goToCollections: 'Ir para Coleções',
    collection: 'Coleção',
    profile: 'Perfil de geração',
    editProfile: 'Editar o perfil de geração',
    edit: 'Editar',
    source: 'Origem',
    webPage: 'Página da web',
    pasteText: 'Colar texto',
    webHint:
      'Abra a página no navegador do app, entre no site se o curso pedir e capture-a. O seu login fica no navegador do app para a próxima vez.',
    sharedPage: (url) => `Página compartilhada: ${url}`,
    openBrowser: 'Abrir o navegador',
    openShared: 'Abrir a página compartilhada',
    pasteLabel: 'Texto para criar cards',
    pastePlaceholder: 'Cole anotações, uma transcrição ou uma aula.',
    continue: 'Continuar',
  },
  browser: {
    typeAddress: 'Digite um endereço da web, como curso.exemplo.com/aula-1.',
    openFirst: 'Abra uma página da web primeiro.',
    pageChanged: 'A página mudou enquanto era capturada. Tente de novo.',
    unreadable: (error) =>
      `${error} Tente de novo quando a página terminar de carregar, inclua uma captura de tela ou cole o texto.`,
    back: 'Voltar',
    address: 'Endereço da web',
    reload: 'Recarregar',
    firstCapture: (domain) => `Primeira captura de ${domain}`,
    consent:
      'Capture só páginas que você tem permissão para estudar. O texto da página é enviado ao Claude para criar os cards.',
    capture: 'Capturar',
    withScreenshot: 'Incluir uma captura de tela',
    withScreenshotLabel: 'Incluir uma captura de tela da área visível',
    captureThis: 'Capturar esta página',
  },
  captureReview: {
    goneTitle: 'Nada para revisar',
    goneBody: 'Esta captura não está mais disponível. Capture a página de novo.',
    goesTo: (name) => `Os cards vão para ${name}.`,
    whatToDraft: 'A partir do quê criar',
    keep: (label) => `Manter ${label}`,
    focus: 'Foco (opcional)',
    focusPlaceholder: 'Por exemplo: só as regras de preço',
    cards: 'Cards',
    fewer: 'Menos cards',
    more: 'Mais cards',
    perCard: 'Opções por card',
    drafting: 'Criando…',
    draft: (n) => `Criar ${count(n, 'card', 'cards')}`,
  },
  drafts: {
    goneTitle: 'Estes rascunhos não existem mais',
    goneBody: 'Eles foram salvos ou descartados. Comece uma nova importação pela aba +.',
    regenerated: 'Os novos rascunhos chegaram.',
    regeneratedRejected: (n) =>
      n === 1
        ? 'Os novos rascunhos chegaram. 1 card ficou de fora: uma verificação falhou.'
        : `Os novos rascunhos chegaram. ${String(n)} cards ficaram de fora: uma verificação falhou.`,
    checkedOk: (n) =>
      `${count(n, 'rascunho conferido', 'rascunhos conferidos')}: nenhum problema encontrado.`,
    checkedWeak: (n, weak) =>
      `${count(n, 'rascunho conferido', 'rascunhos conferidos')}: ${count(weak, 'parece fraco', 'parecem fracos')}.`,
    summary: (drafts, collection, kept, discarded) =>
      `${count(drafts, 'rascunho', 'rascunhos')}${collection === null ? '' : ` para ${collection}`} · ${String(kept)} ${kept === 1 ? 'mantido' : 'mantidos'} · ${String(discarded)} ${discarded === 1 ? 'descartado' : 'descartados'}`,
    editDraft: (n) => `Editar o rascunho ${String(n)}`,
    cannotSave: 'Este rascunho não pode ser salvo assim:',
    saveDraft: 'Salvar rascunho',
    checkTitle: 'Conferir qualidade',
    checkLead:
      'Pede ao Claude para procurar rascunhos fracos: duas respostas certas, uma opção implausível, uma resposta que a página não sustenta. Mais um pedido ao Claude.',
    regenerateTitle: 'Gerar de novo',
    adjustment: 'O que mudar (opcional)',
    adjustmentPlaceholder: 'Por exemplo: perguntas mais difíceis, menos sobre datas',
    draftAgain: 'Criar de novo',
    regenerateLabel: 'Gerar os rascunhos de novo',
    saveAll: (n) => `Salvar ${count(n, 'card', 'cards')} na coleção`,
    discardAll: 'Descartar todos',
    draftLabel: (n, decision) =>
      `Rascunho ${String(n)}${decision === 'discard' ? ', descartado' : decision === 'keep' ? ', mantido' : ''}`,
    correct: '✓ Correta',
    excerptMissing: 'O trecho não foi encontrado na página: confira este card.',
    weakLabel: (problems) => `Fraco: ${problems}`,
    qualityFound: 'A verificação de qualidade encontrou:',
    qualityOk: 'A verificação de qualidade não encontrou problemas.',
    similar: (question) =>
      `Pergunta quase o mesmo que “${question}”. Mantenha só se acrescentar algo.`,
    kept: 'Mantido ✓',
    keep: 'Manter',
    edit: 'Editar',
    undo: 'Desfazer',
    discard: 'Descartar',
  },
  leave: {
    profile: 'Descartar as alterações deste perfil?',
    card: 'Descartar as alterações deste card?',
    notSaved: 'Elas não estão salvas.',
    keepEditing: 'Continuar editando',
    discard: 'Descartar',
  },
  profile: {
    lead: (name) => `Enviado em todo pedido de rascunhos de ${name}.`,
    style: 'Estilo das perguntas',
    stylePlaceholder:
      'Por exemplo: perguntas de cenário, um parágrafo de contexto, só uma opção claramente correta.',
    domains: 'Domínios da prova · um por linha',
    domainsPlaceholder:
      'Como o guia da prova os chama. Cada card criado é marcado com o seu domínio.',
    references: (n) => `Perguntas de referência · ${String(n)}`,
    addReference: 'Adicionar uma pergunta de referência',
    add: '+ Adicionar',
    reference: (n) => `Pergunta de referência ${String(n)}`,
    removeReference: (n) => `Remover a pergunta de referência ${String(n)}`,
    remove: 'Remover',
    referenceWarning: '⚠ Só perguntas de prática públicas ou suas. Nunca perguntas reais da prova.',
    questionLanguage: 'Idioma das perguntas',
    defaultOptions: 'Opções por card',
    kind: 'Tipo de pergunta',
    length: 'Tamanho da pergunta',
    difficulty: 'Dificuldade',
    explanation: 'Explicação',
    cannotSave: 'Este perfil não pode ser salvo assim:',
    saved: 'Perfil salvo.',
    save: 'Salvar perfil',
    revert: 'Desfazer',
  },
  cardEditor: {
    goneTitle: 'Este card não existe mais',
    goneBody: 'Ele foi excluído. Volte para a coleção.',
    notReviewed: 'Ainda não revisado',
    nextReview: (when) => `Próxima revisão: ${when}`,
    sourceChanged: (page, day) =>
      `Quando “${page}” foi capturada de novo em ${day}, o trecho deste card não estava nela. A página pode ter mudado: confira o card e depois salve-o ou marque-o como conferido.`,
    markChecked: 'Marcar como conferido',
    pasted: 'De um texto colado: não há página para abrir.',
    openPage: 'Abrir página',
    cannotSave: 'Este card não pode ser salvo assim:',
    saved: 'Card salvo.',
    deleteAsk: 'Excluir este card? O histórico de revisões dele deixa de contar.',
    deleteCard: 'Excluir card',
    revert: 'Desfazer',
    save: 'Salvar',
    question: 'Pergunta',
    options: (several, max) =>
      `Opções · marque ${several ? 'as corretas' : 'a correta'} (máx. ${String(max)})`,
    several: 'Mais de uma resposta correta',
    optionCorrect: (n) => `A opção ${String(n)} é correta`,
    option: (n) => `Opção ${String(n)}`,
    removeOption: (n) => `Remover a opção ${String(n)}`,
    addOption: '+ Adicionar opção',
    explanation: 'Explicação',
    excerpt: 'Trecho da fonte',
    section: 'Seção da página',
    tags: 'Tags',
    tagsHint: 'Separe as tags com vírgulas.',
  },
  // @end
};
