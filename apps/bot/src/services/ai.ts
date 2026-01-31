import OpenAI from 'openai';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AIResponse, SearchResult, Literales, SupportedLanguage } from '../types/index.js';
import type { MemoryManager } from '../managers/memory.js';
import { sanitizeUserInput, wrapUserContent } from '../utils/helpers.js';
import { AI_PROVIDERS, AI_DEFAULTS } from '../config/constants.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LITERALES_PATH = path.join(__dirname, '../../literales.json');

interface AIServiceConfig {
  apiKey: string;
  provider?: string;
  model?: string;
  maxTokens?: number;
  temperature?: number;
}

export class AIService {
  private client: OpenAI;
  private literales: Literales;
  private memory: MemoryManager;
  private model: string;
  private maxTokens: number;
  private temperature: number;
  private provider: string;
  private sessionTokens = { input: 0, output: 0, total: 0, requests: 0 };

  constructor(config: AIServiceConfig, memory: MemoryManager) {
    this.provider = config.provider || AI_DEFAULTS.provider;
    const providerConfig = AI_PROVIDERS[this.provider as keyof typeof AI_PROVIDERS] || AI_PROVIDERS[AI_DEFAULTS.provider];

    this.client = new OpenAI({
      apiKey: config.apiKey,
      baseURL: providerConfig.baseURL,
    });
    this.memory = memory;
    this.model = config.model || providerConfig.defaultModel;
    this.maxTokens = config.maxTokens || AI_DEFAULTS.maxTokens;
    this.temperature = config.temperature ?? AI_DEFAULTS.temperature;
    this.literales = this.loadLiterales();

    console.log(`🤖 AI Service: ${this.provider} (${this.model})`);
  }

