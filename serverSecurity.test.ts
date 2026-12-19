import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_CHARACTER_COUNT,
  MAX_PROMPT_LENGTH,
  createIpRateLimiter,
  parseAllowedComfyRoots,
  validateComfyDir,
  validateEnhancePromptBody,
  validateModelIds,
} from './serverSecurity.ts';

test('validateEnhancePromptBody accepts valid input and clamps character weight & lengths', () => {
  const result = validateEnhancePromptBody({
    prompt: '  Девушка идёт по набережной на закате  ',
    model: 'Wan 2.2',
    durationSec: 500,
    characters: [
      { name: '  Анна  ', weight: 5 },
      { name: '', weight: 0.8 },
    ],
    cameraMovement: 'Slow zoom in',
  });

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.prompt, 'Девушка идёт по набережной на закате');
  assert.equal(result.value.durationSec, 120);
  assert.deepEqual(result.value.characters, [{ name: 'Анна', weight: 2 }]);
});

test('validateEnhancePromptBody rejects empty, oversized prompts, and excess characters', () => {
  assert.equal(validateEnhancePromptBody({}).ok, false);
  assert.equal(validateEnhancePromptBody({ prompt: '   ' }).ok, false);
  assert.equal(validateEnhancePromptBody({ prompt: 'a'.repeat(MAX_PROMPT_LENGTH + 1) }).ok, false);
  assert.equal(
    validateEnhancePromptBody({
      prompt: 'ok',
      characters: Array.from({ length: MAX_CHARACTER_COUNT + 1 }, (_, i) => ({ name: `C${i}` })),
    }).ok,
    false,
  );
  assert.equal(validateEnhancePromptBody([]).ok, false);
});

test('validateComfyDir blocks traversal, control chars, and system roots', () => {
  assert.equal(validateComfyDir('').ok, false);
  assert.equal(validateComfyDir('/home/user/ComfyUI\0evil').ok, false);
  assert.equal(validateComfyDir('/home/user/ComfyUI/../../etc').ok, false);
  assert.equal(validateComfyDir('/etc', { platform: 'linux' }).ok, false);
  assert.equal(validateComfyDir('/', { platform: 'linux' }).ok, false);
  assert.equal(validateComfyDir('C:\\Windows\\System32').ok, false);
  assert.equal(validateComfyDir('C:\\').ok, false);

  const okLinux = validateComfyDir('/home/user/ComfyUI', { platform: 'linux' });
  assert.equal(okLinux.ok, true);
  const okWin = validateComfyDir('C:\\ComfyUI_windows_portable\\ComfyUI');
  assert.equal(okWin.ok, true);
});

test('validateComfyDir enforces ALLOWED_COMFY_ROOTS with strict boundary check', () => {
  const allowedRoots = parseAllowedComfyRoots('/srv/models, /home/alex/comfy');
  assert.deepEqual(allowedRoots, ['/srv/models', '/home/alex/comfy']);

  assert.equal(
    validateComfyDir('/srv/models/ComfyUI', { allowedRoots, platform: 'linux' }).ok,
    true,
  );
  assert.equal(
    validateComfyDir('/srv/models-evil/ComfyUI', { allowedRoots, platform: 'linux' }).ok,
    false,
  );
  assert.equal(
    validateComfyDir('/opt/other/ComfyUI', { allowedRoots, platform: 'linux' }).ok,
    false,
  );
});

test('validateModelIds allows known IDs and rejects unknown or non-array values', () => {
  const known = new Set(['wan22-t2v-high-fp8', 'wan-21-vae']);
  assert.deepEqual(validateModelIds(undefined, known), { ok: true, value: undefined });
  assert.deepEqual(validateModelIds(['wan-21-vae', 'wan-21-vae'], known), {
    ok: true,
    value: ['wan-21-vae'],
  });
  assert.equal(validateModelIds(['unknown-model'], known).ok, false);
  assert.equal(validateModelIds('wan-21-vae', known).ok, false);
});

test('createIpRateLimiter enforces sliding window limits and resets after expiry', () => {
  const limiter = createIpRateLimiter({ maxRequests: 2, windowMs: 10_000, maxBuckets: 3 });

  assert.equal(limiter.check('1.1.1.1', 1000).allowed, true);
  assert.equal(limiter.check('1.1.1.1', 2000).allowed, true);

  const blocked = limiter.check('1.1.1.1', 3000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);

  assert.equal(limiter.check('2.2.2.2', 3000).allowed, true);
  assert.equal(limiter.check('1.1.1.1', 12_000).allowed, true);
});
