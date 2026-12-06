import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { firestore, isFirebaseConfigured } from './firebase';
import { db } from '../db';
import { COLLECTIONS } from './firestore';
import { DEFAULT_SETTINGS } from '../db/seedData';
import { getDhakaMonthString } from '../utils/mealDeadline';

export interface ResetPlanItem {
  target: string;
  scope: 'Cloud Firestore' | 'Local IndexedDB';
  action: 'DELETE_ALL_DOCS' | 'RESET_TO_EMPTY' | 'CLEAR_TABLE' | 'RESET_COUNTER' | 'PRESERVE';
  description: string;
}

export const FRESH_START_RESET_PLAN: ResetPlanItem[] = [
  {
    target: 'members/*',
    scope: 'Cloud Firestore',
    action: 'DELETE_ALL_DOCS',
    description: 'Removes all old member profiles from Cloud Firestore (no nested subcollections).',
  },
  {
    target: 'mealEntries/*',
    scope: 'Cloud Firestore',
    action: 'DELETE_ALL_DOCS',
    description: 'Removes all old daily meal entries.',
  },
  {
    target: 'expenses/*',
    scope: 'Cloud Firestore',
    action: 'DELETE_ALL_DOCS',
    description: 'Removes all old market & utility expense records.',
  },
  {
    target: 'deposits/*',
    scope: 'Cloud Firestore',
    action: 'DELETE_ALL_DOCS',
    description: 'Removes all old member deposit records.',
  },
  {
    target: 'managers/*',
    scope: 'Cloud Firestore',
    action: 'DELETE_ALL_DOCS',
    description: 'Removes all old manager assignment periods & tenures.',
  },
  {
    target: 'dailyClosures/*',
    scope: 'Cloud Firestore',
    action: 'DELETE_ALL_DOCS',
    description: 'Removes all old FULL_OFF / FULL_ON daily closure markers.',
  },
  {
    target: 'public_portal/{monthId} & public_portal/meta',
    scope: 'Cloud Firestore',
    action: 'RESET_TO_EMPTY',
    description: 'Deletes old monthly Public Portal snapshots and resets public_portal/meta (currentManager: null, availableMonths: []).',
  },
  {
    target: 'appMetadata/migration',
    scope: 'Cloud Firestore',
    action: 'DELETE_ALL_DOCS',
    description: 'Clears obsolete legacy migration marker and records freshStart metadata.',
  },
  {
    target: 'members, mealEntries, expenses, deposits, managers, dailyClosures',
    scope: 'Local IndexedDB',
    action: 'CLEAR_TABLE',
    description: 'Clears all local Dexie operational tables so old records do not reappear.',
  },
  {
    target: 'sync_outbox, sync_receipts, conflicts, manager_corrections',
    scope: 'Local IndexedDB',
    action: 'CLEAR_TABLE',
    description: 'Clears pending outbox mutations, idempotency receipts, and conflicts so old operations cannot recreate deleted records.',
  },
  {
    target: 'sequence_counters (member_id)',
    scope: 'Local IndexedDB',
    action: 'RESET_COUNTER',
    description: 'Resets member_id allocation counter to 0 for clean MEM-001 numbering.',
  },
  {
    target: 'Admin Auth, categories/*, settings/app_settings, firestore.rules, Firebase config',
    scope: 'Cloud Firestore',
    action: 'PRESERVE',
    description: 'Preserved intact without modification.',
  },
];

export const RESET_CONFIRMATION_PHRASE = 'RESET OPERATIONAL DATA';
export const FRESH_START_APPLIED_STORAGE_KEY = 'dms_fresh_start_applied_at';

export interface FreshStartResetOptions {
  backupVerified: boolean;
  confirmationPhrase: string;
  includeCloud: boolean;
  adminUid?: string;
}

export interface FreshStartResetResult {
  localCleared: boolean;
  cloudDeletedCounts: Record<string, number>;
  resetAt: number;
}

async function deleteAllCollectionDocsInBatches(collectionName: string): Promise<number> {
  if (!firestore) return 0;
  const colRef = collection(firestore, collectionName);
  const snapshot = await getDocs(colRef);
  if (snapshot.empty) return 0;

  const docs = snapshot.docs;
  const BATCH_SIZE = 400;
  let deleted = 0;

  for (let i = 0; i < docs.length; i += BATCH_SIZE) {
    const chunk = docs.slice(i, i + BATCH_SIZE);
    const batch = writeBatch(firestore);
    for (const d of chunk) {
      batch.delete(d.ref);
    }
    await batch.commit();
    deleted += chunk.length;
  }

  return deleted;
}

/**
 * Safely clears local Dexie operational tables and stale synchronization state
 * while preserving system settings, categories, and database schema.
 */
