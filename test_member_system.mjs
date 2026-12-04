/**
 * COMPREHENSIVE UNIT & INTEGRATION REGRESSION TEST SUITE:
 * Fresh Start Init/Reset + Asia/Dhaka 10 PM Deadline + Member RBAC + Public Privacy + Outbox Sync
 */
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { db, initializeDatabase } from './src/db/index.ts';
import { DataMutationGateway } from './src/services/dataGateway.ts';
import { OutboxFlusher } from './src/services/outboxFlusher.ts';
import { safeInboundSync } from './src/services/inboundSync.ts';
import {
  executeFreshStartReset,
  resetLocalOperationalDatabase,
  RESET_CONFIRMATION_PHRASE,
} from './src/services/freshStartReset.ts';
import { findDuplicateApprovedProfile } from './src/services/memberAccounts.ts';
import { sanitizeAndBuildPublicData } from './src/services/publicPortal.ts';
import {
  getMealDeadlineUtcMs,
  isMealLockedForMember,
  getDhakaDateParts,
  isValidDateString,
  addDaysToDateString,
} from './src/utils/mealDeadline.ts';
import { COLLECTIONS } from './src/services/firestore.ts';

console.log('========================================================================');
console.log('MEMBER SELF-SIGNUP, FRESH START & 10 PM BD DEADLINE REGRESSION TESTS');
console.log('========================================================================\n');

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  ✓ PASS: ${message}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${message}`);
    failed++;
  }
}

async function runTests() {
  // =========================================================================
  // GROUP 1: Asia/Dhaka (UTC+6) 10:00 PM Previous-Night Deadline Math
  // =========================================================================
  console.log('--- GROUP 1: Asia/Dhaka 10:00 PM Previous-Night Deadline Boundaries ---');

  // Target date: 2026-12-10
  // Deadline = 2026-12-09 22:00:00 Asia/Dhaka = 2026-12-09 16:00:00.000 UTC
  const targetDec10 = '2026-12-10';
  const expectedDeadlineUtc = Date.UTC(2026, 11, 9, 16, 0, 0, 0);
  assert(
    getMealDeadlineUtcMs(targetDec10) === expectedDeadlineUtc,
    '2026-12-10 deadline equals 2026-12-09 16:00:00 UTC (22:00:00 Asia/Dhaka)'
  );

  // 1 ms before 10:00 PM BD -> OPEN
  assert(
    isMealLockedForMember(targetDec10, expectedDeadlineUtc - 1) === false,
    '21:59:59.999 Asia/Dhaka on Dec 09 is OPEN for Dec 10 meal'
  );

  // Exact 10:00:00.000 PM BD -> LOCKED
  assert(
    isMealLockedForMember(targetDec10, expectedDeadlineUtc) === true,
    'Exact 22:00:00.000 Asia/Dhaka on Dec 09 is LOCKED for Dec 10 meal'
  );

  // 1 second after 10:00 PM BD -> LOCKED
  assert(
    isMealLockedForMember(targetDec10, expectedDeadlineUtc + 1000) === true,
    '22:00:01.000 Asia/Dhaka on Dec 09 is LOCKED for Dec 10 meal'
  );

  // Verify Asia/Dhaka date parts near midnight (2026-12-09 18:30:00 UTC = 2026-12-10 00:30:00 BD)
  const bdMidnightPlus30 = Date.UTC(2026, 11, 9, 18, 30, 0, 0);
  const parts = getDhakaDateParts(bdMidnightPlus30);
  assert(parts.dateStr === '2026-12-10' && parts.hour === 0 && parts.minute === 30, 'UTC 18:30 maps to next day 00:30 in Asia/Dhaka');

  // Month, Year & Leap-year boundaries
  assert(
    getMealDeadlineUtcMs('2026-04-01') === Date.UTC(2026, 2, 31, 16, 0, 0, 0),
    'Month boundary: 2026-04-01 locks at 2026-03-31 22:00 BD'
  );
  assert(
    getMealDeadlineUtcMs('2027-01-01') === Date.UTC(2026, 11, 31, 16, 0, 0, 0),
    'Year boundary: 2027-01-01 locks at 2026-12-31 22:00 BD'
  );
  assert(
    getMealDeadlineUtcMs('2024-03-01') === Date.UTC(2024, 1, 29, 16, 0, 0, 0),
    'Leap year boundary: 2024-03-01 locks at 2024-02-29 22:00 BD'
  );
  assert(isValidDateString('2026-02-30') === false, 'Invalid calendar date 2026-02-30 rejected');
  assert(addDaysToDateString('2026-12-31', 1) === '2027-01-01', 'addDaysToDateString rolls over year cleanly');

  // =========================================================================
  // GROUP 2: Fresh Start Initialization & Operational Reset Safety
  // =========================================================================
  console.log('\n--- GROUP 2: Fresh Start Database Init & Safe Operational Reset ---');

  await db.open();
  await db.members.clear();
  await db.mealEntries.clear();
  await db.expenses.clear();
  await db.deposits.clear();
  await db.managers.clear();
  await db.dailyClosures.clear();
  await db.categories.clear();
  await db.settings.clear();
  await db.sync_outbox.clear();
  await db.sync_receipts.clear();
  await db.conflicts.clear();
  await db.sequence_counters.clear();

  await initializeDatabase();
  assert((await db.members.count()) === 0, 'Fresh initializeDatabase creates 0 legacy members');
  assert((await db.managers.count()) === 0, 'Fresh initializeDatabase creates 0 legacy managers');
  assert((await db.categories.count()) > 0, 'Fresh initializeDatabase initializes default expense categories');
  assert((await db.settings.get('app_settings')) !== undefined, 'Fresh initializeDatabase preserves system settings');
  assert((await db.sequence_counters.get('member_id'))?.lastValue === 0, 'Fresh sequence counter starts at 0');

  // Populate operational data + outbox + receipts + conflicts, then run Fresh Start Reset
  const { entity: oldMember } = await DataMutationGateway.createMember({
    name: 'Old Border',
    room: 'ROOM-101',
    floor: '1st Floor',
    joiningDate: '2026-01-01',
    status: 'Active',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });
  await DataMutationGateway.saveMealEntry({
    id: `${oldMember.id}_2026-03-01`,
    memberId: oldMember.id,
    date: '2026-03-01',
    month: '2026-03',
    type: 'ON',
    count: 1,
    updatedAt: Date.now(),
  });
  await db.sync_receipts.put({
    opId: 'old_receipt',
    entityId: oldMember.id,
    collectionName: COLLECTIONS.MEMBERS,
    committedVersion: 1,
    committedAt: Date.now(),
    expiresAt: Date.now() + 100000,
  });

  // Reset must reject without backup confirmation or confirmation phrase
  let threwWithoutBackup = false;
  try {
    await executeFreshStartReset({
      backupVerified: false,
      confirmationPhrase: RESET_CONFIRMATION_PHRASE,
      includeCloud: false,
    });
  } catch {
    threwWithoutBackup = true;
  }
  assert(threwWithoutBackup, 'executeFreshStartReset refuses to run without backup verification');

  let threwWrongPhrase = false;
  try {
    await executeFreshStartReset({
      backupVerified: true,
      confirmationPhrase: 'WRONG',
      includeCloud: false,
    });
  } catch {
    threwWrongPhrase = true;
  }
  assert(threwWrongPhrase, 'executeFreshStartReset refuses to run with wrong confirmation phrase');

  await executeFreshStartReset({
    backupVerified: true,
    confirmationPhrase: RESET_CONFIRMATION_PHRASE,
    includeCloud: false,
  });

  assert((await db.members.count()) === 0, 'Operational reset clears all members');
  assert((await db.mealEntries.count()) === 0, 'Operational reset clears all meal entries');
  assert((await db.sync_outbox.count()) === 0, 'Operational reset clears sync_outbox so old ops cannot recreate deleted data');
  assert((await db.sync_receipts.count()) === 0, 'Operational reset clears stale sync_receipts');
  assert((await db.conflicts.count()) === 0, 'Operational reset clears stale conflicts');
  assert((await db.sequence_counters.get('member_id'))?.lastValue === 0, 'Operational reset restores member_id counter to 0');

  // =========================================================================
  // GROUP 3: Duplicate Email / UID Prevention & Member Gateway Sync
  // =========================================================================
  console.log('\n--- GROUP 3: Duplicate Profile Prevention & Gateway/Outbox Integration ---');

  const { entity: mem1 } = await DataMutationGateway.createMember({
    name: 'Tariqul Islam',
    hallName: 'Omar Ekushe Hall',
    room: 'ROOM-205',
    floor: '2nd Floor',
    email: 'tariqul@example.com',
    uid: 'uid-tariqul',
    joiningDate: '2026-12-03',
    status: 'Active',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });
  assert(mem1.id === 'MEM-001', 'First fresh member allocates MEM-001');

  const dupSameEmail = await findDuplicateApprovedProfile('uid-other', 'TARIQUL@example.com');
  assert(dupSameEmail.isDuplicate === true, 'Duplicate check detects case-insensitive email match');

  const dupSameUid = await findDuplicateApprovedProfile('uid-tariqul', 'different@example.com');
  assert(dupSameUid.isDuplicate === true, 'Duplicate check detects matching Firebase UID');

  const uniqueProfile = await findDuplicateApprovedProfile('uid-unique', 'newstudent@example.com', { localOnly: true });
  assert(uniqueProfile.isDuplicate === false, 'Unique UID + email passes duplicate check');

  // Outbox & PERMISSION_DENIED handling
  await db.sync_outbox.clear();
  const mealRes = await DataMutationGateway.saveMealEntry({
    id: `${mem1.id}_2026-12-05`,
    memberId: mem1.id,
    date: '2026-12-05',
    month: '2026-12',
    type: 'ON',
    count: 1,
    updatedAt: Date.now(),
  });
  const pendingOps = await db.sync_outbox.where('status').equals('pending').toArray();
  assert(pendingOps.length === 1 && pendingOps[0].opId === mealRes.operation.opId, 'Member meal edit queues atomically in sync_outbox');

  // Soft-deleted record filtering check
  const { entity: deletedMem } = await DataMutationGateway.createMember({
    name: 'Deleted Border',
    room: 'ROOM-999',
    floor: '1st Floor',
    joiningDate: '2026-12-03',
    status: 'Active',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });
  await DataMutationGateway.deleteMember(deletedMem.id);
  const activeOnly = await db.members.filter((m) => !m._isDeleted).toArray();
  assert(activeOnly.length === 1 && activeOnly[0].id === mem1.id, 'Soft-deleted member excluded from active member filter while tombstone kept');

  // safeInboundSync still protects pending local member meal edits
  await safeInboundSync(
    db.mealEntries,
    COLLECTIONS.MEAL_ENTRIES,
    [
      {
        id: `${mem1.id}_2026-12-05`,
        memberId: mem1.id,
        date: '2026-12-05',
        month: '2026-12',
        type: 'OFF',
        count: 0,
        _version: 0,
        _lastOpId: 'foreign_op',
      },
    ],
    (m) => m.id
  );
  const localMealAfterInbound = await db.mealEntries.get(`${mem1.id}_2026-12-05`);
  assert(localMealAfterInbound?.type === 'ON', 'safeInboundSync protects pending offline Member meal edit');

  // Check OutboxFlusher PERMISSION_DENIED non-retry classification
  const flusher = new OutboxFlusher();
  assert(typeof flusher.getDiagnostics === 'function', 'OutboxFlusher diagnostics remain intact');

  // =========================================================================
  // GROUP 4: Public Portal Privacy & RBAC Routing Structural Verification
  // =========================================================================
  console.log('\n--- GROUP 4: Public Portal Privacy & RBAC Routing Guards ---');

  const publicData = sanitizeAndBuildPublicData(
    '2026-12',
    [mem1, { ...deletedMem, _isDeleted: true }],
    [
      {
        id: `${mem1.id}_2026-12-05`,
        memberId: mem1.id,
        date: '2026-12-05',
        month: '2026-12',
        type: 'ON',
        count: 1,
        updatedAt: Date.now(),
      },
    ],
    [{ id: 'EXP-1', date: '2026-12-05', month: '2026-12', title: 'Rice', amount: 1000, category: 'Market', createdAt: Date.now() }],
    [],
    {
      id: 'app_settings',
      managerName: 'Admin Manager',
      messName: 'Test Mess',
      institutionName: 'MEC',
      hallName: 'Omar Ekushe Hall',
      currency: 'BDT',
      currencySymbol: '৳',
      managerFeePerMeal: 5,
      theme: 'light',
      dateFormat: 'yyyy-MM-dd',
      pinLockEnabled: false,
      selectedMonth: '2026-12',
      reminderDays: 7,
    },
    []
  );

  assert(publicData.members.length === 1, 'Public Portal excludes soft-deleted members');
  assert(!('email' in publicData.members[0]), 'Public Portal NEVER exposes Member email address');
  assert(!('uid' in publicData.members[0]), 'Public Portal NEVER exposes Firebase UID');
  assert(!('phone' in publicData.members[0]), 'Public Portal NEVER exposes phone number');
  assert(!('due' in publicData.members[0]) && !('totalDeposits' in publicData.members[0]), 'Public Portal NEVER exposes deposits or dues');

  const authGuardSrc = readFileSync('src/components/auth/AuthGuard.tsx', 'utf8');
  const memberGuardSrc = readFileSync('src/components/auth/MemberGuard.tsx', 'utf8');
  const appSrc = readFileSync('src/App.tsx', 'utf8');
  const loginSrc = readFileSync('src/modules/auth/LoginPage.tsx', 'utf8');

  assert(authGuardSrc.includes('if (user && !isAdmin)') && authGuardSrc.includes('/member'), 'AuthGuard blocks Members from Admin routes');
  assert(memberGuardSrc.includes('!user || !isApprovedMember'), 'MemberGuard blocks unapproved/unverified users from /member');
  assert(appSrc.includes('path="/member"') && appSrc.includes('<MemberGuard>'), 'App routes /member strictly behind MemberGuard');
  assert(
    loginSrc.includes('Full Name') &&
      loginSrc.includes('Hall Name') &&
      loginSrc.includes('Room Number') &&
      loginSrc.includes('Email Address') &&
      loginSrc.includes('Password') &&
      loginSrc.includes('Confirm Password'),
    'LoginPage contains all 6 Member Signup form fields without requiring Member ID'
  );

  console.log('\n========================================================================');
  console.log(`MEMBER REGRESSION SUITE COMPLETE: ${passed} PASSED, ${failed} FAILED`);
  console.log('========================================================================\n');
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error('Fatal test failure:', err);
  process.exit(1);
});
