import React, { createContext, useContext, useEffect, useState, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  onSnapshot,
  query,
  orderBy,
  where,
  Unsubscribe,
} from 'firebase/firestore';
import { firestore, isFirebaseConfigured } from '../services/firebase';
import { useAuth } from './AuthContext';
import { db } from '../db';
import {
  Member,
  MealEntry,
  MealStatus,
  Expense,
  Deposit,
  Category,
  SystemSettings,
  ManagerPeriod,
  DailyMealClosure,
} from '../types';
import { getTrustedServerNowMs, syncTrustedServerTime } from '../services/serverTime';
import { isMealLockedForMember } from '../utils/mealDeadline';
import { DEFAULT_SETTINGS, DEFAULT_CATEGORIES } from '../db/seedData';
import {
  COLLECTIONS,
  SyncState,
} from '../services/firestore';
import { DataMutationGateway } from '../services/dataGateway';
import { outboxFlusher, SyncDiagnostics } from '../services/outboxFlusher';
import { safeInboundSync } from '../services/inboundSync';
import { syncAdminMemberEditToAccount } from '../services/memberAccounts';
import {
  FRESH_START_APPLIED_STORAGE_KEY,
  resetLocalOperationalDatabase,
} from '../services/freshStartReset';
import {
  sanitizeAndBuildPublicData,
  publishMonthToPublicPortal,
  publishPublicPortalMeta,
  getPublicPortalUrl,
  buildPublicCurrentManagerSummary,
  buildPublicAllManagersSummary,
} from '../services/publicPortal';

export interface DataContextType {
  // Realtime Collections
  members: Member[];
  mealEntries: MealEntry[];
  expenses: Expense[];
  deposits: Deposit[];
  categories: Category[];
  managers: ManagerPeriod[];
  dailyClosures: DailyMealClosure[];
  settings: SystemSettings;

  // Selected Month
  selectedMonth: string;
  setSelectedMonth: (month: string) => Promise<void>;

  // Sync state
  syncState: SyncState;
  syncDiagnostics: SyncDiagnostics | null;
  syncError: string | null;
  pendingWritesCount: number;
  lastSyncedAt: Date | null;
  isCloudConnected: boolean;
  retryFailedSyncs: () => Promise<number>;

  // Mutation methods
  createMember: (memberData: Omit<Member, 'id'> | Member) => Promise<Member>;
  saveMember: (member: Member) => Promise<void>;
  deleteMember: (id: string) => Promise<void>;
  saveMealEntry: (entry: MealEntry) => Promise<void>;
  saveOwnMemberMealEntry: (date: string, status: MealStatus) => Promise<void>;
  saveMealEntriesBulk: (entries: MealEntry[]) => Promise<void>;
  saveExpense: (expense: Expense) => Promise<void>;
  deleteExpense: (id: string) => Promise<void>;
  saveDeposit: (deposit: Deposit) => Promise<void>;
  deleteDeposit: (id: string) => Promise<void>;
  saveCategory: (category: Category) => Promise<void>;
  saveManager: (manager: ManagerPeriod) => Promise<void>;
  deleteManager: (id: string) => Promise<void>;
  saveDailyClosure: (closure: DailyMealClosure) => Promise<void>;
  deleteDailyClosure: (date: string) => Promise<void>;
  updateSettings: (newSettings: Partial<SystemSettings>) => Promise<void>;

  // Global search & UI state
  globalSearch: string;
  setGlobalSearch: (q: string) => void;
  activeQuickModal: 'meal' | 'expense' | 'deposit' | 'member' | null;
  setActiveQuickModal: (modal: 'meal' | 'expense' | 'deposit' | 'member' | null) => void;
  isPinLocked: boolean;
  unlockWithPin: (pin: string) => boolean;
  lockApp: () => void;

  // Public Member Portal
  isPublicSyncing: boolean;
  lastPublicSyncedAt: Date | null;
  publicPortalUrl: string;
  syncPublicPortal: (monthToSync?: string) => Promise<boolean>;
  syncAllPublicPortalMonths: () => Promise<number>;
}

const DataContext = createContext<DataContextType | undefined>(undefined);

const getCurrentYearMonth = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

