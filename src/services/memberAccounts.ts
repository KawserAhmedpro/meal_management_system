import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  updateDoc,
  where,
  Unsubscribe,
} from 'firebase/firestore';
import { firestore, isFirebaseConfigured } from './firebase';
import { COLLECTIONS } from './firestore';
import { db } from '../db';
import { DataMutationGateway } from './dataGateway';
import { outboxFlusher } from './outboxFlusher';
import { Member, MemberAccount } from '../types';
import { getDhakaDateString } from '../utils/mealDeadline';

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function getApprovedEmailIndexKey(email: string): string {
  return `email_${encodeURIComponent(normalizeEmail(email))}`;
}

export function inferFloorFromRoom(room: string): string {
  const digitsMatch = room.match(/(\d{3})/);
  if (digitsMatch) {
    const firstDigit = digitsMatch[1][0];
    if (firstDigit === '1') return '1st Floor';
    if (firstDigit === '2') return '2nd Floor';
    if (firstDigit === '3') return '3rd Floor';
    if (firstDigit === '4') return '4th Floor';
    if (firstDigit === '5') return '5th Floor';
  }
  return '1st Floor';
}

export function formatRoomLabel(room: string): string {
  const trimmed = room.trim();
  if (!trimmed) return 'ROOM-101';
  if (/^room[-\s]/i.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  if (/^\d+$/.test(trimmed)) {
    return `ROOM-${trimmed}`;
  }
  return trimmed;
}

export function subscribeToAllMemberAccounts(
  onData: (accounts: MemberAccount[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!isFirebaseConfigured || !firestore) {
    onData([]);
    return () => {};
  }

  const colRef = collection(firestore, COLLECTIONS.MEMBER_ACCOUNTS);
  return onSnapshot(
    colRef,
    (snapshot) => {
      const list: MemberAccount[] = [];
      snapshot.forEach((d) => list.push(d.data() as MemberAccount));
      list.sort((a, b) => (b.appliedAt || 0) - (a.appliedAt || 0));
      onData(list);
    },
    (err) => {
      console.warn('[MemberAccounts] Subscription error:', err);
      if (onError) onError(err);
    }
  );
}

/**
 * Checks whether any approved Member profile or active Member record
 * already exists with the same Firebase UID or normalized email.
 */
export async function findDuplicateApprovedProfile(
  uid: string,
  email: string,
  options?: { localOnly?: boolean }
): Promise<{ isDuplicate: boolean; reason?: string }> {
  const normEmail = normalizeEmail(email);

  // 1. Check local active Members table
  const localMembers = await db.members.filter((m) => !m._isDeleted).toArray();
  const localDup = localMembers.find(
    (m) =>
      (m.uid && m.uid === uid) ||
      (m.email && normalizeEmail(m.email) === normEmail)
  );
  if (localDup) {
    return {
      isDuplicate: true,
      reason: `An active member profile (${localDup.id}: ${localDup.name}) already exists for this UID or email.`,
    };
  }

  // 2. Check Firestore approvedEmailIndex & memberAccounts
  if (!options?.localOnly && isFirebaseConfigured && firestore) {
    const emailIdxSnap = await getDoc(
      doc(firestore, COLLECTIONS.APPROVED_EMAIL_INDEX, getApprovedEmailIndexKey(normEmail))
    );
    if (emailIdxSnap.exists()) {
      const idxData = emailIdxSnap.data();
      if (idxData?.uid !== uid) {
        return {
          isDuplicate: true,
          reason: `Email ${normEmail} is already linked to another approved member profile (${idxData?.memberId || 'existing account'}).`,
        };
      }
    }

    const qApprovedByEmail = query(
      collection(firestore, COLLECTIONS.MEMBER_ACCOUNTS),
      where('email', '==', normEmail),
      where('status', '==', 'approved')
    );
    const snap = await getDocs(qApprovedByEmail);
    const otherApproved = snap.docs.find((d) => d.id !== uid);
    if (otherApproved) {
      return {
        isDuplicate: true,
        reason: `Email ${normEmail} already has an approved member account.`,
      };
    }
  }

  return { isDuplicate: false };
}

/**
 * Approves a verified Member signup application:
 * 1. Validates email verification & duplicate prevention.
 * 2. Allocates Member ID & writes Member record via DataMutationGateway + sync_outbox.
 * 3. Atomically updates memberAccounts/{uid} and approvedEmailIndex in Firestore.
 * 4. Triggers Outbox sync to publish Member record to Cloud Firestore.
 */
export async function approveMemberApplication(
  account: MemberAccount,
  adminUid: string
): Promise<Member> {
  if (!isFirebaseConfigured || !firestore) {
    throw new Error('Firebase must be configured and connected to approve member requests.');
  }
  if (!account.emailVerified) {
    throw new Error('Cannot approve: Applicant has not verified their email address yet.');
  }
  if (account.status === 'approved' && account.memberId) {
    throw new Error('This member application is already approved.');
  }

  const normEmail = normalizeEmail(account.email);
  const dupCheck = await findDuplicateApprovedProfile(account.uid, normEmail);
  if (dupCheck.isDuplicate) {
    throw new Error(dupCheck.reason || 'Duplicate approved member profile detected.');
  }

  const now = Date.now();
  const formattedRoom = formatRoomLabel(account.room);
  const floor = inferFloorFromRoom(formattedRoom);
  const joiningDate = getDhakaDateString(now);

  // Create operational Member record through DataMutationGateway (allocates MEM-xxx + sync_outbox)
  const { entity: createdMember, operation } = await DataMutationGateway.createMember({
    name: account.fullName.trim(),
    hallName: account.hallName.trim(),
    room: formattedRoom,
    floor,
    email: normEmail,
    uid: account.uid,
    joiningDate,
    status: 'Active',
    notes: `Self-registered (${account.hallName.trim()})`,
    createdAt: now,
    updatedAt: now,
  });

  try {
    const accountRef = doc(firestore, COLLECTIONS.MEMBER_ACCOUNTS, account.uid);
    const emailIndexRef = doc(
      firestore,
      COLLECTIONS.APPROVED_EMAIL_INDEX,
      getApprovedEmailIndexKey(normEmail)
    );

    await runTransaction(firestore, async (tx) => {
      const accSnap = await tx.get(accountRef);
      if (!accSnap.exists()) {
        throw new Error('Applicant account record no longer exists in Firestore.');
      }
      const accData = accSnap.data() as MemberAccount;
      if (!accData.emailVerified) {
        throw new Error('Applicant email is not verified in Firestore.');
      }
      if (accData.status === 'approved' && accData.memberId) {
        throw new Error('Applicant is already approved.');
      }

      const idxSnap = await tx.get(emailIndexRef);
      if (idxSnap.exists() && idxSnap.data()?.uid !== account.uid) {
        throw new Error('Duplicate email detected in approvedEmailIndex.');
      }

      tx.update(accountRef, {
        emailVerified: true,
        status: 'approved',
        memberId: createdMember.id,
        approvedAt: now,
        approvedBy: adminUid,
        rejectionReason: null,
        suspendedAt: null,
        updatedAt: now,
      });

      tx.set(emailIndexRef, {
        uid: account.uid,
        memberId: createdMember.id,
        email: normEmail,
        approvedAt: now,
        approvedBy: adminUid,
      });
    });
  } catch (err) {
    // Roll back local Dexie member + outbox operation if cloud approval transaction failed
    await db.transaction('rw', [db.members, db.sync_outbox], async () => {
      await db.members.delete(createdMember.id);
      await db.sync_outbox.delete(operation.opId);
    });
    throw err;
  }

  outboxFlusher.triggerSync();
  return createdMember;
}

export async function rejectMemberApplication(
  uid: string,
  reason?: string
): Promise<void> {
  if (!isFirebaseConfigured || !firestore) {
    throw new Error('Firebase must be configured to reject member requests.');
  }

  const accountRef = doc(firestore, COLLECTIONS.MEMBER_ACCOUNTS, uid);
  await updateDoc(accountRef, {
    status: 'rejected',
    rejectionReason: reason?.trim() || 'Application declined by Admin.',
    updatedAt: Date.now(),
  });
}

export async function suspendMemberAccount(account: MemberAccount): Promise<void> {
  if (!isFirebaseConfigured || !firestore) {
    throw new Error('Firebase must be configured to suspend member accounts.');
  }

  const now = Date.now();
  const accountRef = doc(firestore, COLLECTIONS.MEMBER_ACCOUNTS, account.uid);
  await updateDoc(accountRef, {
    status: 'suspended',
    suspendedAt: now,
    updatedAt: now,
  });

  if (account.memberId) {
    const member = await db.members.get(account.memberId);
    if (member && !member._isDeleted && member.status !== 'Inactive') {
      await DataMutationGateway.updateMember({
        ...member,
        status: 'Inactive',
        updatedAt: now,
      });
      outboxFlusher.triggerSync();
    }
  }
}

export async function reactivateMemberAccount(account: MemberAccount): Promise<void> {
  if (!isFirebaseConfigured || !firestore) {
    throw new Error('Firebase must be configured to reactivate member accounts.');
  }
  if (!account.emailVerified) {
    throw new Error('Cannot reactivate: Email is not verified.');
  }
  if (!account.memberId) {
    throw new Error('Cannot reactivate: No Member ID linked to this account.');
  }

  const now = Date.now();
  const accountRef = doc(firestore, COLLECTIONS.MEMBER_ACCOUNTS, account.uid);
  await updateDoc(accountRef, {
    status: 'approved',
    suspendedAt: null,
    updatedAt: now,
  });

  const member = await db.members.get(account.memberId);
  if (member && !member._isDeleted && member.status !== 'Active') {
    await DataMutationGateway.updateMember({
      ...member,
      status: 'Active',
      updatedAt: now,
    });
    outboxFlusher.triggerSync();
  }
}

/**
 * Keeps linked memberAccounts/{uid} profile fields in sync when Admin edits or deletes a Member.
 */
export async function syncAdminMemberEditToAccount(
  member: Member,
  options?: { deleted?: boolean }
): Promise<void> {
  if (!isFirebaseConfigured || !firestore || !member.uid) return;
  try {
    const accountRef = doc(firestore, COLLECTIONS.MEMBER_ACCOUNTS, member.uid);
    const snap = await getDoc(accountRef);
    if (!snap.exists()) return;

    const now = Date.now();
    if (options?.deleted) {
      await updateDoc(accountRef, {
        status: 'suspended',
        suspendedAt: now,
        updatedAt: now,
      });
      return;
    }

    await updateDoc(accountRef, {
      fullName: member.name,
      room: member.room,
      ...(member.hallName ? { hallName: member.hallName } : {}),
      status: member.status === 'Active' ? 'approved' : 'suspended',
      updatedAt: now,
    });
  } catch (err) {
    console.warn('[MemberAccounts] Failed to sync member edit to memberAccounts:', err);
  }
}
