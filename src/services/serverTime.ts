import { doc, getDocFromServer, serverTimestamp, setDoc, Timestamp } from 'firebase/firestore';
import { firestore, isFirebaseConfigured } from './firebase';
import { COLLECTIONS } from './firestore';

interface ServerClockState {
  isSynced: boolean;
  syncedServerEpochMs: number;
  syncedAtMonotonicMs: number;
  lastSyncedAt: number | null;
}

function getMonotonicMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

let clockState: ServerClockState = {
  isSynced: false,
  syncedServerEpochMs: 0,
  syncedAtMonotonicMs: 0,
  lastSyncedAt: null,
};

/**
 * Calibrates trusted server time directly against Cloud Firestore's `serverTimestamp()`.
 * Uses `performance.now()` monotonic elapsed time afterwards so client system clock tampering
 * cannot shift the calibrated server time during an active session.
 */
export async function syncTrustedServerTime(uid: string): Promise<{
  isSynced: boolean;
  serverNowMs: number;
}> {
  if (!isFirebaseConfigured || !firestore || !uid) {
    return { isSynced: clockState.isSynced, serverNowMs: getTrustedServerNowMs() };
  }

  try {
    const syncRef = doc(firestore, COLLECTIONS.MEMBER_CLOCK_SYNC, uid);
    await setDoc(syncRef, { serverTime: serverTimestamp() });
    const snap = await getDocFromServer(syncRef);
    const data = snap.data();
    const ts = data?.serverTime as Timestamp | undefined;

    if (ts && typeof ts.toMillis === 'function') {
      const serverMs = ts.toMillis();
      clockState = {
        isSynced: true,
        syncedServerEpochMs: serverMs,
        syncedAtMonotonicMs: getMonotonicMs(),
        lastSyncedAt: Date.now(),
      };
      return { isSynced: true, serverNowMs: serverMs };
    }
  } catch (err) {
    console.warn('[ServerTime] Failed to calibrate Firestore server clock (offline or restricted):', err);
  }

  return { isSynced: clockState.isSynced, serverNowMs: getTrustedServerNowMs() };
}

export function getTrustedServerNowMs(): number {
  if (clockState.isSynced) {
    const elapsed = Math.max(0, getMonotonicMs() - clockState.syncedAtMonotonicMs);
    return Math.round(clockState.syncedServerEpochMs + elapsed);
  }
  return Date.now();
}

export function isServerTimeSynced(): boolean {
  return clockState.isSynced;
}

export function resetServerTimeCalibration(): void {
  clockState = {
    isSynced: false,
    syncedServerEpochMs: 0,
    syncedAtMonotonicMs: 0,
    lastSyncedAt: null,
  };
}
