// نفس صيغة src/lib/crypto.ts: AES-GCM 256 بمفتاح PBKDF2-SHA256 — تُفتح النسخة من لوحة الإدارة بنفس كلمة المرور.
const ITER = 210000;
const { subtle } = globalThis.crypto;
const b64 = (u) => Buffer.from(u).toString('base64');

export async function encryptText(text, password) {
  if (!password || password.length < 8) throw new Error('BACKUP_PASSWORD must be at least 8 characters');
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const base = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const data = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text)));
  return { talloubiBackup: 1, alg: 'AES-GCM', kdf: 'PBKDF2-SHA256', iter: ITER, salt: b64(salt), iv: b64(iv), data: b64(data) };
}
