import path from 'node:path';
import type { CharacterHint, EnhancePromptBody } from './serverPromptHelper.ts';

export const MAX_PROMPT_LENGTH = 4000;
export const MAX_CHARACTER_COUNT = 10;
export const MAX_CHARACTER_NAME_LENGTH = 120;
export const MAX_SHORT_FIELD_LENGTH = 300;
export const MAX_MODEL_IDS_PER_REQUEST = 50;

export interface ValidationResult<T> {
  ok: true;
  value: T;
}

export interface ValidationFailure {
  ok: false;
  error: string;
}

export type ValidateOutcome<T> = ValidationResult<T> | ValidationFailure;

function clampOptionalString(raw: unknown, maxLen: number): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

/**
 * Validates and normalizes request body for POST /api/enhance-prompt.
 */
export function validateEnhancePromptBody(rawBody: unknown): ValidateOutcome<EnhancePromptBody> {
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return { ok: false, error: 'Некорректное тело запроса.' };
  }

  const body = rawBody as Record<string, unknown>;
  const rawPrompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';

  if (!rawPrompt) {
    return { ok: false, error: 'Введите описание сцены перед улучшением промпта.' };
  }

  if (rawPrompt.length > MAX_PROMPT_LENGTH) {
    return {
      ok: false,
      error: `Описание сцены слишком длинное (максимум ${MAX_PROMPT_LENGTH} символов).`,
    };
  }

  let characters: CharacterHint[] | undefined;
  if (body.characters !== undefined) {
    if (!Array.isArray(body.characters)) {
      return { ok: false, error: 'Поле characters должно быть массивом.' };
    }
    if (body.characters.length > MAX_CHARACTER_COUNT) {
      return {
        ok: false,
        error: `Слишком много персонажей (максимум ${MAX_CHARACTER_COUNT}).`,
      };
    }
    characters = body.characters
      .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
      .map((entry) => {
        const name =
          typeof entry.name === 'string' ? entry.name.trim().slice(0, MAX_CHARACTER_NAME_LENGTH) : '';
        const rawWeight = typeof entry.weight === 'number' && Number.isFinite(entry.weight) ? entry.weight : 0.8;
        const weight = Math.min(2, Math.max(0, rawWeight));
        return { name, weight };
      })
      .filter((entry) => entry.name.length > 0);
  }

  const durationSec =
    typeof body.durationSec === 'number' && Number.isFinite(body.durationSec)
      ? Math.min(120, Math.max(1, body.durationSec))
      : undefined;

  return {
    ok: true,
    value: {
      prompt: rawPrompt,
      model: clampOptionalString(body.model, 80),
      characters,
      durationSec,
      resolution: clampOptionalString(body.resolution, 40),
      cameraMovement: clampOptionalString(body.cameraMovement, MAX_SHORT_FIELD_LENGTH),
      lightingPreset: clampOptionalString(body.lightingPreset, MAX_SHORT_FIELD_LENGTH),
      shootingStyleLabel: clampOptionalString(body.shootingStyleLabel, 120),
      shootingStyleCue: clampOptionalString(body.shootingStyleCue, MAX_SHORT_FIELD_LENGTH),
    },
  };
}

const DISALLOWED_POSIX_SYSTEM_ROOTS = [
  '/',
  '/bin',
  '/boot',
  '/dev',
  '/etc',
  '/lib',
  '/lib64',
  '/proc',
  '/root',
  '/run',
  '/sbin',
  '/sys',
  '/usr',
  '/var',
];

const WINDOWS_SYSTEM_ROOT_REGEX =
  /^[a-z]:\\(windows|program files|program files \(x86\)|programdata|system volume information|\$recycle\.bin)(\\|$)/i;

const WINDOWS_DRIVE_ROOT_REGEX = /^[a-z]:\\?$/i;

function isWithinDirectory(candidatePath: string, baseDir: string, useWin32: boolean): boolean {
  const pathApi = useWin32 ? path.win32 : path.posix;
  const resolvedCandidate = pathApi.resolve(candidatePath);
  const resolvedBase = pathApi.resolve(baseDir);

  const normalizedCandidate = useWin32 ? resolvedCandidate.toLowerCase() : resolvedCandidate;
  const normalizedBase = useWin32 ? resolvedBase.toLowerCase() : resolvedBase;

  if (normalizedCandidate === normalizedBase) return true;
  const sep = normalizedBase.endsWith(pathApi.sep) ? '' : pathApi.sep;
  return normalizedCandidate.startsWith(`${normalizedBase}${sep}`);
}

export interface ValidateComfyDirOptions {
  allowedRoots?: string[];
  platform?: NodeJS.Platform;
}

/**
 * Parses comma-separated ALLOWED_COMFY_ROOTS env variable into trimmed root directories.
 */
