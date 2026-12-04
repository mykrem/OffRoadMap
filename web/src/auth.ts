import { startAuthentication, startRegistration, browserSupportsWebAuthn } from '@simplewebauthn/browser';
import { api, type User } from './api';

export { browserSupportsWebAuthn };

function deviceName() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  if (/Mac OS X/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows';
  if (/Linux/.test(ua)) return 'Linux';
  return 'Device';
}

export async function registerPasskey(body: { username?: string; token?: string }) {
  const optionsJSON = await api('/api/auth/register/options', { body });
  const response = await startRegistration({ optionsJSON });
  return api<{ ok: true; user: User }>('/api/auth/register/verify', { body: { response, deviceName: deviceName() } });
}

export async function loginWithPasskey() {
  const optionsJSON = await api('/api/auth/login/options', { body: {} });
  const response = await startAuthentication({ optionsJSON });
  return api<{ ok: true; user: User }>('/api/auth/login/verify', { body: { response } });
}

export const logout = () => api('/api/auth/logout', { body: {} });

const USER_KEY = 'ormUser';
export function cachedUser(): User | null {
  try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch { return null; }
}
export function setCachedUser(u: User | null) {
  if (u) localStorage.setItem(USER_KEY, JSON.stringify(u));
  else localStorage.removeItem(USER_KEY);
}

/** Human-readable message for API / WebAuthn errors. */
export function errorText(err: unknown): string {
  const e = err as { code?: string; name?: string; message?: string };
  const map: Record<string, string> = {
    username_taken: 'Ez a felhasználónév foglalt. / Username taken.',
    invalid_username: '2–32 karakter: betű, szám, szóköz, _ . - / 2–32 chars: letters, digits, space, _ . -',
    invalid_link: 'Érvénytelen vagy lejárt link. / Invalid or expired link.',
    registration_closed: 'Regisztráció csak meghívóval. / Invitation required.',
    unknown_passkey: 'Ismeretlen passkey ezen a szerveren. / Unknown passkey.',
    verification_failed: 'A passkey ellenőrzése sikertelen. / Passkey verification failed.',
    challenge_expired: 'Lejárt a kérés, próbáld újra. / Request expired, try again.',
    NotAllowedError: 'Megszakítva vagy időtúllépés. / Cancelled or timed out.',
  };
  return map[e.code || ''] || map[e.name || ''] || e.message || String(err);
}
