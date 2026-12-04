import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

export type Coord = [lon: number, lat: number, ele: number | null, time: number | null];

export interface TrackData {
  name: string;
  createdAt: number;
  coords: Coord[];
  color?: string;
  visible?: boolean;
  source?: 'recorded' | 'imported' | 'planned';
}

export interface WaypointData {
  name: string;
  note?: string;
  lon: number;
  lat: number;
  ele?: number | null;
  createdAt: number;
  color?: string;
  photos?: string[];
  /** category: camp, parking, obstacle, poi, water, fuel, view, other */
  cat?: string;
}

export type Item =
  | { id: string; kind: 'track'; data: TrackData; updatedAt: number; deleted: boolean; dirty: 0 | 1 }
  | { id: string; kind: 'waypoint'; data: WaypointData; updatedAt: number; deleted: boolean; dirty: 0 | 1 };

export interface OfflineRegion {
  id: string;
  name: string;
  bbox: [number, number, number, number];
  maxzoom: number;
  size: number;
  createdAt: number;
  packIds: string[];
  /** set when a whole server region (country) was downloaded */
  serverRegionId?: string;
  /** 'partial' while (or after an interrupted) download */
  status?: 'complete' | 'partial';
}

export interface Pack {
  id: string;
  regionId: string;
  layer: string;
  source?: string;
  /** id of the file on the server (for resuming) */
  serverId?: string;
  bounds: [number, number, number, number];
  maxzoom: number;
  size?: number;
  downloaded?: number;
  complete?: boolean;
  /** v1 packs kept the whole archive in one Blob; v2 packs use the chunks store */
  blob?: Blob;
}

export interface Chunk {
  packId: string;
  idx: number;
  blob: Blob;
}

export interface Photo {
  id: string;
  blob: Blob;
  uploaded: 0 | 1;
}

interface Schema extends DBSchema {
  items: { key: string; value: Item };
  regions: { key: string; value: OfflineRegion };
  packs: { key: string; value: Pack; indexes: { regionId: string } };
  chunks: { key: [string, number]; value: Chunk };
  photos: { key: string; value: Photo };
  meta: { key: string; value: unknown };
}

let dbp: Promise<IDBPDatabase<Schema>> | null = null;

export function idb() {
  if (!dbp) {
    dbp = openDB<Schema>('offroadmap', 2, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          db.createObjectStore('items', { keyPath: 'id' });
          db.createObjectStore('regions', { keyPath: 'id' });
          const packs = db.createObjectStore('packs', { keyPath: 'id' });
          packs.createIndex('regionId', 'regionId');
          db.createObjectStore('photos', { keyPath: 'id' });
          db.createObjectStore('meta');
        }
        if (oldVersion < 2) db.createObjectStore('chunks', { keyPath: ['packId', 'idx'] });
      },
    });
  }
  return dbp;
}

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const v = await (await idb()).get('meta', key);
  return v === undefined ? fallback : (v as T);
}

export async function setMeta(key: string, value: unknown) {
  await (await idb()).put('meta', value, key);
}

/** Wipe user data (on logout / user switch). Offline map regions are kept. */
export async function clearUserData() {
  const db = await idb();
  await db.clear('items');
  await db.clear('photos');
  await db.delete('meta', 'syncRev');
  await db.delete('meta', 'recording');
}

export const uuid = (): string => crypto.randomUUID();
