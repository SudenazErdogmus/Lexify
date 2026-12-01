import RawStorage from '@react-native-async-storage/async-storage';
import { Alert } from 'react-native';

const PREFIX = 'lexify_account_v1:';
const API_URL = 'http://192.168.1.107:8000/api/library/';
const SESSION_KEYS = ['userToken', 'refreshToken', 'username', 'userEmail', 'userFirstName', 'userLastName', 'userLevel'];
const PERSONAL_KEYS = new Set(['savedTexts', 'lexify_text_library_v1', 'isPro', 'ytPremiumConnected', 'lexifyGeneratingExtraSet']);
const VIDEO_PREFIX = 'lexify_universal_video_v1_';
const META = '__library_sync_v1';
type Records = Record<string, string>;
type Meta = { revision: number | null; dirty: boolean };
type Account = { owner: string; prefix: string; version: number };
let sessionVersion = 0;
let queue: Promise<unknown> = Promise.resolve();
let timer: ReturnType<typeof setTimeout> | undefined;
let warnedVersion = -1;

function serial<T>(job: () => Promise<T>): Promise<T> {
  const result = queue.then(job, job);
  queue = result.then(() => undefined, () => undefined);
  return result;
}
function isLibraryKey(key: string) {
  return key === 'savedTexts' || key === 'lexify_text_library_v1' || key.startsWith(VIDEO_PREFIX);
}
function isPersonalKey(key: string) {
  return PERSONAL_KEYS.has(key) || key.startsWith(VIDEO_PREFIX);
}
function decodeBase64Url(value: string) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let output = '', buffer = 0, bits = 0;
  for (const char of value.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '')) {
    const index = alphabet.indexOf(char);
    if (index < 0) throw new Error('Invalid token');
    buffer = (buffer << 6) | index; bits += 6;
    if (bits >= 8) { bits -= 8; output += String.fromCharCode((buffer >> bits) & 255); }
  }
  return output;
}
export function getAccountId(token: string | null): string | null {
  try {
    if (!token || token.split('.').length !== 3) return null;
    const id = String(JSON.parse(decodeBase64Url(token.split('.')[1])).user_id ?? '');
    return /^[1-9][0-9]*$/.test(id) ? id : null;
  } catch { return null; }
}
async function currentAccount(): Promise<Account> {
  const version = sessionVersion;
  const owner = getAccountId(await RawStorage.getItem('userToken'));
  if (!owner || version !== sessionVersion) throw new Error('Oturum bulunamadi.');
  return { owner, prefix: `${PREFIX}${owner}:`, version };
}
async function tokenFor(account: Account): Promise<string> {
  const token = await RawStorage.getItem('userToken');
  if (!token || account.version !== sessionVersion || getAccountId(token) !== account.owner) throw new Error('Oturum degisti.');
  return token;
}
async function readMeta(account: Account): Promise<Meta> {
  const raw = await RawStorage.getItem(account.prefix + META);
  if (!raw) return { revision: null, dirty: false };
  const value = JSON.parse(raw);
  if ((value.revision !== null && (!Number.isSafeInteger(value.revision) || value.revision < 0)) || typeof value.dirty !== 'boolean') throw new Error('Senkronizasyon bilgisi okunamadi.');
  return value;
}
async function writeMeta(account: Account, meta: Meta) {
  await RawStorage.setItem(account.prefix + META, JSON.stringify(meta));
}
async function snapshot(account: Account): Promise<Records> {
  const keys = (await RawStorage.getAllKeys()).filter(key => key.startsWith(account.prefix) && isLibraryKey(key.slice(account.prefix.length)));
  const values = await RawStorage.multiGet(keys);
  const result: Records = {};
  for (const [key, value] of values) if (value !== null) result[key.slice(account.prefix.length)] = value;
  return result;
}
function sameRecords(a: Records, b: Records) {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => a[key] === b[key]);
}
function hasRecords(records: Records) { return Object.keys(records).length > 0; }
async function request(account: Account, method: 'GET' | 'PUT', body?: unknown) {
  const token = await tokenFor(account);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(API_URL, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal });
    if (response.status === 409) throw new Error('Kutuphane baska bir cihazda degisti. Yerel kayitlar korundu; otomatik uzerine yazma engellendi.');
    if (response.status === 413) throw new Error('Kutuphane sunucu boyut sinirini asti. Yerel kayitlar korundu.');
    if (!response.ok) throw new Error(`Kutuphane senkronizasyonu basarisiz (${response.status}).`);
    return await response.json();
  } finally { clearTimeout(timeout); }
}
async function upload(account: Account, local: Records, revision: number) {
  const result = await request(account, 'PUT', { records: local, revision });
  if (!Number.isSafeInteger(result.revision) || result.revision !== revision + 1) throw new Error('Sunucu surumu dogrulanamadi.');
  await writeMeta(account, { revision: result.revision, dirty: false });
}
async function sync(account: Account) {
  await tokenFor(account);
  const local = await snapshot(account);
  const meta = await readMeta(account);
  const server = await request(account, 'GET');
  if (!Number.isSafeInteger(server.revision) || server.revision < 0 || !server.records || typeof server.records !== 'object' || Array.isArray(server.records) || Object.entries(server.records).some(([key, value]) => !isLibraryKey(key) || typeof value !== 'string')) throw new Error('Sunucu kutuphanesi gecersiz.');
  const remote: Records = server.records;
  if (sameRecords(local, remote)) { await writeMeta(account, { revision: server.revision, dirty: false }); return; }
  if (server.revision === 0 && meta.revision === null && hasRecords(local)) { await upload(account, local, 0); return; }
  if (meta.dirty) {
    if (meta.revision !== server.revision) throw new Error('Kutuphane surumleri farkli. Yerel kayitlar korundu; otomatik uzerine yazma engellendi.');
    await upload(account, local, server.revision); return;
  }
  if (meta.revision === null && hasRecords(local)) throw new Error('Cihazda ve sunucuda farkli kutuphaneler var. Iki kopya da korundu.');
  // Only replace a clean local copy, never a pending edit.
  const entries: [string, string][] = Object.entries(remote).map(([key, value]) => [account.prefix + key, value]);
  if (entries.length) await RawStorage.multiSet(entries);
  const obsolete = Object.keys(local).filter(key => !Object.prototype.hasOwnProperty.call(remote, key)).map(key => account.prefix + key);
  if (obsolete.length) await RawStorage.multiRemove(obsolete);
  await writeMeta(account, { revision: server.revision, dirty: false });
}
function warn(account: Account, error: unknown) {
  console.warn('[Lexify library]', error instanceof Error ? error.message : String(error));
  if (account.version === sessionVersion && warnedVersion !== account.version) {
    warnedVersion = account.version;
    Alert.alert('Kutuphane senkronizasyonu', 'Kayitlar cihazda korunuyor. Sunucuya aktarim tamamlanamadi. Internet baglantisini kontrol et; tekrar giriste veya cikista yeniden denenecek.');
  }
}
function schedule(account: Account) {
  if (timer !== undefined) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = undefined;
    void serial(() => sync(account)).catch(error => warn(account, error));
  }, 1000);
}
export async function syncAccountLibrary(): Promise<void> {
  const account = await currentAccount();
  await serial(() => sync(account));
}
export async function clearAccountSession(): Promise<void> {
  // No deletion of personal records, including pending sync data.
  sessionVersion += 1;
  if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
  await serial(() => RawStorage.multiRemove(SESSION_KEYS));
}
export function createAccountStorage() {
  const accountPromise = currentAccount().catch(() => null);
  async function accountFor(): Promise<Account> {
    const account = await accountPromise;
    if (!account) throw new Error('Oturum bulunamadi.');
    await tokenFor(account); return account;
  }
  function map(account: Account, key: string) {
    if (isPersonalKey(key)) return account.prefix + key;
    if (SESSION_KEYS.includes(key)) return key;
    throw new Error(`Tanimsiz depolama anahtari: ${key}`);
  }
  async function write(entries: readonly (readonly [string, string])[]) {
    return serial(async () => {
      const account = await accountFor();
      const mapped: [string, string][] = entries.map(([key, value]) => {
        if (key === 'userToken' && getAccountId(value) !== account.owner) throw new Error('Baska hesaba ait oturum.');
        return [map(account, key), value];
      });
      const library = entries.some(([key]) => isLibraryKey(key));
      if (library) {
        const meta = await readMeta(account);
        mapped.push([account.prefix + META, JSON.stringify({ ...meta, dirty: true })]);
      }
      await RawStorage.multiSet(mapped);
      if (library) schedule(account);
    });
  }
  async function remove(keys: readonly string[]) {
    return serial(async () => {
      const account = await accountFor();
      const mapped = keys.map(key => map(account, key));
      const library = keys.some(isLibraryKey);
      if (library) { const meta = await readMeta(account); await writeMeta(account, { ...meta, dirty: true }); }
      await RawStorage.multiRemove(mapped);
      if (library) schedule(account);
    });
  }
  return {
    async getItem(key: string): Promise<string | null> {
      return serial(async () => RawStorage.getItem(map(await accountFor(), key)));
    },
    async setItem(key: string, value: string): Promise<void> { await write([[key, value]]); },
    async removeItem(key: string): Promise<void> { await remove([key]); },
    async multiGet(keys: readonly string[]): Promise<[string, string | null][]> {
      return serial(async () => {
        const account = await accountFor();
        const mapped = keys.map(key => map(account, key));
        const data = new Map(await RawStorage.multiGet(mapped));
        return keys.map((key, index) => [key, data.get(mapped[index]) ?? null]);
      });
    },
    async multiSet(entries: readonly (readonly [string, string])[]): Promise<void> { await write(entries); },
    async multiRemove(keys: readonly string[]): Promise<void> { await remove(keys); },
    async getAllKeys(): Promise<string[]> {
      return serial(async () => {
        const account = await accountFor();
        return (await RawStorage.getAllKeys()).filter(key => key.startsWith(account.prefix) && isPersonalKey(key.slice(account.prefix.length))).map(key => key.slice(account.prefix.length));
      });
    },
  };
}