export function parseAllowedComfyRoots(rawEnv?: string): string[] {
  if (!rawEnv || typeof rawEnv !== 'string') return [];
  return rawEnv
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * Validates a user-supplied ComfyUI directory path before filesystem access.
 * - Rejects empty values, null bytes, and control characters.
 * - Rejects parent-directory traversal segments (`..`) that attempt to escape intended roots.
 * - Blocks sensitive OS root directories.
 * - When `allowedRoots` is configured, strictly enforces `path.sep` boundary containment.
 */
export function validateComfyDir(
  rawDir: unknown,
  options: ValidateComfyDirOptions = {},
): ValidateOutcome<string> {
  if (typeof rawDir !== 'string') {
    return { ok: false, error: 'Укажите путь к папке ComfyUI.' };
  }

  const trimmed = rawDir.trim();
  if (!trimmed) {
    return { ok: false, error: 'Укажите путь к папке ComfyUI.' };
  }

  if (/[\0-\x1f\x7f]/.test(trimmed)) {
    return { ok: false, error: 'Путь к папке ComfyUI содержит недопустимые символы.' };
  }

  const isWindowsDrivePath = /^[a-z]:[\\/]/i.test(trimmed);
  const isWin32 = options.platform === 'win32' || isWindowsDrivePath;
  const pathApi = isWin32 ? path.win32 : path.posix;

  // Reject explicit traversal segments (`..`) outright for clarity and safety.
  const segments = trimmed.split(/[\\/]+/);
  if (segments.includes('..')) {
    return { ok: false, error: 'Путь к папке ComfyUI не должен содержать переходы «..».' };
  }

  const resolved = pathApi.resolve(trimmed);

  // Check against optional explicit allowlist first.
  const allowedRoots = (options.allowedRoots ?? []).map((r) => r.trim()).filter(Boolean);
  if (allowedRoots.length > 0) {
    const insideAllowed = allowedRoots.some((root) => isWithinDirectory(resolved, root, isWin32));
    if (!insideAllowed) {
      return {
        ok: false,
        error: 'Указанная папка ComfyUI находится вне разрешённых директорий (ALLOWED_COMFY_ROOTS).',
      };
    }
  }

  // Block OS root and system directories even when allowlist is not configured.
  if (isWin32) {
    if (WINDOWS_DRIVE_ROOT_REGEX.test(resolved) || WINDOWS_SYSTEM_ROOT_REGEX.test(resolved)) {
      return { ok: false, error: 'Нельзя использовать системную директорию в качестве папки ComfyUI.' };
    }
  } else {
    const normalized = resolved.replace(/\/+$/, '') || '/';
    const isBlockedSystemDir = DISALLOWED_POSIX_SYSTEM_ROOTS.some((sysRoot) => {
      if (sysRoot === '/') return normalized === '/';
      return normalized === sysRoot || normalized.startsWith(`${sysRoot}/`);
    });
    if (isBlockedSystemDir) {
      return { ok: false, error: 'Нельзя использовать системную директорию в качестве папки ComfyUI.' };
    }
  }

  return { ok: true, value: resolved };
}

/**
 * Validates optional list of model IDs against the static catalog.
 */
export function validateModelIds(
  rawModelIds: unknown,
  knownIds: ReadonlySet<string>,
): ValidateOutcome<string[] | undefined> {
  if (rawModelIds === undefined) {
    return { ok: true, value: undefined };
  }
  if (!Array.isArray(rawModelIds)) {
    return { ok: false, error: 'Поле modelIds должно быть массивом строк.' };
  }
  if (rawModelIds.length > MAX_MODEL_IDS_PER_REQUEST) {
    return {
      ok: false,
      error: `Слишком много моделей в одном запросе (максимум ${MAX_MODEL_IDS_PER_REQUEST}).`,
    };
  }
  const filtered: string[] = [];
  for (const id of rawModelIds) {
    if (typeof id !== 'string' || !knownIds.has(id)) {
      return { ok: false, error: 'Запрошен неизвестный идентификатор модели.' };
    }
    if (!filtered.includes(id)) {
      filtered.push(id);
    }
  }
  return { ok: true, value: filtered };
}

export interface RateLimitCheckResult {
  allowed: boolean;
  retryAfterSec: number;
}

export interface IpRateLimiter {
  check(clientKey: string, nowMs?: number): RateLimitCheckResult;
  size(): number;
}

/**
 * Lightweight in-memory sliding-window rate limiter with bounded bucket eviction.
 */
export function createIpRateLimiter(options: {
  maxRequests: number;
  windowMs: number;
  maxBuckets?: number;
}): IpRateLimiter {
  const { maxRequests, windowMs, maxBuckets = 1000 } = options;
  const buckets = new Map<string, number[]>();

  function pruneExpired(nowMs: number): void {
    const cutoff = nowMs - windowMs;
    for (const [key, timestamps] of buckets) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        buckets.delete(key);
      } else {
        buckets.set(key, fresh);
      }
    }
  }

  return {
    check(clientKey: string, nowMs = Date.now()): RateLimitCheckResult {
      const key = clientKey || 'unknown';
      const cutoff = nowMs - windowMs;

      if (buckets.size >= maxBuckets) {
        pruneExpired(nowMs);
        if (buckets.size >= maxBuckets) {
          const oldestKey = buckets.keys().next().value;
          if (oldestKey !== undefined) {
            buckets.delete(oldestKey);
          }
        }
      }

      const existing = buckets.get(key) ?? [];
      const fresh = existing.filter((ts) => ts > cutoff);

      if (fresh.length >= maxRequests) {
        buckets.set(key, fresh);
        const oldestActive = fresh[0] ?? nowMs;
        const retryAfterMs = Math.max(1000, windowMs - (nowMs - oldestActive));
        return {
          allowed: false,
          retryAfterSec: Math.ceil(retryAfterMs / 1000),
        };
      }

      fresh.push(nowMs);
      buckets.set(key, fresh);
      return { allowed: true, retryAfterSec: 0 };
    },
    size(): number {
      return buckets.size;
    },
  };
}
