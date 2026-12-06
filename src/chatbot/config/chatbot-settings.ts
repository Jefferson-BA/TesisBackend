export enum ChatbotProvider {
  OPENROUTER = 'openrouter',
  OPENAI = 'openai',
  GEMINI = 'gemini',
}

// Provider URLs are controlled by the server, never by an API client.
export const CHATBOT_PROVIDER_URLS: Record<ChatbotProvider, string> = {
  openrouter: 'https://openrouter.ai/api/v1',
  openai: 'https://api.openai.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/',
};
export const CHATBOT_MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,199}$/;
export const CHATBOT_KEY_PATTERN = /^[A-Za-z0-9_.-]{10,512}$/;
export const CHATBOT_CONFIG_DEFAULTS = {
  CHATBOT_ENABLED: 'false',
  CHATBOT_PROVIDER: ChatbotProvider.OPENROUTER,
  CHATBOT_API_KEY: '',
  CHATBOT_MODEL: '',
  CHATBOT_INCLUDE_CATALOG: 'true',
  CHATBOT_MAX_TOKENS: '500',
};
export const CHATBOT_CONFIG_KEYS = Object.keys(CHATBOT_CONFIG_DEFAULTS);
export const LEGACY_CHATBOT_KEYS = [
  'OPENROUTER_API_KEY',
  'OPENROUTER_MODEL',
  'GEMINI_API_KEY',
  'CHATBOT_SYSTEM_PROMPT',
];

export interface ChatbotSettings {
  enabled: boolean;
  provider: ChatbotProvider;
  apiKey: string;
  model: string;
  includeCatalog: boolean;
  maxTokens: number;
}

export function parseChatbotSettings(
  stored: Record<string, string>,
): ChatbotSettings {
  const values = { ...CHATBOT_CONFIG_DEFAULTS, ...stored };
  return {
    enabled: values.CHATBOT_ENABLED === 'true',
    provider: values.CHATBOT_PROVIDER,
    apiKey: values.CHATBOT_API_KEY,
    model: values.CHATBOT_MODEL,
    includeCatalog: values.CHATBOT_INCLUDE_CATALOG === 'true',
    maxTokens: Number(values.CHATBOT_MAX_TOKENS),
  };
}

export function chatbotConfigured(settings: ChatbotSettings): boolean {
  return (
    Object.hasOwn(CHATBOT_PROVIDER_URLS, settings.provider) &&
    CHATBOT_KEY_PATTERN.test(settings.apiKey) &&
    CHATBOT_MODEL_PATTERN.test(settings.model) &&
    Number.isInteger(settings.maxTokens) &&
    settings.maxTokens >= 64 &&
    settings.maxTokens <= 4096
  );
}

export function publicAdminChatbotSettings(settings: ChatbotSettings) {
  const { apiKey, ...safe } = settings;
  const configured = chatbotConfigured(settings);
  return {
    ...safe,
    hasApiKey: !!apiKey,
    configured,
    available: settings.enabled && configured,
  };
}
