import { describe, expect, it } from 'vitest';
import { decryptText, encryptText, isEncrypted } from './crypto';
// @ts-expect-error — سكربت Node بدون أنواع
import { encryptText as nodeEncrypt } from '../../scripts/backup-crypto.mjs';

describe('تشفير النسخ الاحتياطية', () => {
  it('يشفّر ويفك بنفس كلمة المرور', async () => {
    const f = await encryptText('{"a":1,"نص":"طلوبي"}', 'password-123');
    expect(isEncrypted(f)).toBe(true);
    expect(f.data).not.toContain('طلوبي');
    expect(await decryptText(f, 'password-123')).toBe('{"a":1,"نص":"طلوبي"}');
  });
  it('يرفض كلمة مرور خاطئة', async () => {
    const f = await encryptText('secret', 'password-123');
    await expect(decryptText(f, 'wrong-pass')).rejects.toThrow();
  });
  it('يرفض كلمة مرور قصيرة', async () => {
    await expect(encryptText('x', 'short')).rejects.toThrow();
  });
  it('ملف النسخ التلقائي (Node) يُفتح في لوحة الإدارة', async () => {
    const f = await nodeEncrypt('{"talloubi":"backup"}', 'auto-backup-pass');
    expect(await decryptText(f, 'auto-backup-pass')).toBe('{"talloubi":"backup"}');
  });
});
