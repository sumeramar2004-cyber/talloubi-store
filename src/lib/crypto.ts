/**
 * تشفير النسخ الاحتياطية بكلمة مرور: AES-GCM 256 بمفتاح مشتق PBKDF2-SHA256.
 * نفس الصيغة يستخدمها النسخ التلقائي (scripts/backup.mjs) فيمكن استعادة أي نسخة من لوحة الإدارة.
 */
export interface EncryptedFile { talloubiBackup: 1; alg: 'AES-GCM'; kdf: 'PBKDF2-SHA256'; iter: number; salt: string; iv: string; data: string }

const ITER = 210000;
const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function key(password: string, salt: Uint8Array, iter: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function encryptText(text: string, password: string): Promise<EncryptedFile> {
  if (password.length < 8) throw new Error('كلمة مرور النسخة الاحتياطية يجب أن تكون 8 أحرف على الأقل');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await key(password, salt, ITER);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, k, new TextEncoder().encode(text)));
  return { talloubiBackup: 1, alg: 'AES-GCM', kdf: 'PBKDF2-SHA256', iter: ITER, salt: b64(salt), iv: b64(iv), data: b64(data) };
}

export async function decryptText(f: EncryptedFile, password: string): Promise<string> {
  try {
    const k = await key(password, unb64(f.salt), f.iter);
    const out = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(f.iv) as BufferSource }, k, unb64(f.data) as BufferSource);
    return new TextDecoder().decode(out);
  } catch { throw new Error('كلمة المرور غير صحيحة أو الملف تالف'); }
}

export function isEncrypted(x: unknown): x is EncryptedFile {
  return !!x && typeof x === 'object' && (x as EncryptedFile).talloubiBackup === 1;
}