export const DataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isAdmin, isApprovedMember, memberAccount } = useAuth();
  const isCloudActive = Boolean(isFirebaseConfigured && user && isAdmin && firestore);
  const memberIdForSession = isApprovedMember ? memberAccount?.memberId || null : null;
  const isMemberCloudActive = Boolean(
    isFirebaseConfigured && user && !isAdmin && isApprovedMember && memberIdForSession && firestore
  );
  const isAnyCloudSyncActive = isCloudActive || isMemberCloudActive;

  // Fallback Dexie queries (exclude soft-deleted tombstones from active operational state)
  const dexieMembers = useLiveQuery(() => db.members.filter((m) => !m._isDeleted).toArray(), []) || [];
  const dexieMealEntries = useLiveQuery(() => db.mealEntries.filter((m) => !m._isDeleted).toArray(), []) || [];
  const dexieExpenses = useLiveQuery(() => db.expenses.filter((e) => !e._isDeleted).toArray(), []) || [];
  const dexieDeposits = useLiveQuery(() => db.deposits.filter((d) => !d._isDeleted).toArray(), []) || [];
  const dexieCategories = useLiveQuery(() => db.categories.filter((c) => !c._isDeleted).toArray(), []) || [];
  const dexieManagers = useLiveQuery(() => db.managers.orderBy('startDate').filter((m) => !m._isDeleted).toArray(), []) || [];
  const dexieClosures = useLiveQuery(() => db.dailyClosures.filter((c) => !c._isDeleted).toArray(), []) || [];
  const dexieSettings = useLiveQuery(() => db.settings.get('app_settings'), []) || DEFAULT_SETTINGS;

  // Cloud State
  const [cloudMembers, setCloudMembers] = useState<Member[] | null>(null);
  const [cloudMealEntries, setCloudMealEntries] = useState<MealEntry[] | null>(null);
  const [cloudExpenses, setCloudExpenses] = useState<Expense[] | null>(null);
  const [cloudDeposits, setCloudDeposits] = useState<Deposit[] | null>(null);
  const [cloudCategories, setCloudCategories] = useState<Category[] | null>(null);
  const [cloudManagers, setCloudManagers] = useState<ManagerPeriod[] | null>(null);
  const [cloudClosures, setCloudClosures] = useState<DailyMealClosure[] | null>(null);
  const [cloudSettings, setCloudSettings] = useState<SystemSettings | null>(null);

  // Sync Diagnostics
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
  const [hasPendingWrites, setHasPendingWrites] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncDiagnostics, setSyncDiagnostics] = useState<SyncDiagnostics | null>(null);

  // UI state
  const [selectedMonth, setSelectedMonthState] = useState<string>(() => getCurrentYearMonth());
  const [isPinLocked, setIsPinLocked] = useState<boolean>(false);
  const [globalSearch, setGlobalSearch] = useState<string>('');
  const [activeQuickModal, setActiveQuickModal] = useState<'meal' | 'expense' | 'deposit' | 'member' | null>(null);

  // Network listener
  const [isFreshStartReady, setIsFreshStartReady] = useState<boolean>(false);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Set up Firestore realtime listeners when Cloud is active
  useEffect(() => {
    if (!isCloudActive || !firestore) {
      setIsFreshStartReady(false);
      setHasPendingWrites(false);
      if (!isAnyCloudSyncActive) {
        setSyncError(null);
      }
      setCloudMembers(null);
      setCloudMealEntries(null);
      setCloudExpenses(null);
      setCloudDeposits(null);
      setCloudCategories(null);
      setCloudManagers(null);
      setCloudClosures(null);
      setCloudSettings(null);
      return;
    }

    let cancelled = false;
    const unsubscribers: Unsubscribe[] = [];
    let pendingAny = false;
    setSyncError(null);

    const checkPending = (snapshotMetadata: { hasPendingWrites: boolean }) => {
      if (snapshotMetadata.hasPendingWrites) {
        pendingAny = true;
        setHasPendingWrites(true);
      } else {
        setHasPendingWrites(false);
        setSyncError(null);
        setLastSyncedAt(new Date());
      }
    };

    const applyFreshStartEpochIfNeeded = async (remoteResetAt: unknown) => {
      if (typeof remoteResetAt !== 'number' || remoteResetAt <= 0) return;
      let localAppliedAt = 0;
      if (typeof window !== 'undefined' && window.localStorage) {
        localAppliedAt = Number(window.localStorage.getItem(FRESH_START_APPLIED_STORAGE_KEY) || '0') || 0;
      }
      if (remoteResetAt > localAppliedAt) {
        console.log('[DataContext] Detected new Fresh Start Reset epoch; clearing stale local IndexedDB & outbox...');
        await resetLocalOperationalDatabase(remoteResetAt);
      }
    };

    const startAdminSync = async () => {
      try {
        const freshStartRef = doc(firestore!, COLLECTIONS.APP_METADATA, 'freshStart');
        try {
          const snap = await getDocFromServer(freshStartRef).catch(() => getDoc(freshStartRef));
          if (snap.exists()) {
            await applyFreshStartEpochIfNeeded(snap.data()?.resetAt);
          }
        } catch {
          // Offline fallback: proceed safely with cached local state
        }

        if (cancelled) return;
        setIsFreshStartReady(true);

        // Watch freshStart metadata so other open Admin tabs reset immediately too
        unsubscribers.push(
          onSnapshot(
            freshStartRef,
            (snapshot) => {
              if (snapshot.exists()) {
                applyFreshStartEpochIfNeeded(snapshot.data()?.resetAt).catch((err) =>
                  console.error('[DataContext] FreshStart watcher error:', err)
                );
              }
            },
            () => {}
          )
        );

        // 1. Members
      const qMembers = query(collection(firestore, COLLECTIONS.MEMBERS));
      unsubscribers.push(
        onSnapshot(
          qMembers,
          { includeMetadataChanges: true },
          (snapshot) => {
            checkPending(snapshot.metadata);
            const list: Member[] = [];
            snapshot.forEach((d) => list.push(d.data() as Member));
            setCloudMembers(list);
            // Safe Inbound Sync to Dexie
            if (list.length > 0) {
              safeInboundSync(db.members, COLLECTIONS.MEMBERS, list, (m) => m.id).catch((err) =>
                console.error('[DataContext] Inbound sync error for members:', err)
              );
            }
          },
          (err) => setSyncError(err.message)
        )
      );

      // 2. Meal Entries
      const qMeals = query(collection(firestore, COLLECTIONS.MEAL_ENTRIES));
      unsubscribers.push(
        onSnapshot(
          qMeals,
          { includeMetadataChanges: true },
          (snapshot) => {
            checkPending(snapshot.metadata);
            const list: MealEntry[] = [];
            snapshot.forEach((d) => list.push(d.data() as MealEntry));
            setCloudMealEntries(list);
            if (list.length > 0) {
              safeInboundSync(db.mealEntries, COLLECTIONS.MEAL_ENTRIES, list, (m) => m.id).catch((err) =>
                console.error('[DataContext] Inbound sync error for meal entries:', err)
              );
            }
          },
          (err) => setSyncError(err.message)
        )
      );

      // 3. Expenses
      const qExpenses = query(collection(firestore, COLLECTIONS.EXPENSES));
      unsubscribers.push(
        onSnapshot(
          qExpenses,
          { includeMetadataChanges: true },
          (snapshot) => {
            checkPending(snapshot.metadata);
            const list: Expense[] = [];
            snapshot.forEach((d) => list.push(d.data() as Expense));
            setCloudExpenses(list);
            if (list.length > 0) {
              safeInboundSync(db.expenses, COLLECTIONS.EXPENSES, list, (e) => e.id).catch((err) =>
                console.error('[DataContext] Inbound sync error for expenses:', err)
              );
            }
          },
          (err) => setSyncError(err.message)
        )
      );

      // 4. Deposits
      const qDeposits = query(collection(firestore, COLLECTIONS.DEPOSITS));
      unsubscribers.push(
        onSnapshot(
          qDeposits,
          { includeMetadataChanges: true },
          (snapshot) => {
            checkPending(snapshot.metadata);
            const list: Deposit[] = [];
            snapshot.forEach((d) => list.push(d.data() as Deposit));
            setCloudDeposits(list);
            if (list.length > 0) {
              safeInboundSync(db.deposits, COLLECTIONS.DEPOSITS, list, (d) => d.id).catch((err) =>
                console.error('[DataContext] Inbound sync error for deposits:', err)
              );
            }
          },
          (err) => setSyncError(err.message)
        )
      );

      // 5. Managers
      const qManagers = query(collection(firestore, COLLECTIONS.MANAGERS), orderBy('startDate', 'asc'));
      unsubscribers.push(
        onSnapshot(
          qManagers,
          { includeMetadataChanges: true },
          (snapshot) => {
            checkPending(snapshot.metadata);
            const list: ManagerPeriod[] = [];
            snapshot.forEach((d) => list.push(d.data() as ManagerPeriod));
            setCloudManagers(list);
            if (list.length > 0) {
              safeInboundSync(db.managers, COLLECTIONS.MANAGERS, list, (m) => m.id).catch((err) =>
                console.error('[DataContext] Inbound sync error for managers:', err)
              );
            }
          },
          (err) => setSyncError(err.message)
        )
      );

      // 6. Closures
      const qClosures = query(collection(firestore, COLLECTIONS.DAILY_CLOSURES));
      unsubscribers.push(
        onSnapshot(
          qClosures,
          { includeMetadataChanges: true },
          (snapshot) => {
            checkPending(snapshot.metadata);
            const list: DailyMealClosure[] = [];
            snapshot.forEach((d) => list.push(d.data() as DailyMealClosure));
            setCloudClosures(list);
            if (list.length > 0) {
              safeInboundSync(db.dailyClosures, COLLECTIONS.DAILY_CLOSURES, list, (c) => c.date).catch((err) =>
                console.error('[DataContext] Inbound sync error for closures:', err)
              );
            }
          },
          (err) => setSyncError(err.message)
        )
      );

      // 7. Categories
      const qCategories = query(collection(firestore, COLLECTIONS.CATEGORIES));
      unsubscribers.push(
        onSnapshot(
          qCategories,
          { includeMetadataChanges: true },
          (snapshot) => {
            checkPending(snapshot.metadata);
            const list: Category[] = [];
            snapshot.forEach((d) => list.push(d.data() as Category));
            setCloudCategories(list);
            if (list.length > 0) {
              safeInboundSync(db.categories, COLLECTIONS.CATEGORIES, list, (c) => c.id).catch((err) =>
                console.error('[DataContext] Inbound sync error for categories:', err)
              );
            }
          },
          (err) => setSyncError(err.message)
        )
      );

      // 8. Settings
      const settingsDocRef = doc(firestore, COLLECTIONS.SETTINGS, 'app_settings');
      unsubscribers.push(
        onSnapshot(
          settingsDocRef,
          { includeMetadataChanges: true },
          (snapshot) => {
            checkPending(snapshot.metadata);
            if (snapshot.exists()) {
              const data = snapshot.data() as SystemSettings;
              setCloudSettings(data);
              safeInboundSync(db.settings, COLLECTIONS.SETTINGS, [data], () => 'app_settings').catch((err) =>
                console.error('[DataContext] Inbound sync error for settings:', err)
              );
            }
          },
          (err) => setSyncError(err.message)
        )
      );
    } catch (e: any) {
      console.warn('[DataContext] Listener setup error:', e);
      setSyncError(e.message);
      setIsFreshStartReady(true);
    }
    };

    startAdminSync();

    return () => {
      cancelled = true;
      setIsFreshStartReady(false);
      setSyncError(null);
      setHasPendingWrites(false);
      unsubscribers.forEach((unsub) => unsub());
    };
  }, [isCloudActive]);

  // Scoped Firestore realtime listeners for Approved Verified Member (own data + closures only)
  useEffect(() => {
    if (!isMemberCloudActive || !firestore || !memberIdForSession) {
      setHasPendingWrites(false);
      if (!isAnyCloudSyncActive) {
        setSyncError(null);
      }
      return;
    }

    setSyncError(null);
    const unsubscribers: Unsubscribe[] = [];
    const checkMemberPending = (snapshotMetadata: { hasPendingWrites: boolean }) => {
      if (snapshotMetadata.hasPendingWrites) {
        setHasPendingWrites(true);
      } else {
        setHasPendingWrites(false);
        setSyncError(null);
        setLastSyncedAt(new Date());
      }
    };

    try {
      // 1. Own Member profile document
      const ownMemberRef = doc(firestore, COLLECTIONS.MEMBERS, memberIdForSession);
      unsubscribers.push(
        onSnapshot(
          ownMemberRef,
          { includeMetadataChanges: true },
          (snapshot) => {
            checkMemberPending(snapshot.metadata);
            if (snapshot.exists()) {
              const memberDoc = snapshot.data() as Member;
              safeInboundSync(db.members, COLLECTIONS.MEMBERS, [memberDoc], (m) => m.id).catch((err) =>
                console.error('[DataContext] Member inbound sync error:', err)
              );
            }
          },
          (err) => setSyncError(err.message)
        )
      );

      // 2. Own Meal Entries only
      const qOwnMeals = query(
        collection(firestore, COLLECTIONS.MEAL_ENTRIES),
        where('memberId', '==', memberIdForSession)
      );
      unsubscribers.push(
        onSnapshot(
          qOwnMeals,
          { includeMetadataChanges: true },
          (snapshot) => {
            checkMemberPending(snapshot.metadata);
            const list: MealEntry[] = [];
            snapshot.forEach((d) => list.push(d.data() as MealEntry));
            if (list.length > 0) {
              safeInboundSync(db.mealEntries, COLLECTIONS.MEAL_ENTRIES, list, (m) => m.id).catch((err) =>
                console.error('[DataContext] Member meals inbound sync error:', err)
              );
            }
          },
          (err) => setSyncError(err.message)
        )
      );

      // 3. Daily Closures (read-only notice for FULL_OFF mess holidays)
      const qClosures = query(collection(firestore, COLLECTIONS.DAILY_CLOSURES));
      unsubscribers.push(
        onSnapshot(
          qClosures,
          { includeMetadataChanges: true },
          (snapshot) => {
            const list: DailyMealClosure[] = [];
            snapshot.forEach((d) => list.push(d.data() as DailyMealClosure));
            if (list.length > 0) {
              safeInboundSync(db.dailyClosures, COLLECTIONS.DAILY_CLOSURES, list, (c) => c.date).catch((err) =>
                console.error('[DataContext] Closures inbound sync error:', err)
              );
            }
          },
          (err) => console.warn('[DataContext] Member closure listener error:', err)
        )
      );
    } catch (e: any) {
      console.warn('[DataContext] Member listener setup error:', e);
    }

    return () => {
      setSyncError(null);
      setHasPendingWrites(false);
      unsubscribers.forEach((unsub) => unsub());
    };
  }, [isMemberCloudActive, memberIdForSession]);

  // Start Outbox Flusher lifecycle when Admin (after freshStart guard) or Approved Member cloud sync is active
  useEffect(() => {
    if (!isAnyCloudSyncActive || (isCloudActive && !isFreshStartReady)) {
      outboxFlusher.stopPeriodicSync();
      return;
    }

    outboxFlusher.startPeriodicSync();
    const unsubscribeFlusher = outboxFlusher.subscribe((diag) => {
      setSyncDiagnostics(diag);
      if (diag.lastFlushedAt) {
        setLastSyncedAt(new Date(diag.lastFlushedAt));
      }
    });

    return () => {
      unsubscribeFlusher();
      outboxFlusher.stopPeriodicSync();
    };
  }, [isAnyCloudSyncActive, isCloudActive, isFreshStartReady]);

  // Determine Effective Data Sources: Local-First (Dexie is always authoritative local operational storage)
  const members = dexieMembers;
  const mealEntries = dexieMealEntries;
  const expenses = dexieExpenses;
  const deposits = dexieDeposits;
  const categories = dexieCategories;
  const managers = dexieManagers;
  const dailyClosures = dexieClosures;
  const settings: SystemSettings = dexieSettings;

  // Sync state calculation based on Outbox and Diagnostics
  const syncState: SyncState = useMemo(() => {
    if (!isAnyCloudSyncActive) return 'LOCAL_ONLY';
    if (!isOnline) return 'OFFLINE_WORKING';
    if (syncDiagnostics?.conflictsCount && syncDiagnostics.conflictsCount > 0) return 'SYNC_CONFLICT';
    if (syncDiagnostics?.quarantinedCount && syncDiagnostics.quarantinedCount > 0) return 'SYNC_CONFLICT';
    if (syncDiagnostics?.status === 'syncing' || hasPendingWrites) return 'ONLINE_SYNCING';
    if (syncDiagnostics?.exhaustedCount && syncDiagnostics.exhaustedCount > 0) return 'SYNC_ERROR';
    if (syncDiagnostics?.status === 'error' || syncError) return 'SYNC_ERROR';
    return 'ONLINE_SYNCED';
  }, [isAnyCloudSyncActive, isOnline, syncDiagnostics, hasPendingWrites, syncError]);

  const pendingWritesCount = useMemo(() => {
    return (
      (syncDiagnostics?.pendingCount || 0) +
      (syncDiagnostics?.leasedCount || 0) +
      (syncDiagnostics?.exhaustedCount || 0)
    );
  }, [syncDiagnostics]);

  const retryFailedSyncs = async (): Promise<number> => {
    setSyncError(null);
    return await outboxFlusher.retryAllFailed(true);
  };

  // Selected Month Synchronization
  useEffect(() => {
    if (settings.selectedMonth && settings.selectedMonth !== selectedMonth) {
      setSelectedMonthState(settings.selectedMonth);
    }
  }, [settings.selectedMonth]);

  const setSelectedMonth = async (month: string) => {
    setSelectedMonthState(month);
    await updateSettings({ selectedMonth: month });
  };

  // ---------------------------------------------------------------------------
  // Mutations (Local-First Gateway + Outbox Synchronization)
  // All mutations atomically commit to Dexie + Outbox, then trigger sync
  // ---------------------------------------------------------------------------

  const createMember = async (memberData: Omit<Member, 'id'> | Member): Promise<Member> => {
    const { entity } = await DataMutationGateway.createMember(memberData);
    if (isCloudActive) {
      outboxFlusher.triggerSync();
    }
    return entity;
  };

  const saveMember = async (member: Member) => {
    const { entity } = await DataMutationGateway.saveMember(member);
    if (isCloudActive) {
      await syncAdminMemberEditToAccount(entity);
      outboxFlusher.triggerSync();
    }
  };

  const deleteMember = async (id: string) => {
    const { entity } = await DataMutationGateway.deleteMember(id);
    if (isCloudActive) {
      await syncAdminMemberEditToAccount(entity, { deleted: true });
      outboxFlusher.triggerSync();
    }
  };

  const saveMealEntry = async (entry: MealEntry) => {
    await DataMutationGateway.saveMealEntry(entry);
    if (isCloudActive) {
      outboxFlusher.triggerSync();
    }
  };

  const saveOwnMemberMealEntry = async (date: string, status: MealStatus) => {
    if (!user || !isApprovedMember || !memberAccount?.memberId) {
      throw new Error('Unauthorized: Only approved, verified members can update their own meals.');
    }

    if (navigator.onLine) {
      await syncTrustedServerTime(user.uid);
    }

    const trustedNowMs = getTrustedServerNowMs();
    if (isMealLockedForMember(date, trustedNowMs)) {
      throw new Error('Meal selection for this date is locked (10:00 PM Bangladesh Time previous-night deadline passed).');
    }

    const memberId = memberAccount.memberId;
    const entryId = `${memberId}_${date}`;
    const count = status === 'ON' ? 1 : status === 'Double' ? 2 : 0;
    const entry: MealEntry = {
      id: entryId,
      memberId,
      date,
      month: date.substring(0, 7),
      type: status,
      count,
      updatedAt: Date.now(),
    };

    const prevLocal = await db.mealEntries.get(entryId);
    const { operation } = await DataMutationGateway.saveMealEntry(entry);

    if (isMemberCloudActive && navigator.onLine) {
      await outboxFlusher.triggerSync();
      const latestOp = await db.sync_outbox.get(operation.opId);

      if (latestOp?.status === 'failed_exhausted') {
        if (latestOp.error?.startsWith('permission-denied')) {
          // Roll back unaccepted local write so UI does not diverge from Firestore
          await db.transaction('rw', [db.mealEntries, db.sync_outbox], async () => {
            if (prevLocal) {
              await db.mealEntries.put(prevLocal);
            } else {
              await db.mealEntries.delete(entryId);
            }
            await db.sync_outbox.delete(operation.opId);
          });
          throw new Error(
            'Cloud rejected this meal update (deadline passed or Firestore rules not updated).'
          );
        }
        throw new Error(
          `Saved locally, but cloud sync failed: ${latestOp.error || 'Network error'}`
        );
      }

      if (latestOp?.status === 'quarantined') {
        throw new Error(
          'Version conflict detected with server. Please refresh the page and try again.'
        );
      }
    }
  };

  const saveMealEntriesBulk = async (entries: MealEntry[]) => {
    await DataMutationGateway.saveMealEntriesBulk(entries);
    if (isCloudActive) {
      outboxFlusher.triggerSync();
    }
  };

  const saveExpense = async (expense: Expense) => {
    await DataMutationGateway.saveExpense(expense);
    if (isCloudActive) {
      outboxFlusher.triggerSync();
    }
  };

  const deleteExpense = async (id: string) => {
    await DataMutationGateway.deleteExpense(id);
    if (isCloudActive) {
      outboxFlusher.triggerSync();
    }
  };

  const saveDeposit = async (deposit: Deposit) => {
    await DataMutationGateway.saveDeposit(deposit);
    if (isCloudActive) {
      outboxFlusher.triggerSync();
    }
  };

  const deleteDeposit = async (id: string) => {
    await DataMutationGateway.deleteDeposit(id);
    if (isCloudActive) {
      outboxFlusher.triggerSync();
    }
  };

  const saveCategory = async (category: Category) => {
    await DataMutationGateway.saveCategory(category);
    if (isCloudActive) {
      outboxFlusher.triggerSync();
    }
  };

  const saveManager = async (manager: ManagerPeriod) => {
    await DataMutationGateway.saveManager(manager);
    if (isCloudActive) {
      outboxFlusher.triggerSync();
    }
  };

  const deleteManager = async (id: string) => {
    await DataMutationGateway.deleteManager(id);
    if (isCloudActive) {
      outboxFlusher.triggerSync();
    }
  };

  const saveDailyClosure = async (closure: DailyMealClosure) => {
    await DataMutationGateway.saveDailyClosure(closure);
    if (isCloudActive) {
      outboxFlusher.triggerSync();
    }
  };

  const deleteDailyClosure = async (date: string) => {
    await DataMutationGateway.deleteDailyClosure(date);
    if (isCloudActive) {
      outboxFlusher.triggerSync();
    }
  };

  const updateSettings = async (newSettings: Partial<SystemSettings>) => {
    await DataMutationGateway.updateSettings(newSettings);
    if (isCloudActive) {
      outboxFlusher.triggerSync();
    }
  };

  const unlockWithPin = (enteredPin: string): boolean => {
    if (!settings.pinLockEnabled) {
      setIsPinLocked(false);
      return true;
    }
    if (enteredPin === settings.pinCode) {
      setIsPinLocked(false);
      return true;
    }
    return false;
  };

  const lockApp = () => {
    if (settings.pinLockEnabled) {
      setIsPinLocked(true);
    }
  };

  // ---------------------------------------------------------------------------
  // Public Member Portal Synchronization (Sanitized, Read-Only, No Private Data)
  // ---------------------------------------------------------------------------
  const [isPublicSyncing, setIsPublicSyncing] = useState<boolean>(false);
  const [lastPublicSyncedAt, setLastPublicSyncedAt] = useState<Date | null>(null);
  const publicPortalUrl = useMemo(() => getPublicPortalUrl(), []);

  const syncPublicPortal = async (monthToSync?: string): Promise<boolean> => {
    if (!isCloudActive) {
      console.warn('Cannot sync public portal: Cloud is not active or user is not Admin.');
      return false;
    }
    const targetMonth = monthToSync || selectedMonth;
    setIsPublicSyncing(true);

    try {
      // 1. Build sanitized public data (strictly strips deposits, balances, phone numbers, notes)
      const publicData = sanitizeAndBuildPublicData(
        targetMonth,
        members,
        mealEntries,
        expenses,
        dailyClosures,
        settings,
        managers
      );

      // 2. Publish to public_portal/{month}
      await publishMonthToPublicPortal(publicData);

      // 3. Collect distinct months available
      const allMonthsSet = new Set<string>();
      allMonthsSet.add(targetMonth);
      for (const m of mealEntries) if (m.month) allMonthsSet.add(m.month);
      for (const e of expenses) if (e.month) allMonthsSet.add(e.month);
      const availableMonths = Array.from(allMonthsSet).sort().reverse();

      // 4. Compute single authoritative public Manager Assignment Period Summary & All Managers
      const currentManagerSummary = buildPublicCurrentManagerSummary(
        dexieManagers,
        dexieMealEntries,
        dexieExpenses,
        dexieClosures,
        settings.managerFeePerMeal || 5
      );
      const availableManagers = buildPublicAllManagersSummary(
        dexieManagers,
        dexieMealEntries,
        dexieExpenses,
        dexieClosures,
        settings.managerFeePerMeal || 5
      );

      // 5. Publish public_portal/meta (Single source of truth for manager summary)
      await publishPublicPortalMeta({
        messName: settings.messName || 'DINING MANAGEMENT SYSTEM',
        institutionName: settings.institutionName || '',
        hallName: settings.hallName || '',
        currencySymbol: settings.currencySymbol || '৳',
        activeMonth: targetMonth,
        availableMonths,
        lastPublishedAt: Date.now(),
        currentManager: currentManagerSummary,
        availableManagers,
        managerContact: settings.managerContact ?? '01792468805',
        announcement: settings.announcement || '',
        announcementUpdatedAt: settings.announcementUpdatedAt || null,
      });

      setLastPublicSyncedAt(new Date());
      return true;
    } catch (err) {
      console.error('Failed to synchronize public portal:', err);
      throw err;
    } finally {
      setIsPublicSyncing(false);
    }
  };

  const syncAllPublicPortalMonths = async (): Promise<number> => {
    if (!isCloudActive) {
      console.warn('Cannot sync public portal: Cloud is not active or user is not Admin.');
      return 0;
    }
    setIsPublicSyncing(true);
    let count = 0;

    try {
      const allMonthsSet = new Set<string>();
      allMonthsSet.add(selectedMonth);
      for (const m of mealEntries) if (m.month) allMonthsSet.add(m.month);
      for (const e of expenses) if (e.month) allMonthsSet.add(e.month);
      const monthsList = Array.from(allMonthsSet);

      for (const m of monthsList) {
        const publicData = sanitizeAndBuildPublicData(
          m,
          members,
          mealEntries,
          expenses,
          dailyClosures,
          settings,
          managers
        );
        await publishMonthToPublicPortal(publicData);
        count++;
      }

      // Compute authoritative managers from Dexie (excluding soft-deleted tombstones)
      const dexieManagers = await db.managers.filter((m) => !m._isDeleted).toArray();
      const dexieMealEntries = await db.mealEntries.filter((m) => !m._isDeleted).toArray();
      const dexieExpenses = await db.expenses.filter((e) => !e._isDeleted).toArray();
      const dexieClosures = await db.dailyClosures.filter((c) => !c._isDeleted).toArray();

      const currentManagerSummary = buildPublicCurrentManagerSummary(
        dexieManagers,
        dexieMealEntries,
        dexieExpenses,
        dexieClosures,
        settings.managerFeePerMeal || 5
      );
      const availableManagers = buildPublicAllManagersSummary(
        dexieManagers,
        dexieMealEntries,
        dexieExpenses,
        dexieClosures,
        settings.managerFeePerMeal || 5
      );

      await publishPublicPortalMeta({
        messName: settings.messName || 'DINING MANAGEMENT SYSTEM',
        institutionName: settings.institutionName || '',
        hallName: settings.hallName || '',
        currencySymbol: settings.currencySymbol || '৳',
        activeMonth: selectedMonth,
        availableMonths: monthsList.sort().reverse(),
        lastPublishedAt: Date.now(),
        currentManager: currentManagerSummary,
        availableManagers,
        managerContact: settings.managerContact ?? '01792468805',
        announcement: settings.announcement || '',
        announcementUpdatedAt: settings.announcementUpdatedAt || null,
      });

      setLastPublicSyncedAt(new Date());
      return count;
    } catch (err) {
      console.error('Failed to publish all public portal months:', err);
      throw err;
    } finally {
      setIsPublicSyncing(false);
    }
  };

  const publicSyncDataSignature = useMemo(() => {
    const memberSig = members.map((m) => `${m.id}:${m._version ?? 0}:${m.status}`).join(',');
    const mealSig = mealEntries.map((m) => `${m.id}:${m._version ?? 0}:${m.count}`).join(',');
    const expenseSig = expenses.map((e) => `${e.id}:${e._version ?? 0}:${e.amount}`).join(',');
    const closureSig = dailyClosures.map((c) => `${c.date}:${c._version ?? 0}:${c.status}`).join(',');
    return `${memberSig}#${mealSig}#${expenseSig}#${closureSig}`;
  }, [members, mealEntries, expenses, dailyClosures]);

  // Debounced auto-publish to Public Portal when dining data or managers change
  useEffect(() => {
    if (!isCloudActive || !isFreshStartReady) return;
    if (members.length === 0 && mealEntries.length === 0 && expenses.length === 0) return;

    const timer = setTimeout(() => {
      syncPublicPortal(selectedMonth).catch(() => {});
    }, 2500);

    return () => clearTimeout(timer);
  }, [
    isCloudActive,
    isFreshStartReady,
    selectedMonth,
    publicSyncDataSignature,
    managers,
    settings.managerFeePerMeal,
    settings.messName,
    settings.managerContact,
    settings.announcement,
    settings.announcementUpdatedAt,
  ]);

  return (
    <DataContext.Provider
      value={{
        members,
        mealEntries,
        expenses,
        deposits,
        categories,
        managers,
        dailyClosures,
        settings,
        selectedMonth,
        setSelectedMonth,
        syncState,
        syncDiagnostics,
        syncError,
        pendingWritesCount,
        lastSyncedAt,
        isCloudConnected: isAnyCloudSyncActive,
        retryFailedSyncs,
        createMember,
        saveMember,
        deleteMember,
        saveMealEntry,
        saveOwnMemberMealEntry,
        saveMealEntriesBulk,
        saveExpense,
        deleteExpense,
        saveDeposit,
        deleteDeposit,
        saveCategory,
        saveManager,
        deleteManager,
        saveDailyClosure,
        deleteDailyClosure,
        updateSettings,
        globalSearch,
        setGlobalSearch,
        activeQuickModal,
        setActiveQuickModal,
        isPinLocked,
        unlockWithPin,
        lockApp,
        isPublicSyncing,
        lastPublicSyncedAt,
        publicPortalUrl,
        syncPublicPortal,
        syncAllPublicPortalMonths,
      }}
    >
      {children}
    </DataContext.Provider>
  );
};

export const useData = () => {
  const context = useContext(DataContext);
  if (!context) {
    throw new Error('useData must be used within a DataProvider');
  }
  return context;
};
