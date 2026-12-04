import { tokenizeForStreaming } from '../shared/lighthouseEngine.js';

export interface StreamTokenOptions {
  signal: AbortSignal;
  tokenDelayMs: number;
  onToken: (token: string, index: number, total: number, isLast: boolean) => void;
}

export interface StreamOutcome {
  aborted: boolean;
  sentTokens: number;
  totalTokens: number;
  emittedText: string;
}

function waitAbortable(ms: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) {
    return Promise.resolve(false);
  }
  if (ms <= 0) {
    return Promise.resolve(true);
  }
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };

    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Streams Keeper Elias Ward's response token-by-token over ConversationRelay,
 * supporting real mid-sentence AbortController cancellation on Twilio `interrupt` frames.
 */
export async function streamNpcUtterance(
  text: string,
  options: StreamTokenOptions
): Promise<StreamOutcome> {
  const tokens = tokenizeForStreaming(text);
  const total = tokens.length;
  let sentTokens = 0;
  let emittedText = '';

  for (let i = 0; i < total; i += 1) {
    if (options.signal.aborted) {
      return {
        aborted: true,
        sentTokens,
        totalTokens: total,
        emittedText,
      };
    }

    const token = tokens[i];
    const isLast = i === total - 1;
    options.onToken(token, i, total, isLast);
    sentTokens += 1;
    emittedText += token;

    if (!isLast) {
      const ok = await waitAbortable(options.tokenDelayMs, options.signal);
      if (!ok) {
        return {
          aborted: true,
          sentTokens,
          totalTokens: total,
          emittedText,
        };
      }
    }
  }

  return {
    aborted: false,
    sentTokens,
    totalTokens: total,
    emittedText,
  };
}
