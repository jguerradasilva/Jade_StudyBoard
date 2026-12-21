// The texts of the main process: errors it returns to the window, dialogs and capture problems,
// in each interface language (ADR 023). The window's own texts are in the renderer.
import { pick, type Locale } from '@jade/core';

const en = {
  cannotOpenTitle: 'Jade StudyBoard cannot open your data',
  dataTooNew:
    'Your data was saved by a newer version of Jade StudyBoard. Update the app and try again.',
  databaseUnreadable: 'The database file could not be opened. Your data was not changed.',
  noKey: 'There is no API key on this computer.',
  enterAddress: 'Enter a web address, for example example.com/lesson.',
  openPageFirst: 'Open a web page first.',
  pageChanged: 'The page changed while it was being captured. Try again.',
  captureGone: 'This capture is not available any more. Capture the page again.',
  tutorAfterWrong: 'The tutor helps after a wrong answer.',
  invalidValue: 'The value is not valid.',
  badCall: 'The call does not match the contract.',
  itemGone: 'This item does not exist any more.',
  internal: 'Something went wrong. Please try again.',
  unknownCall: 'Unknown call.',
  forbiddenCall: 'This call is not allowed.',
  pageNotLoaded: (why: string) => `This page could not be loaded (${why}).`,
  pageNoAnswer: 'The page did not answer. Reload it and try again.',
  browserBusy: 'The browser is reading a page. Try again in a moment.',
  courseBrowserHidden:
    'The run stopped: its browser left the screen. Keep the Create screen open while the pages are read.',
  courseOutlineFirst: 'Read the pages of the course again before starting.',
  courseNoLinks:
    'No page of this course was found on the page on show. Open the page that lists its lessons.',
  courseOutlineFailed: (why: string) => `The pages of the course could not be read: ${why}.`,
  cannotCapture: (why: string) => `This page could not be captured: ${why}.`,
  cannotCaptureBecause: (why: string) => `This page could not be captured (${why}).`,
  screenshotPartial: 'The screenshot does not cover the whole page.',
  screenshotFailed: 'The screenshot of the page could not be taken.',
  tooManyImages: 'Not read: the page has too many images.',
  imageUnreadable: (why: string) => `Could not be read (${why}).`,
  syncFolderMissing:
    'The sync folder cannot be found. Check that the drive is connected, or choose the folder again.',
  syncFolderDenied: 'Jade StudyBoard may not read or write the sync folder. Check its permissions.',
  syncDiskFull: 'The disk of the sync folder is full.',
  syncFolderFailed: 'The sync folder could not be read or written.',
};

export type MainMessages = typeof en;

const ptBR: MainMessages = {
  cannotOpenTitle: 'O Jade StudyBoard não consegue abrir seus dados',
  dataTooNew:
    'Seus dados foram salvos por uma versão mais nova do Jade StudyBoard. Atualize o app e tente de novo.',
  databaseUnreadable:
    'Não foi possível abrir o arquivo do banco de dados. Seus dados não foram alterados.',
  noKey: 'Não há chave da API neste computador.',
  enterAddress: 'Digite um endereço da web, por exemplo exemplo.com/aula.',
  openPageFirst: 'Abra uma página da web primeiro.',
  pageChanged: 'A página mudou enquanto era capturada. Tente de novo.',
  captureGone: 'Esta captura não está mais disponível. Capture a página de novo.',
  tutorAfterWrong: 'O tutor ajuda depois de uma resposta errada.',
  invalidValue: 'O valor não é válido.',
  badCall: 'A chamada não segue o contrato.',
  itemGone: 'Este item não existe mais.',
  internal: 'Algo deu errado. Tente de novo.',
  unknownCall: 'Chamada desconhecida.',
  forbiddenCall: 'Esta chamada não é permitida.',
  pageNotLoaded: (why) => `Não foi possível carregar esta página (${why}).`,
  pageNoAnswer: 'A página não respondeu. Recarregue e tente de novo.',
  browserBusy: 'O navegador está lendo uma página. Tente de novo em instantes.',
  courseBrowserHidden:
    'A leitura parou: o navegador saiu da tela. Mantenha a tela Criar aberta enquanto as páginas são lidas.',
  courseOutlineFirst: 'Leia as páginas do curso de novo antes de começar.',
  courseNoLinks:
    'Nenhuma página deste curso foi encontrada na página aberta. Abra a página que lista as aulas.',
  courseOutlineFailed: (why) => `Não foi possível ler as páginas do curso: ${why}.`,
  cannotCapture: (why) => `Não foi possível capturar esta página: ${why}.`,
  cannotCaptureBecause: (why) => `Não foi possível capturar esta página (${why}).`,
  screenshotPartial: 'A captura de tela não cobre a página inteira.',
  screenshotFailed: 'Não foi possível tirar a captura de tela da página.',
  tooManyImages: 'Não lida: a página tem imagens demais.',
  imageUnreadable: (why) => `Não foi possível ler (${why}).`,
  syncFolderMissing:
    'A pasta de sincronização não foi encontrada. Confira se o disco está conectado ou escolha a pasta de novo.',
  syncFolderDenied:
    'O Jade StudyBoard não tem permissão para ler ou gravar a pasta de sincronização. Confira as permissões dela.',
  syncDiskFull: 'O disco da pasta de sincronização está cheio.',
  syncFolderFailed: 'Não foi possível ler ou gravar a pasta de sincronização.',
};

const CATALOGS: Record<Locale, MainMessages> = { en, 'pt-BR': ptBR };

/** The main process texts in the active language. */
export function mainMessages(): MainMessages {
  return pick(CATALOGS);
}
