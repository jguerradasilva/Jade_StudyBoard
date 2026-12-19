// The only way the interface reaches the rest of the app: the calls of the IPC contract.
import type { IpcChannel, IpcFailureCode, IpcInput, IpcOutput, JadeBridge } from '../../shared/ipc';
import { t } from './i18n';

declare global {
  interface Window {
    jade: JadeBridge;
  }
}

export class IpcError extends Error {
  readonly code: IpcFailureCode;

  constructor(code: IpcFailureCode, message: string) {
    super(message);
    this.name = 'IpcError';
    this.code = code;
  }
}

/** Makes a call and returns its value. A failure is thrown, with a message that can be shown. */
export async function call<C extends IpcChannel>(
  channel: C,
  input: IpcInput<C>,
): Promise<IpcOutput<C>> {
  const result = await window.jade.invoke(channel, input);
  if (!result.ok) throw new IpcError(result.code, result.message);
  return result.value;
}

export function messageOf(error: unknown): string {
  return error instanceof IpcError ? error.message : t().common.somethingWrong;
}
