import type {
  ComfyInstancesSettings,
  GenerationHistoryItem,
  GenerationSettings,
  HistoryCharacterSummary,
} from '../types/video';

export const HISTORY_KEY = 'kinoflow_generation_history_v1';
export const SETTINGS_KEY = 'kinoflow_generation_settings_v1';
const MAX_HISTORY_ITEMS = 24;

export interface StorageWriteResult {
  ok: boolean;
  quotaExceeded?: boolean;
  error?: string;
}

export function isQuotaExceededError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { name?: string; code?: number };
  return (
    err.name === 'QuotaExceededError' ||
    err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    err.code === 22 ||
    err.code === 1014
  );
}

function sanitizeCharacters(raw: unknown): HistoryCharacterSummary[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
    .map((entry, idx) => ({
      name:
        typeof entry.name === 'string' && entry.name.trim()
          ? entry.name
          : `Персонаж ${idx + 1}`,
      weight:
        typeof entry.weight === 'number' && Number.isFinite(entry.weight) ? entry.weight : 0.75,
      filename: typeof entry.filename === 'string' ? entry.filename : undefined,
    }));
}

function sanitizeSegments(raw: unknown): GenerationHistoryItem['segments'] {
  if (!Array.isArray(raw)) return undefined;
  const clean = raw
    .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
    .filter((entry) => typeof entry.videoUrl === 'string' && entry.videoUrl.length > 0)
    .map((entry, idx) => ({
      index: typeof entry.index === 'number' && entry.index > 0 ? entry.index : idx + 1,
      mode: (entry.mode === 'i2v' ? 'i2v' : 't2v') as 't2v' | 'i2v',
      startSec: typeof entry.startSec === 'number' ? entry.startSec : idx * 5,
      endSec: typeof entry.endSec === 'number' ? entry.endSec : (idx + 1) * 5,
      promptId: typeof entry.promptId === 'string' ? entry.promptId : `seg-${idx + 1}`,
      videoUrl: entry.videoUrl as string,
      filename: typeof entry.filename === 'string' ? entry.filename : `seg_${idx + 1}.mp4`,
      subfolder: typeof entry.subfolder === 'string' ? entry.subfolder : '',
      fileType: typeof entry.fileType === 'string' ? entry.fileType : 'output',
      seed: typeof entry.seed === 'number' && Number.isFinite(entry.seed) ? entry.seed : 0,
      ...(typeof entry.localFilePath === 'string' && entry.localFilePath
        ? { localFilePath: entry.localFilePath }
        : {}),
      ...(typeof entry.audioUrl === 'string' && entry.audioUrl
        ? { audioUrl: entry.audioUrl }
        : {}),
      ...(typeof entry.hasAudio === 'boolean' ? { hasAudio: entry.hasAudio } : {}),
    }));
  return clean.length > 0 ? clean : undefined;
}

export function sanitizeHistoryItems(raw: unknown): GenerationHistoryItem[] {
  if (!Array.isArray(raw)) return [];
  const clean: GenerationHistoryItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    if (typeof item.id !== 'string' || !item.id || typeof item.videoUrl !== 'string') {
      continue;
    }
    const fps = item.fps === 24 ? 24 : 16;
    const segments = sanitizeSegments(item.segments);
    clean.push({
      ...(item as unknown as GenerationHistoryItem),
      id: item.id,
      createdAt:
        typeof item.createdAt === 'string' && item.createdAt
          ? item.createdAt
          : new Date().toISOString(),
      mode: item.mode === 'i2v' ? 'i2v' : 't2v',
      prompt: typeof item.prompt === 'string' ? item.prompt : '',
      negativePrompt: typeof item.negativePrompt === 'string' ? item.negativePrompt : '',
      modelId: typeof item.modelId === 'string' ? (item.modelId as GenerationHistoryItem['modelId']) : 'auto',
      modelLabel: typeof item.modelLabel === 'string' ? item.modelLabel : 'Wan 2.2',
      width: typeof item.width === 'number' && item.width > 0 ? item.width : 832,
      height: typeof item.height === 'number' && item.height > 0 ? item.height : 480,
      durationSec:
        typeof item.durationSec === 'number' && item.durationSec > 0 ? item.durationSec : 5,
      fps,
      frames: typeof item.frames === 'number' && item.frames > 0 ? item.frames : 81,
      steps: typeof item.steps === 'number' && item.steps > 0 ? item.steps : 28,
      seed: typeof item.seed === 'number' && Number.isFinite(item.seed) ? item.seed : 0,
      characters: sanitizeCharacters(item.characters),
      videoUrl: item.videoUrl,
      filename: typeof item.filename === 'string' ? item.filename : 'video.mp4',
      subfolder: typeof item.subfolder === 'string' ? item.subfolder : '',
      fileType: typeof item.fileType === 'string' ? item.fileType : 'output',
      serverUrl: typeof item.serverUrl === 'string' ? item.serverUrl : 'http://127.0.0.1:8188',
      segments,
      ...(typeof item.soundDescription === 'string' && item.soundDescription.trim()
        ? { soundDescription: item.soundDescription }
        : {}),
      ...(typeof item.audioUrl === 'string' && item.audioUrl ? { audioUrl: item.audioUrl } : {}),
      ...(typeof item.hasAudio === 'boolean' ? { hasAudio: item.hasAudio } : {}),
    });
  }
  return clean.slice(0, MAX_HISTORY_ITEMS);
}

export function loadHistory(): GenerationHistoryItem[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    return sanitizeHistoryItems(JSON.parse(raw));
  } catch {
    return [];
  }
}

export const HISTORY_AUTOSAVE_INTERVAL_MS = 30_000;

