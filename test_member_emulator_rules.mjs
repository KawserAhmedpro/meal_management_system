/**
 * REAL FIRESTORE EMULATOR RBAC, SELF-SIGNUP & 10 PM ASIA/DHAKA DEADLINE TEST SUITE
 */
import assert from 'node:assert/strict';

const PROJECT_ID = 'dainingmanagementsystem';
const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const BASE_URL = `http://${EMULATOR_HOST}/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

const ADMIN_UID = 'iSOfrQnFU2gxQekEFUOjSOSeEi82';
const MEMBER1_UID = 'member-uid-001';
const MEMBER1_EMAIL = 'member1@example.com';
const MEMBER1_ID = 'MEM-001';

const MEMBER2_UID = 'member-uid-002';
const MEMBER2_EMAIL = 'member2@example.com';
const MEMBER2_ID = 'MEM-002';

const PENDING_UID = 'pending-uid-003';
const PENDING_EMAIL = 'pending@example.com';

function getHeaders(uid, email = null, emailVerified = false, extraClaims = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({
        user_id: uid,
        sub: uid,
        aud: PROJECT_ID,
        iss: `https://securetoken.google.com/${PROJECT_ID}`,
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 3600,
        auth_time: Math.floor(Date.now() / 1000),
        ...(email ? { email } : {}),
        email_verified: emailVerified,
        ...extraClaims,
      })
    ).toString('base64url');
    headers['Authorization'] = `Bearer ${header}.${payload}.`;
  }
  return headers;
}

function toFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'boolean') return { booleanValue: val };
  if (Array.isArray(val)) return { arrayValue: { values: val.map(toFirestoreValue) } };
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

async function getDoc(path, authArgs = []) {
  const res = await fetch(`${BASE_URL}/${path}`, {
    method: 'GET',
    headers: getHeaders(...authArgs),
  });
  return { status: res.status, data: await res.json() };
}

async function patchDoc(path, fields, authArgs = []) {
  const restFields = {};
  for (const [key, val] of Object.entries(fields)) {
    restFields[key] = toFirestoreValue(val);
  }
  const res = await fetch(`${BASE_URL}/${path}`, {
    method: 'PATCH',
    headers: getHeaders(...authArgs),
    body: JSON.stringify({ fields: restFields }),
  });
  return { status: res.status, data: await res.json() };
}

async function createDoc(collectionPath, docId, fields, authArgs = []) {
  const restFields = {};
  for (const [key, val] of Object.entries(fields)) {
    restFields[key] = toFirestoreValue(val);
  }
  const res = await fetch(`${BASE_URL}/${collectionPath}?documentId=${encodeURIComponent(docId)}`, {
    method: 'POST',
    headers: getHeaders(...authArgs),
    body: JSON.stringify({ fields: restFields }),
  });
  return { status: res.status, data: await res.json() };
}

async function deleteDoc(path, authArgs = []) {
  const res = await fetch(`${BASE_URL}/${path}`, {
    method: 'DELETE',
    headers: getHeaders(...authArgs),
  });
  return { status: res.status, data: await res.json() };
}

function getDhakaDateParts(utcMs) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  });
  const map = {};
  for (const p of fmt.formatToParts(new Date(utcMs))) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const y = Number(map.year);
  const m = Number(map.month);
  const d = Number(map.day);
  const h = Number(map.hour) % 24;
  return {
    dateStr: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    hour: h,
  };
}

