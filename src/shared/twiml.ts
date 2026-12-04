export interface TwiMLOptions {
  wsUrl: string;
  handoffActionUrl: string;
  welcomeGreeting?: string;
  voice?: string;
  ttsProvider?: string;
  transcriptionProvider?: string;
  language?: string;
  customParameters?: Record<string, string>;
}

export function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function buildConversationRelayTwiML(options: TwiMLOptions): string {
  const voice = options.voice ?? 'Google.en-US-Neural2-D';
  const ttsProvider = options.ttsProvider ?? 'Google';
  const transcriptionProvider = options.transcriptionProvider ?? 'Deepgram';
  const language = options.language ?? 'en-US';
  const welcomeGreeting =
    options.welcomeGreeting ??
    'Cape Marrow Light, Keeper Elias Ward on the line. The gale is tearing at the lantern glass and the kerosene mantle is failing. State your shore station.';

  const paramsXml = options.customParameters
    ? Object.entries(options.customParameters)
        .map(
          ([name, value]) =>
            `      <Parameter name="${escapeXmlAttr(name)}" value="${escapeXmlAttr(value)}" />`
        )
        .join('\n')
    : '';

  const relayBody = paramsXml ? `\n${paramsXml}\n    ` : '';

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Response>',
    `  <Connect action="${escapeXmlAttr(options.handoffActionUrl)}" method="POST">`,
    `    <ConversationRelay url="${escapeXmlAttr(options.wsUrl)}" ttsProvider="${escapeXmlAttr(ttsProvider)}" voice="${escapeXmlAttr(voice)}" transcriptionProvider="${escapeXmlAttr(transcriptionProvider)}" language="${escapeXmlAttr(language)}" welcomeGreeting="${escapeXmlAttr(welcomeGreeting)}" dtmfDetection="true" interruptible="true" interruptSensitivity="high" welcomeGreetingInterruptible="any">${relayBody}</ConversationRelay>`,
    '  </Connect>',
    '</Response>',
  ].join('\n');
}

export function deriveRelayUrls(baseUrl: string): { wsUrl: string; handoffActionUrl: string } {
  const clean = baseUrl.replace(/\/+$/, '');
  const wsBase = clean.startsWith('https://')
    ? `wss://${clean.slice('https://'.length)}`
    : clean.startsWith('http://')
      ? `ws://${clean.slice('http://'.length)}`
      : clean.startsWith('ws://') || clean.startsWith('wss://')
        ? clean
        : `wss://${clean}`;

  const httpBase = clean.startsWith('wss://')
    ? `https://${clean.slice('wss://'.length)}`
    : clean.startsWith('ws://')
      ? `http://${clean.slice('ws://'.length)}`
      : clean.startsWith('http://') || clean.startsWith('https://')
        ? clean
        : `https://${clean}`;

  return {
    wsUrl: `${wsBase}/ws/conversation-relay`,
    handoffActionUrl: `${httpBase}/handoff`,
  };
}