export function saveHistoryWithResult(
  items: GenerationHistoryItem[],
  storage?: Pick<Storage, 'setItem'>,
): StorageWriteResult {
  try {
    const target = storage ?? window.localStorage;
    target.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, MAX_HISTORY_ITEMS)));
    return { ok: true };
  } catch (error) {
    const quotaExceeded = isQuotaExceededError(error);
    return {
      ok: false,
      quotaExceeded,
      error: quotaExceeded
        ? 'Недостаточно места в локальном хранилище браузера: история генераций не сохранена. Удалите лишние записи.'
        : 'Не удалось сохранить историю генераций в браузере.',
    };
  }
}

export function saveHistory(items: GenerationHistoryItem[]): void {
  const result = saveHistoryWithResult(items);
  if (!result.ok && result.error) {
    console.warn('KinoFlow Studio:', result.error);
  }
}

export interface HistoryAutoSaveOptions {
  intervalMs?: number;
  saveFn?: (items: GenerationHistoryItem[]) => void;
  setIntervalImpl?: (handler: () => void, timeout: number) => ReturnType<typeof setInterval>;
  clearIntervalImpl?: (id: ReturnType<typeof setInterval>) => void;
  windowTarget?: Pick<Window, 'addEventListener' | 'removeEventListener'> | null;
}

/**
 * Starts periodic autosave of generation history to localStorage (every 30s by default)
 * and flushes immediately on `beforeunload` / `pagehide` to protect against accidental closes.
 * Returns a cleanup function that stops the timer and detaches listeners.
 */
export function startHistoryAutoSave(
  getItems: () => GenerationHistoryItem[],
  options: HistoryAutoSaveOptions = {},
): () => void {
  const intervalMs = options.intervalMs ?? HISTORY_AUTOSAVE_INTERVAL_MS;
  const saveFn = options.saveFn ?? saveHistory;
  const setIntervalImpl =
    options.setIntervalImpl ?? ((fn, ms) => globalThis.setInterval(fn, ms));
  const clearIntervalImpl =
    options.clearIntervalImpl ?? ((id) => globalThis.clearInterval(id));
  const windowTarget =
    options.windowTarget !== undefined
      ? options.windowTarget
      : typeof window !== 'undefined'
        ? window
        : null;

  const flush = () => {
    saveFn(getItems());
  };

  const timerId = setIntervalImpl(flush, intervalMs);

  if (windowTarget) {
    windowTarget.addEventListener('beforeunload', flush);
    windowTarget.addEventListener('pagehide', flush);
  }

  return () => {
    clearIntervalImpl(timerId);
    if (windowTarget) {
      windowTarget.removeEventListener('beforeunload', flush);
      windowTarget.removeEventListener('pagehide', flush);
    }
  };
}

export const DEFAULT_COMFY_INSTANCES_SETTINGS: ComfyInstancesSettings = {
  '1': { gpuIndex: 0, port: 8188 },
  '2': { gpuIndex: 1, port: 8189 },
};

function normalizeSingleInstance(
  raw: unknown,
  fallback: { gpuIndex: number; port: number },
): { gpuIndex: number; port: number } {
  if (!raw || typeof raw !== 'object') {
    return { ...fallback };
  }
  const obj = raw as Record<string, unknown>;
  const gpuIndex =
    typeof obj.gpuIndex === 'number' &&
    Number.isInteger(obj.gpuIndex) &&
    obj.gpuIndex >= 0 &&
    obj.gpuIndex <= 7
      ? obj.gpuIndex
      : fallback.gpuIndex;
  const port =
    typeof obj.port === 'number' &&
    Number.isInteger(obj.port) &&
    obj.port >= 1024 &&
    obj.port <= 65535
      ? obj.port
      : fallback.port;
  return { gpuIndex, port };
}

/** Validates saved GPU index (0–7) and port (1024–65535) for both ComfyUI instances on load. */
export function normalizeComfyInstancesSettings(raw: unknown): ComfyInstancesSettings {
  if (!raw || typeof raw !== 'object') {
    return {
      '1': { ...DEFAULT_COMFY_INSTANCES_SETTINGS['1'] },
      '2': { ...DEFAULT_COMFY_INSTANCES_SETTINGS['2'] },
    };
  }
  const obj = raw as Record<string, unknown>;
  return {
    '1': normalizeSingleInstance(obj['1'], DEFAULT_COMFY_INSTANCES_SETTINGS['1']),
    '2': normalizeSingleInstance(obj['2'], DEFAULT_COMFY_INSTANCES_SETTINGS['2']),
  };
}

export function loadSavedSettings(): Partial<GenerationSettings> | null {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Partial<GenerationSettings>) : null;
  } catch {
    return null;
  }
}

export function saveSettingsWithResult(
  settings: GenerationSettings,
  storage?: Pick<Storage, 'setItem'>,
): StorageWriteResult {
  try {
    // Keep external API keys strictly in memory and never persist them to localStorage.
    const { audioApiKey: _omittedApiKey, ...persistable } = settings;
    const target = storage ?? window.localStorage;
    target.setItem(SETTINGS_KEY, JSON.stringify(persistable));
    return { ok: true };
  } catch (error) {
    const quotaExceeded = isQuotaExceededError(error);
    return {
      ok: false,
      quotaExceeded,
      error: quotaExceeded
        ? 'Недостаточно места в локальном хранилище браузера: настройки не сохранены.'
        : 'Не удалось сохранить настройки в браузере.',
    };
  }
}

export function saveSettings(settings: GenerationSettings): void {
  const result = saveSettingsWithResult(settings);
  if (!result.ok && result.error) {
    console.warn('KinoFlow Studio:', result.error);
  }
}
