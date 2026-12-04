import Dexie, { Table } from 'dexie';
import {
  Member,
  MealEntry,
  Expense,
  Deposit,
  Category,
  SystemSettings,
  ManagerPeriod,
  DailyMealClosure,
  OutboxOperation,
  OperationReceipt,
  ConflictRecord,
  ManagerCorrection,
  SequenceCounter,
} from '../types';
import { DEFAULT_CATEGORIES, DEFAULT_SETTINGS } from './seedData';

export class MealDatabase extends Dexie {
  members!: Table<Member, string>;
  mealEntries!: Table<MealEntry, string>;
  expenses!: Table<Expense, string>;
  deposits!: Table<Deposit, string>;
  categories!: Table<Category, string>;
  settings!: Table<SystemSettings, string>;
  managers!: Table<ManagerPeriod, string>;
  dailyClosures!: Table<DailyMealClosure, string>;

  // Phase 1: Local Transactional Outbox, Receipts, Conflicts, and Manager Corrections
  sync_outbox!: Table<OutboxOperation, string>;
  sync_receipts!: Table<OperationReceipt, string>;
  conflicts!: Table<ConflictRecord, string>;
  manager_corrections!: Table<ManagerCorrection, string>;

  // Phase 1.2: Durable Sequence Counters for Atomic Member ID Allocation
  sequence_counters!: Table<SequenceCounter, string>;

  constructor() {
    super('MealManagementDB');

    // Schema version 1
    this.version(1).stores({
      members: 'id, name, room, floor, status, joiningDate',
      mealEntries: 'id, memberId, date, month, type, [memberId+month]',
      expenses: 'id, date, month, category, amount',
      deposits: 'id, memberId, date, month, amount, room',
      categories: 'id, name',
      settings: 'id',
    });

    // Schema version 2: Dynamic Manager History & Daily Meal Closures
    this.version(2).stores({
      members: 'id, name, room, floor, status, joiningDate',
      mealEntries: 'id, memberId, date, month, type, [memberId+month]',
      expenses: 'id, date, month, category, amount',
      deposits: 'id, memberId, date, month, amount, room',
      categories: 'id, name',
      settings: 'id',
      managers: 'id, name, startDate, endDate, status',
      dailyClosures: 'date, month, status',
    });

    // Schema version 3: Offline-First Transactional Outbox, Receipts, Conflicts, & Corrections
    this.version(3).stores({
      members: 'id, name, room, floor, status, joiningDate, _isDeleted',
      mealEntries: 'id, memberId, date, month, type, [memberId+month], _isDeleted',
      expenses: 'id, date, month, category, amount, _isDeleted',
      deposits: 'id, memberId, date, month, amount, room, _isDeleted',
      categories: 'id, name',
      settings: 'id',
      managers: 'id, name, startDate, endDate, status, _isDeleted',
      dailyClosures: 'date, month, status, _isDeleted',
      sync_outbox: 'opId, collectionName, entityId, status, createdAt, leaseExpiresAt, [collectionName+entityId+status]',
      sync_receipts: 'opId, entityId, collectionName, committedAt, expiresAt',
      conflicts: 'id, opId, collectionName, entityId, status, detectedAt',
      manager_corrections: 'id, targetManagerId, createdAt, authorizedBy',
    });

    // Schema version 4: Durable Sequence Counters for Atomic & Permanent ID Allocation
    this.version(4).stores({
      members: 'id, name, room, floor, status, joiningDate, _isDeleted',
      mealEntries: 'id, memberId, date, month, type, [memberId+month], _isDeleted',
      expenses: 'id, date, month, category, amount, _isDeleted',
      deposits: 'id, memberId, date, month, amount, room, _isDeleted',
      categories: 'id, name',
      settings: 'id',
      managers: 'id, name, startDate, endDate, status, _isDeleted',
      dailyClosures: 'date, month, status, _isDeleted',
      sync_outbox: 'opId, collectionName, entityId, status, createdAt, leaseExpiresAt, [collectionName+entityId+status]',
      sync_receipts: 'opId, entityId, collectionName, committedAt, expiresAt',
      conflicts: 'id, opId, collectionName, entityId, status, detectedAt',
      manager_corrections: 'id, targetManagerId, createdAt, authorizedBy',
      sequence_counters: 'id',
    }).upgrade(async (tx) => {
      // Reconcile and initialize sequence_counters from existing members
      const members = await tx.table('members').toArray();
      let maxNum = 0;
      for (const m of members) {
        const match = m.id && m.id.match(/^MEM-(\d+)$/i);
        if (match) {
          const num = parseInt(match[1], 10);
          if (!isNaN(num) && num > maxNum) {
            maxNum = num;
          }
        }
      }
      await tx.table('sequence_counters').put({
        id: 'member_id',
        lastValue: maxNum,
        updatedAt: Date.now(),
      });
    });
  }
}

export const db = new MealDatabase();

// Initialize database with clean system defaults (never auto-seeds old operational members/managers)
export async function initializeDatabase(): Promise<void> {
  try {
    const now = Date.now();

    // Ensure durable member_id sequence counter exists without ever resetting downwards
    const seqCounter = await db.sequence_counters.get('member_id');
    if (!seqCounter) {
      const allMembers = await db.members.toArray();
      let maxNum = 0;
      for (const m of allMembers) {
        const match = m.id && m.id.match(/^MEM-(\d+)$/i);
        if (match) {
          const num = parseInt(match[1], 10);
          if (!isNaN(num) && num > maxNum) maxNum = num;
        }
      }
      await db.sequence_counters.put({
        id: 'member_id',
        lastValue: maxNum,
        updatedAt: now,
      });
    }

    // Ensure system settings and default expense categories exist
    const settings = await db.settings.get('app_settings');
    if (!settings) {
      await db.settings.put(DEFAULT_SETTINGS);
    }

    const catCount = await db.categories.count();
    if (catCount === 0) {
      await db.categories.bulkPut(DEFAULT_CATEGORIES);
    }
  } catch (error) {
    console.error('Failed to initialize database:', error);
  }
}

// Helper to request persistent storage
export async function requestPersistentStorage(): Promise<boolean> {
  if (navigator.storage && navigator.storage.persist) {
    try {
      const isPersisted = await navigator.storage.persisted();
      if (!isPersisted) {
        return await navigator.storage.persist();
      }
      return true;
    } catch (e) {
      console.warn('Persistent storage request failed:', e);
      return false;
    }
  }
  return false;
}
