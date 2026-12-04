/**
 * Live location sharing with groups.
 * While sharing is on in at least one group, the phone sends its position every ~15 s
 * and fetches the positions of the other sharing members every ~10 s.
 */
import { api } from './api';
import { createStore, members, position, type MemberPosition } from './uistate';

export interface GroupMember { id: string; username: string; sharing: boolean }
export interface Group { id: string; name: string; code: string; isOwner: boolean; sharing: boolean; members: GroupMember[] }

export const groups = createStore<Group[]>([]);

let watchId: number | null = null;
let sendTimer: number | undefined;
let pollTimer: number | undefined;
let lastSent = 0;

const sharingAny = () => groups.get().some((g) => g.sharing);

export async function refreshGroups() {
  try {
    groups.set(await api<Group[]>('/api/groups'));
  } catch { /* offline */ }
  update();
}

export async function createGroup(name: string) {
  const g = await api<Group>('/api/groups', { body: { name } });
  await refreshGroups();
  return g;
}

export async function joinGroup(code: string) {
  const g = await api<Group>('/api/groups/join', { body: { code } });
  await refreshGroups();
  return g;
}

export async function leaveGroup(id: string) {
  await api(`/api/groups/${id}/leave`, { method: 'POST', body: {} });
  await refreshGroups();
}

export async function rotateCode(id: string) {
  await api(`/api/groups/${id}/code`, { method: 'POST', body: {} });
  await refreshGroups();
}

export async function removeMember(groupId: string, userId: string) {
  await api(`/api/groups/${groupId}/members/${userId}`, { method: 'DELETE' });
  await refreshGroups();
}

export async function setSharing(id: string, on: boolean) {
  await api(`/api/groups/${id}/sharing`, { method: 'PUT', body: { on } });
  await refreshGroups();
  if (on) sendNow(true);
}

export function joinLink(code: string) {
  return `${location.origin}/#/join/${code}`;
}

async function sendNow(force = false) {
  const p = position.get();
  if (!p || (!force && Date.now() - lastSent < 12_000)) return;
  lastSent = Date.now();
  try {
    await api('/api/position', {
      body: {
        lat: p.coords.latitude, lon: p.coords.longitude,
        heading: p.coords.heading ?? null, speed: p.coords.speed ?? null, accuracy: p.coords.accuracy,
      },
    });
  } catch { /* offline: next time */ }
}

async function poll() {
  try {
    members.set(await api<MemberPosition[]>('/api/groups/positions'));
  } catch { /* offline */ }
}

function update() {
  const on = sharingAny() && document.visibilityState === 'visible';
  if (on && watchId == null && navigator.geolocation) {
    watchId = navigator.geolocation.watchPosition(
      (p) => { position.set(p); sendNow(); },
      () => {},
      { enableHighAccuracy: true, maximumAge: 10_000 },
    );
    sendTimer = window.setInterval(() => sendNow(), 15_000);
    pollTimer = window.setInterval(poll, 10_000);
    poll();
  } else if (!on && watchId != null) {
    navigator.geolocation.clearWatch(watchId);
    watchId = null;
    clearInterval(sendTimer);
    clearInterval(pollTimer);
    if (!sharingAny()) members.set([]);
  }
}

document.addEventListener('visibilitychange', update);