export async function resetLocalOperationalDatabase(appliedResetAt?: number): Promise<void> {
  const now = appliedResetAt || Date.now();
  const currentMonth = getDhakaMonthString(now);

  await db.transaction(
    'rw',
    [
      db.members,
      db.mealEntries,
      db.expenses,
      db.deposits,
      db.managers,
      db.dailyClosures,
      db.sync_outbox,
      db.sync_receipts,
      db.conflicts,
      db.manager_corrections,
      db.sequence_counters,
      db.settings,
    ],
    async () => {
      await db.members.clear();
      await db.mealEntries.clear();
      await db.expenses.clear();
      await db.deposits.clear();
      await db.managers.clear();
      await db.dailyClosures.clear();

      // Clear all obsolete outbox ops, receipts, conflicts, and manager corrections
      await db.sync_outbox.clear();
      await db.sync_receipts.clear();
      await db.conflicts.clear();
      await db.manager_corrections.clear();

      // Reset durable sequence counter cleanly for fresh start
      await db.sequence_counters.put({
        id: 'member_id',
        lastValue: 0,
        updatedAt: now,
      });

      const currentSettings = (await db.settings.get('app_settings')) || DEFAULT_SETTINGS;
      await db.settings.put({
        ...currentSettings,
        id: 'app_settings',
        selectedMonth: currentMonth,
        lastBackupDate: currentSettings.lastBackupDate || null,
      });
    }
  );

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(FRESH_START_APPLIED_STORAGE_KEY, String(now));
    } catch {
      // Ignore storage restriction
    }
  }
}

/**
 * Executes the Admin-approved Fresh Start Operational Reset across Local IndexedDB
 * and (when requested & authorized) Cloud Firestore.
 */
export async function executeFreshStartReset(
  options: FreshStartResetOptions
): Promise<FreshStartResetResult> {
  if (!options.backupVerified) {
    throw new Error('BACKUP_REQUIRED: Please verify that a separate backup/export exists before resetting operational data.');
  }
  if (options.confirmationPhrase.trim() !== RESET_CONFIRMATION_PHRASE) {
    throw new Error(`CONFIRMATION_MISMATCH: Type "${RESET_CONFIRMATION_PHRASE}" exactly to proceed.`);
  }

  const now = Date.now();
  const cloudDeletedCounts: Record<string, number> = {};

  // 1. Reset Cloud Firestore operational data first (if requested and configured)
  if (options.includeCloud && isFirebaseConfigured && firestore) {
    if (!options.adminUid) {
      throw new Error('ADMIN_AUTH_REQUIRED: Must be signed in as Admin to reset Cloud Firestore.');
    }

    const operationalCollections = [
      COLLECTIONS.MEMBERS,
      COLLECTIONS.MEAL_ENTRIES,
      COLLECTIONS.EXPENSES,
      COLLECTIONS.DEPOSITS,
      COLLECTIONS.MANAGERS,
      COLLECTIONS.DAILY_CLOSURES,
    ];

    for (const colName of operationalCollections) {
      cloudDeletedCounts[colName] = await deleteAllCollectionDocsInBatches(colName);
    }

    // Reset Public Portal monthly docs & meta cleanly
    const publicPortalSnap = await getDocs(collection(firestore, COLLECTIONS.PUBLIC_PORTAL));
    let publicDeleted = 0;
    if (!publicPortalSnap.empty) {
      const BATCH_SIZE = 400;
      for (let i = 0; i < publicPortalSnap.docs.length; i += BATCH_SIZE) {
        const chunk = publicPortalSnap.docs.slice(i, i + BATCH_SIZE);
        const batch = writeBatch(firestore);
        for (const d of chunk) {
          if (d.id !== 'meta') {
            batch.delete(d.ref);
            publicDeleted++;
          }
        }
        await batch.commit();
      }
    }
    cloudDeletedCounts[COLLECTIONS.PUBLIC_PORTAL] = publicDeleted;

    const existingSettings = await db.settings.get('app_settings');
    const cleanMonth = getDhakaMonthString(now);
    await setDoc(doc(firestore, COLLECTIONS.PUBLIC_PORTAL, 'meta'), {
      messName: existingSettings?.messName || DEFAULT_SETTINGS.messName,
      institutionName: existingSettings?.institutionName || DEFAULT_SETTINGS.institutionName,
      hallName: existingSettings?.hallName || DEFAULT_SETTINGS.hallName,
      currencySymbol: existingSettings?.currencySymbol || DEFAULT_SETTINGS.currencySymbol,
      activeMonth: cleanMonth,
      availableMonths: [],
      lastPublishedAt: now,
      currentManager: null,
      availableManagers: [],
      managerContact: existingSettings?.managerContact ?? DEFAULT_SETTINGS.managerContact ?? '01792468805',
      announcement: '',
      announcementUpdatedAt: null,
    });

    // Clear obsolete migration doc & record freshStart audit stamp
    await deleteDoc(doc(firestore, COLLECTIONS.APP_METADATA, 'migration')).catch(() => {});
    await setDoc(
      doc(firestore, COLLECTIONS.APP_METADATA, 'freshStart'),
      {
        resetAt: now,
        resetBy: options.adminUid,
        version: 1,
      },
      { merge: true }
    );
  }

  // 2. Always reset local IndexedDB + Outbox + Receipts + Conflicts + Sequence Counters
  await resetLocalOperationalDatabase(now);

  return {
    localCleared: true,
    cloudDeletedCounts,
    resetAt: now,
  };
}