  /**
   * Track token usage and log it
   */
  private trackTokens(usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number } | undefined): void {
    if (!usage) return;

    this.sessionTokens.input += usage.prompt_tokens;
    this.sessionTokens.output += usage.completion_tokens;
    this.sessionTokens.total += usage.total_tokens;
    this.sessionTokens.requests++;

    console.log(`📊 Tokens [${this.provider}]: ${usage.prompt_tokens} in / ${usage.completion_tokens} out | Session: ${this.sessionTokens.total} total (${this.sessionTokens.requests} requests)`);
  }

  /**
   * Get session token stats
   */
  getTokenStats(): { input: number; output: number; total: number; requests: number } {
    return { ...this.sessionTokens };
  }

  private loadLiterales(): Literales {
    const defaults: Literales = {
      system_prompt: { es: '', en: '', af: '' },
      idiomas: { es: 'spanish', en: 'english', af: 'afrikaans' },
      mensajes_bot: { es: {}, en: {}, af: {} },
      fallback_ia: { es: 'Oops, my brain froze. Ask later.', en: 'Mate, my brain crashed. Ask later.', af: 'Eish boet, ek het gecrash. Vra later.' },
      compliments: { es: [], en: [], af: [] },
      facts: { es: [], en: [], af: [] },
    };

    try {
      const raw = JSON.parse(fs.readFileSync(LITERALES_PATH, 'utf-8')) ?? {};
      return {
        system_prompt: { ...defaults.system_prompt, ...(raw.system_prompt ?? {}) },
        idiomas: raw.idiomas ?? defaults.idiomas,
        mensajes_bot: { ...defaults.mensajes_bot, ...(raw.mensajes_bot ?? {}) },
        fallback_ia: { ...defaults.fallback_ia, ...(raw.fallback_ia ?? {}) },
        compliments: { ...defaults.compliments, ...(raw.compliments ?? {}) },
        facts: { ...defaults.facts, ...(raw.facts ?? {}) },
      };
    } catch (err) {
      console.error('Error loading literales.json:', err);
      return defaults;
    }
  }

  /**
   * Simple question to the bot (no search)
   */
  async ask(userMessage: string, username: string = 'viewer', lang: SupportedLanguage = 'es'): Promise<string> {
    // Sanitize user input
    const sanitizedMessage = sanitizeUserInput(userMessage);
    const wrappedMessage = wrapUserContent(sanitizedMessage);

    const userRole = this.memory.detectRole(username);
    const userMemory = this.memory.getMemory(username);
    const context = this.memory.getContext();
    const systemPrompt = this.literales.system_prompt[lang] || this.literales.system_prompt.es;

    const contextPrompt = `
${systemPrompt}

CHANNEL CONTEXT:
${context}

USER: ${username}
ROLE: ${userRole}
${userMemory ? `HISTORY: ${userMemory.lastTopics.join(', ')}` : 'First interaction'}

IMPORTANT:
- Respond in MAXIMUM 300 characters (this is critical)
- Always complete your sentences, never cut mid-sentence
- If user is a special member (queen role), treat them royally 👸
- If MOD/VIP/SUB, acknowledge their status
- Add ONE channel emote at the end: teseoFeliz, teseoCorazon, teseoClap
`;

    const response = await this.client.chat.completions.create({
      model: this.model,
      messages: [
        { role: 'system', content: contextPrompt },
        { role: 'user', content: wrappedMessage },
      ],
      max_tokens: 200,
      temperature: this.temperature,
    });

    this.trackTokens(response.usage);

    let result = response.choices[0]?.message?.content || this.getFallback(lang);

    // Smart truncation if exceeds limit
    if (result.length > 400) {
      const truncated = result.slice(0, 400);
      const lastDot = truncated.lastIndexOf('.');
      const lastExcl = truncated.lastIndexOf('!');
      const lastQ = truncated.lastIndexOf('?');
      const lastPunct = Math.max(lastDot, lastExcl, lastQ);
      if (lastPunct > 200) {
        result = truncated.slice(0, lastPunct + 1);
      } else {
        result = truncated.slice(0, 397) + '...';
      }
    }

    // Update memory
    this.memory.updateMemory(username, userMessage.slice(0, 50));

    return result;
  }

  /**
   * Question to the bot with search results
   */
  async askWithSearch(
    question: string,
    searchResults: SearchResult[],
    username: string = 'viewer',
    timings: { llm?: number } = {},
    lang: SupportedLanguage = 'es'
  ): Promise<AIResponse> {
    const startLlm = Date.now();

    // Sanitize user input
    const sanitizedQuestion = sanitizeUserInput(question);

    const context = this.memory.getContext();
    const userRole = this.memory.detectRole(username);
    const userMemory = this.memory.getMemory(username);
    const userStreak = this.memory.getWatchStreak(username);

    console.log(`🔍 Search by ${username} (${userRole}): ${sanitizedQuestion}`);

    // Build sources with improved format
    // Sanitize external content to prevent prompt injection via malicious pages
    const sourcesText = searchResults
      .map((r, i) => {
        const domain = this.capitalizeFirst(this.extractDomain(r.url));
        const safeTitle = sanitizeUserInput(r.title, 100);
        const safeDesc = sanitizeUserInput(r.description || '', 200);
        return `${i + 1}. [${domain}] ${safeTitle}: ${safeDesc}`;
      })
      .join('\n');

    // Get language name for instructions
    const langNames: Record<SupportedLanguage, string> = {
      es: 'Spanish (Andalusian style)',
      en: 'English (British/Australian casual)',
      af: 'Afrikaans (South African casual)'
    };
    const langName = langNames[lang] || langNames.es;
    const personalityPrompt = this.literales.system_prompt[lang] || this.literales.system_prompt.es;

    const systemPrompt = `
${personalityPrompt}

CHANNEL CONTEXT:
${context}

USER: ${username}
ROLE: ${userRole}
${userStreak ? `WATCH STREAK: ${userStreak.streak} streams` : ''}
${userMemory ? `HISTORY: ${userMemory.lastTopics.join(', ')}` : 'First interaction'}

CRITICAL:
- RESPOND IN ${langName.toUpperCase()}
- Aim for 250-350 characters when sources have enough info; if sources are sparse, shorter is OK
- Add ONE channel emote at the end: teseoFeliz, teseoCorazon, teseoClap, teseoRisitas, teseoHappy
- If user is a special member (queen role), treat them royally 👸
`;

    const userPrompt = `SEARCH SOURCES (by relevance):
${sourcesText}

USER QUESTION:
<user_message>${sanitizedQuestion}</user_message>

INSTRUCTIONS:
- Synthesize info from sources to answer the user question
- Give CONCRETE answer with specific data
- Prioritize reliable sources (Wikipedia, official sites)
- DO NOT invent data not in sources
- Aim for 250-350 characters when sources have enough info; if sources are sparse, shorter is OK
- RESPOND IN ${langName.toUpperCase()}
- Add channel emote at end`;

    const response = await this.client.chat.completions.create({
      model: this.model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      max_tokens: this.maxTokens,
      temperature: this.temperature,
    });

    const endLlm = Date.now();
    timings.llm = endLlm - startLlm;

    this.trackTokens(response.usage);

    let text = response.choices[0]?.message?.content || this.getFallback(lang);

    // Smart truncation
    if (text.length > 450) {
      const truncated = text.slice(0, 450);
      const lastDot = truncated.lastIndexOf('.');
      if (lastDot > 200) {
        text = truncated.slice(0, lastDot + 1);
      } else {
        text = truncated.slice(0, 447) + '...';
      }
    }

    // Update memory
    this.memory.updateMemory(username, question.slice(0, 50));

    return {
      response: text,
      debug: {
        userPrompt,
        systemPrompt,
        braveResults: searchResults,
      },
    };
  }

  /**
   * Gets a random fun fact. Returns null if no facts are configured.
   */
  getQuickFact(lang: SupportedLanguage = 'es'): string | null {
    const facts = this.literales.facts[lang] || this.literales.facts.es || [];
    return facts.length > 0 ? facts[Math.floor(Math.random() * facts.length)] : null;
  }

  /**
   * Gets a random compliment. Returns null if no compliments are configured.
   */
  getRandomCompliment(lang: SupportedLanguage = 'es'): string | null {
    const compliments = this.literales.compliments[lang] || this.literales.compliments.es || [];
    return compliments.length > 0 ? compliments[Math.floor(Math.random() * compliments.length)] : null;
  }

  /**
   * Gets a bot message in the user's language
   */
  getMessage(key: string, lang: SupportedLanguage = 'es', replacements: Record<string, string | number> = {}): string {
    let text = this.literales.mensajes_bot[lang]?.[key] || this.literales.mensajes_bot['es'][key] || key;

    for (const [k, v] of Object.entries(replacements)) {
      text = text.replace(`{${k}}`, String(v));
    }
    return text;
  }

  /**
   * Gets the AI fallback message
   */
  getFallback(lang: SupportedLanguage = 'es'): string {
    return this.literales.fallback_ia[lang] || this.literales.fallback_ia.es;
  }

  private extractDomain(url: string): string {
    try {
      const hostname = new URL(url).hostname;
      return hostname.replace(/^www\./, '').split('.')[0];
    } catch {
      return 'Web';
    }
  }

  private capitalizeFirst(str: string): string {
    return str.charAt(0).toUpperCase() + str.slice(1);
  }
}

export default AIService;
