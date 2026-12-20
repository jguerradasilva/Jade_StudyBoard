// Where the app window finds the video and audio files of the cards (ADR 030). The main process
// serves them under this path of the app; the window names a file and never sees where it is.
export const MEDIA_PATH = '/media/';

/** The address of a media file for a player of the app window. `name` is `<sha256>.<format>`. */
export function mediaUrlOf(name: string): string {
  return `jade://app${MEDIA_PATH}${name}`;
}