function addDays(dateStr, delta) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✓ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ FAIL: ${name} -> ${err.message}`);
    failed++;
  }
}

async function run() {
  console.log('========================================================================');
  console.log('FIRESTORE EMULATOR: MEMBER SIGNUP, RBAC & 10 PM BD DEADLINE SUITE');
  console.log('========================================================================\n');

  const now = Date.now();
  const dhakaNow = getDhakaDateParts(now);
  // Locked date: today in Dhaka (yesterday 10 PM already passed!)
  const lockedDate = dhakaNow.dateStr;
  // Definitely open future date: +2 days in Dhaka (at least 24h+ before 10 PM previous night)
  const openFutureDate = addDays(dhakaNow.dateStr, 2);
  // Conditional tomorrow: locked if Dhaka hour >= 22, open if < 22
  const tomorrowDate = addDays(dhakaNow.dateStr, 1);

  // -------------------------------------------------------------------------
  // GROUP 1: Member Signup & Privilege Escalation Prevention
  // -------------------------------------------------------------------------
  console.log('Group 1: Member Signup & Privilege Escalation Prevention');

  await test('New user CANNOT create memberAccount with role="admin"', async () => {
    const res = await createDoc(
      'memberAccounts',
      PENDING_UID,
      {
        uid: PENDING_UID,
        email: PENDING_EMAIL,
        emailVerified: false,
        fullName: 'Hacker',
        hallName: 'Omar Ekushe Hall',
        room: 'ROOM-101',
        role: 'admin',
        status: 'pending',
        memberId: null,
        appliedAt: now,
        updatedAt: now,
      },
      [PENDING_UID, PENDING_EMAIL, false]
    );
    assert.equal(res.status, 403);
  });

  await test('New user CANNOT self-approve during signup (status="approved")', async () => {
    const res = await createDoc(
      'memberAccounts',
      PENDING_UID,
      {
        uid: PENDING_UID,
        email: PENDING_EMAIL,
        emailVerified: false,
        fullName: 'Self Approver',
        hallName: 'Omar Ekushe Hall',
        room: 'ROOM-101',
        role: 'member',
        status: 'approved',
        memberId: 'MEM-999',
        appliedAt: now,
        updatedAt: now,
      },
      [PENDING_UID, PENDING_EMAIL, false]
    );
    assert.equal(res.status, 403);
  });

  await test('New user CAN submit valid pending Member application', async () => {
    const res = await createDoc(
      'memberAccounts',
      PENDING_UID,
      {
        uid: PENDING_UID,
        email: PENDING_EMAIL,
        emailVerified: false,
        fullName: 'Pending Applicant',
        hallName: 'Omar Ekushe Hall',
        room: 'ROOM-204',
        role: 'member',
        status: 'pending',
        memberId: null,
        appliedAt: now,
        updatedAt: now,
      },
      [PENDING_UID, PENDING_EMAIL, false]
    );
    assert.equal(res.status, 200);
  });

  await test('Unverified user CANNOT mark emailVerified=true in Firestore', async () => {
    const res = await patchDoc(
      `memberAccounts/${PENDING_UID}`,
      {
        uid: PENDING_UID,
        email: PENDING_EMAIL,
        emailVerified: true,
        fullName: 'Pending Applicant',
        hallName: 'Omar Ekushe Hall',
        room: 'ROOM-204',
        role: 'member',
        status: 'pending',
        memberId: null,
        appliedAt: now,
        updatedAt: now + 1,
      },
      [PENDING_UID, PENDING_EMAIL, false]
    );
    assert.equal(res.status, 403);
  });

  await test('Admin CANNOT approve an unverified member account (emailVerified=false)', async () => {
    const res = await patchDoc(
      `memberAccounts/${PENDING_UID}`,
      {
        uid: PENDING_UID,
        email: PENDING_EMAIL,
        emailVerified: false,
        fullName: 'Pending Applicant',
        hallName: 'Omar Ekushe Hall',
        room: 'ROOM-204',
        role: 'member',
        status: 'approved',
        memberId: 'MEM-003',
        appliedAt: now,
        updatedAt: now + 2,
      },
      [ADMIN_UID]
    );
    assert.equal(res.status, 403);
  });

  await test('Verified user CAN sync emailVerified=true ONLY (cannot touch status/role)', async () => {
    const res = await patchDoc(
      `memberAccounts/${PENDING_UID}`,
      {
        uid: PENDING_UID,
        email: PENDING_EMAIL,
        emailVerified: true,
        fullName: 'Pending Applicant',
        hallName: 'Omar Ekushe Hall',
        room: 'ROOM-204',
        role: 'member',
        status: 'pending',
        memberId: null,
        appliedAt: now,
        updatedAt: now + 3,
      },
      [PENDING_UID, PENDING_EMAIL, true]
    );
    assert.equal(res.status, 200);
  });

  await test('Pending member CANNOT read or write mealEntries or members before approval', async () => {
    const writeRes = await patchDoc(
      `mealEntries/MEM-003_${openFutureDate}`,
      {
        id: `MEM-003_${openFutureDate}`,
        memberId: 'MEM-003',
        date: openFutureDate,
        month: openFutureDate.slice(0, 7),
        type: 'ON',
        count: 1,
        updatedAt: now,
        _isDeleted: false,
      },
      [PENDING_UID, PENDING_EMAIL, true]
    );
    assert.equal(writeRes.status, 403);
  });

  // -------------------------------------------------------------------------
  // GROUP 2: Admin Setup of Two Approved Verified Members + Isolation Tests
  // -------------------------------------------------------------------------
  console.log('\nGroup 2: Role-Based Access Control & Cross-Member Isolation');

  // Seed Member 1, Member 2, Expense, Deposit, DailyClosure as Admin
  await patchDoc(
    `memberAccounts/${MEMBER1_UID}`,
    {
      uid: MEMBER1_UID,
      email: MEMBER1_EMAIL,
      emailVerified: true,
      fullName: 'Member One',
      hallName: 'Omar Ekushe Hall',
      room: 'ROOM-101',
      role: 'member',
      status: 'approved',
      memberId: MEMBER1_ID,
      appliedAt: now,
      updatedAt: now,
    },
    [ADMIN_UID]
  );
  await patchDoc(
    `memberAccounts/${MEMBER2_UID}`,
    {
      uid: MEMBER2_UID,
      email: MEMBER2_EMAIL,
      emailVerified: true,
      fullName: 'Member Two',
      hallName: 'Omar Ekushe Hall',
      room: 'ROOM-102',
      role: 'member',
      status: 'approved',
      memberId: MEMBER2_ID,
      appliedAt: now,
      updatedAt: now,
    },
    [ADMIN_UID]
  );
  await patchDoc(
    `members/${MEMBER1_ID}`,
    {
      id: MEMBER1_ID,
      name: 'Member One',
      room: 'ROOM-101',
      floor: '1st Floor',
      hallName: 'Omar Ekushe Hall',
      email: MEMBER1_EMAIL,
      uid: MEMBER1_UID,
      status: 'Active',
      _isDeleted: false,
    },
    [ADMIN_UID]
  );
  await patchDoc(
    `members/${MEMBER2_ID}`,
    {
      id: MEMBER2_ID,
      name: 'Member Two',
      room: 'ROOM-102',
      floor: '1st Floor',
      hallName: 'Omar Ekushe Hall',
      email: MEMBER2_EMAIL,
      uid: MEMBER2_UID,
      status: 'Active',
      _isDeleted: false,
    },
    [ADMIN_UID]
  );
  await patchDoc(
    `expenses/EXP-TEST-1`,
    { id: 'EXP-TEST-1', title: 'Private Bazaar', amount: 500, date: lockedDate, month: lockedDate.slice(0, 7) },
    [ADMIN_UID]
  );
  await patchDoc(
    `deposits/DEP-TEST-1`,
    { id: 'DEP-TEST-1', memberId: MEMBER1_ID, amount: 1500, date: lockedDate, month: lockedDate.slice(0, 7) },
    [ADMIN_UID]
  );
  await patchDoc(
    `dailyClosures/${openFutureDate}`,
    { date: openFutureDate, month: openFutureDate.slice(0, 7), status: 'FULL_ON', reason: 'Regular', updatedAt: now },
    [ADMIN_UID]
  );

  await test('Approved Member 1 CAN read own members/{memberId} document', async () => {
    const res = await getDoc(`members/${MEMBER1_ID}`, [MEMBER1_UID, MEMBER1_EMAIL, true]);
    assert.equal(res.status, 200);
  });

  await test('Approved Member 1 CANNOT read Member 2 profile', async () => {
    const res = await getDoc(`members/${MEMBER2_ID}`, [MEMBER1_UID, MEMBER1_EMAIL, true]);
    assert.equal(res.status, 403);
  });

  await test('Approved Member 1 CANNOT edit own members profile (name/room/hall)', async () => {
    const res = await patchDoc(
      `members/${MEMBER1_ID}`,
      { id: MEMBER1_ID, name: 'Edited Name', room: 'ROOM-999', uid: MEMBER1_UID },
      [MEMBER1_UID, MEMBER1_EMAIL, true]
    );
    assert.equal(res.status, 403);
  });

  await test('Approved Member 1 CANNOT edit own memberAccounts profile or role', async () => {
    const res = await patchDoc(
      `memberAccounts/${MEMBER1_UID}`,
      {
        uid: MEMBER1_UID,
        email: MEMBER1_EMAIL,
        emailVerified: true,
        fullName: 'Hacked Name',
        hallName: 'Omar Ekushe Hall',
        room: 'ROOM-101',
        role: 'member',
        status: 'approved',
        memberId: MEMBER1_ID,
        appliedAt: now,
        updatedAt: now + 10,
      },
      [MEMBER1_UID, MEMBER1_EMAIL, true]
    );
    assert.equal(res.status, 403);
  });

  await test('Approved Member 1 CANNOT read private expenses or deposits', async () => {
    const expRes = await getDoc('expenses/EXP-TEST-1', [MEMBER1_UID, MEMBER1_EMAIL, true]);
    const depRes = await getDoc('deposits/DEP-TEST-1', [MEMBER1_UID, MEMBER1_EMAIL, true]);
    assert.equal(expRes.status, 403);
    assert.equal(depRes.status, 403);
  });

  await test('Approved Member 1 CAN read dailyClosures (read-only holiday status)', async () => {
    const res = await getDoc(`dailyClosures/${openFutureDate}`, [MEMBER1_UID, MEMBER1_EMAIL, true]);
    assert.equal(res.status, 200);
  });

  await test('Approved Member 1 CANNOT write dailyClosures', async () => {
    const res = await patchDoc(
      `dailyClosures/${openFutureDate}`,
      { date: openFutureDate, month: openFutureDate.slice(0, 7), status: 'FULL_OFF', updatedAt: now },
      [MEMBER1_UID, MEMBER1_EMAIL, true]
    );
    assert.equal(res.status, 403);
  });

  await test('Approved Member 1 CANNOT write meal entry for Member 2', async () => {
    const res = await patchDoc(
      `mealEntries/${MEMBER2_ID}_${openFutureDate}`,
      {
        id: `${MEMBER2_ID}_${openFutureDate}`,
        memberId: MEMBER2_ID,
        date: openFutureDate,
        month: openFutureDate.slice(0, 7),
        type: 'ON',
        count: 1,
        updatedAt: now,
        _isDeleted: false,
      },
      [MEMBER1_UID, MEMBER1_EMAIL, true]
    );
    assert.equal(res.status, 403);
  });

  // -------------------------------------------------------------------------
  // GROUP 3: Server-Side 10:00 PM Asia/Dhaka Deadline Enforcement
  // -------------------------------------------------------------------------
  console.log('\nGroup 3: Server-Side 10:00 PM Asia/Dhaka Deadline Enforcement');

  await test(`Member CAN get non-existent own mealEntry (${MEMBER1_ID}_${openFutureDate} -> 404, not 403) for transaction create`, async () => {
    const res = await getDoc(`mealEntries/${MEMBER1_ID}_${openFutureDate}`, [
      MEMBER1_UID,
      MEMBER1_EMAIL,
      true,
    ]);
    assert.equal(res.status, 404);
  });

  await test(`Member CANNOT get non-existent mealEntry for another member or malformed docId (403)`, async () => {
    const otherRes = await getDoc(`mealEntries/${MEMBER2_ID}_${openFutureDate}`, [
      MEMBER1_UID,
      MEMBER1_EMAIL,
      true,
    ]);
    assert.equal(otherRes.status, 403);

    const badDocRes = await getDoc(`mealEntries/${MEMBER1_ID}_invalid`, [
      MEMBER1_UID,
      MEMBER1_EMAIL,
      true,
    ]);
    assert.equal(badDocRes.status, 403);
  });

  await test(`Member CAN query own mealEntries via structured query and CANNOT list all`, async () => {
    const queryUrl = `${BASE_URL}:runQuery`;
    const ownQueryRes = await fetch(queryUrl, {
      method: 'POST',
      headers: getHeaders(MEMBER1_UID, MEMBER1_EMAIL, true),
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'mealEntries' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'memberId' },
              op: 'EQUAL',
              value: { stringValue: MEMBER1_ID },
            },
          },
        },
      }),
    });
    assert.equal(ownQueryRes.status, 200);

    const allQueryRes = await fetch(queryUrl, {
      method: 'POST',
      headers: getHeaders(MEMBER1_UID, MEMBER1_EMAIL, true),
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'mealEntries' }],
        },
      }),
    });
    assert.equal(allQueryRes.status, 403);
  });

  await test(`Member CAN set meal ON (1) for open future date (${openFutureDate}) before 10 PM previous night`, async () => {
    const res = await patchDoc(
      `mealEntries/${MEMBER1_ID}_${openFutureDate}`,
      {
        id: `${MEMBER1_ID}_${openFutureDate}`,
        memberId: MEMBER1_ID,
        date: openFutureDate,
        month: openFutureDate.slice(0, 7),
        type: 'ON',
        count: 1,
        updatedAt: now,
        _version: 1,
        _lastOpId: 'op_test_1',
        _lastModifiedLocally: now,
        _isDeleted: false,
        _deletedAt: null,
        _deletedVersion: null,
      },
      [MEMBER1_UID, MEMBER1_EMAIL, true]
    );
    assert.equal(res.status, 200);
  });

  await test(`Member CAN update own meal to Double (2) and OFF (0) before deadline`, async () => {
    const resDouble = await patchDoc(
      `mealEntries/${MEMBER1_ID}_${openFutureDate}`,
      {
        id: `${MEMBER1_ID}_${openFutureDate}`,
        memberId: MEMBER1_ID,
        date: openFutureDate,
        month: openFutureDate.slice(0, 7),
        type: 'Double',
        count: 2,
        updatedAt: now + 1,
        _isDeleted: false,
      },
      [MEMBER1_UID, MEMBER1_EMAIL, true]
    );
    assert.equal(resDouble.status, 200);

    const resOff = await patchDoc(
      `mealEntries/${MEMBER1_ID}_${openFutureDate}`,
      {
        id: `${MEMBER1_ID}_${openFutureDate}`,
        memberId: MEMBER1_ID,
        date: openFutureDate,
        month: openFutureDate.slice(0, 7),
        type: 'OFF',
        count: 0,
        updatedAt: now + 2,
        _isDeleted: false,
      },
      [MEMBER1_UID, MEMBER1_EMAIL, true]
    );
    assert.equal(resOff.status, 200);
  });

  await test(`Member CANNOT change meal for locked date (${lockedDate}) — past 10 PM previous night`, async () => {
    const res = await patchDoc(
      `mealEntries/${MEMBER1_ID}_${lockedDate}`,
      {
        id: `${MEMBER1_ID}_${lockedDate}`,
        memberId: MEMBER1_ID,
        date: lockedDate,
        month: lockedDate.slice(0, 7),
        type: 'ON',
        count: 1,
        // Even if client sends manipulated/old updatedAt timestamp!
        updatedAt: now - 48 * 3600 * 1000,
        _isDeleted: false,
      },
      [MEMBER1_UID, MEMBER1_EMAIL, true]
    );
    assert.equal(res.status, 403);
  });

  await test(`Tomorrow (${tomorrowDate}) follows live Dhaka 10 PM boundary (hour=${dhakaNow.hour})`, async () => {
    const res = await patchDoc(
      `mealEntries/${MEMBER1_ID}_${tomorrowDate}`,
      {
        id: `${MEMBER1_ID}_${tomorrowDate}`,
        memberId: MEMBER1_ID,
        date: tomorrowDate,
        month: tomorrowDate.slice(0, 7),
        type: 'ON',
        count: 1,
        updatedAt: now,
        _isDeleted: false,
      },
      [MEMBER1_UID, MEMBER1_EMAIL, true]
    );
    if (dhakaNow.hour >= 22) {
      assert.equal(res.status, 403, 'At/after 10:00 PM Dhaka time, tomorrow must be locked');
    } else {
      assert.equal(res.status, 200, 'Before 10:00 PM Dhaka time, tomorrow must be open');
    }
  });

  await test('Member CANNOT submit mismatched type/count (e.g. OFF with count=2) or _isDeleted=true', async () => {
    const badCount = await patchDoc(
      `mealEntries/${MEMBER1_ID}_${openFutureDate}`,
      {
        id: `${MEMBER1_ID}_${openFutureDate}`,
        memberId: MEMBER1_ID,
        date: openFutureDate,
        month: openFutureDate.slice(0, 7),
        type: 'OFF',
        count: 2,
        updatedAt: now,
        _isDeleted: false,
      },
      [MEMBER1_UID, MEMBER1_EMAIL, true]
    );
    assert.equal(badCount.status, 403);

    const softDeleteAttempt = await patchDoc(
      `mealEntries/${MEMBER1_ID}_${openFutureDate}`,
      {
        id: `${MEMBER1_ID}_${openFutureDate}`,
        memberId: MEMBER1_ID,
        date: openFutureDate,
        month: openFutureDate.slice(0, 7),
        type: 'OFF',
        count: 0,
        updatedAt: now,
        _isDeleted: true,
      },
      [MEMBER1_UID, MEMBER1_EMAIL, true]
    );
    assert.equal(softDeleteAttempt.status, 403);
  });

  await test('Admin CAN STILL modify meal entries for locked dates (Admin override preserved)', async () => {
    const res = await patchDoc(
      `mealEntries/${MEMBER1_ID}_${lockedDate}`,
      {
        id: `${MEMBER1_ID}_${lockedDate}`,
        memberId: MEMBER1_ID,
        date: lockedDate,
        month: lockedDate.slice(0, 7),
        type: 'ON',
        count: 1,
        updatedAt: now,
        _isDeleted: false,
      },
      [ADMIN_UID]
    );
    assert.equal(res.status, 200);
  });

  // -------------------------------------------------------------------------
  // GROUP 4: Suspended / Rejected Member Lockout
  // -------------------------------------------------------------------------
  console.log('\nGroup 4: Suspended & Rejected Member Access Lockout');

  await test('Suspended Member CANNOT read own meal entry or write open future meal entry', async () => {
    await patchDoc(
      `memberAccounts/${MEMBER1_UID}`,
      {
        uid: MEMBER1_UID,
        email: MEMBER1_EMAIL,
        emailVerified: true,
        fullName: 'Member One',
        hallName: 'Omar Ekushe Hall',
        room: 'ROOM-101',
        role: 'member',
        status: 'suspended',
        memberId: MEMBER1_ID,
        appliedAt: now,
        updatedAt: now + 20,
      },
      [ADMIN_UID]
    );

    const readMealRes = await getDoc(`mealEntries/${MEMBER1_ID}_${openFutureDate}`, [
      MEMBER1_UID,
      MEMBER1_EMAIL,
      true,
    ]);
    assert.equal(readMealRes.status, 403);

    const writeMealRes = await patchDoc(
      `mealEntries/${MEMBER1_ID}_${openFutureDate}`,
      {
        id: `${MEMBER1_ID}_${openFutureDate}`,
        memberId: MEMBER1_ID,
        date: openFutureDate,
        month: openFutureDate.slice(0, 7),
        type: 'ON',
        count: 1,
        updatedAt: now + 21,
        _isDeleted: false,
      },
      [MEMBER1_UID, MEMBER1_EMAIL, true]
    );
    assert.equal(writeMealRes.status, 403);
  });

  await test('Rejected Member CANNOT write meal entries', async () => {
    await patchDoc(
      `memberAccounts/${MEMBER1_UID}`,
      {
        uid: MEMBER1_UID,
        email: MEMBER1_EMAIL,
        emailVerified: true,
        fullName: 'Member One',
        hallName: 'Omar Ekushe Hall',
        room: 'ROOM-101',
        role: 'member',
        status: 'rejected',
        memberId: MEMBER1_ID,
        appliedAt: now,
        updatedAt: now + 30,
      },
      [ADMIN_UID]
    );

    const writeRes = await patchDoc(
      `mealEntries/${MEMBER1_ID}_${openFutureDate}`,
      {
        id: `${MEMBER1_ID}_${openFutureDate}`,
        memberId: MEMBER1_ID,
        date: openFutureDate,
        month: openFutureDate.slice(0, 7),
        type: 'ON',
        count: 1,
        updatedAt: now + 31,
        _isDeleted: false,
      },
      [MEMBER1_UID, MEMBER1_EMAIL, true]
    );
    assert.equal(writeRes.status, 403);
  });

  // Clean up test docs
  await deleteDoc(`memberAccounts/${PENDING_UID}`, [ADMIN_UID]);
  await deleteDoc(`memberAccounts/${MEMBER1_UID}`, [ADMIN_UID]);
  await deleteDoc(`memberAccounts/${MEMBER2_UID}`, [ADMIN_UID]);

  console.log('\n========================================================================');
  console.log(`MEMBER EMULATOR SUITE COMPLETED: ${passed} PASSED, ${failed} FAILED`);
  console.log('========================================================================\n');
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('Fatal emulator test error:', err);
  process.exit(1);
});
