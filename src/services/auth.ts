import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  updateProfile,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  onSnapshot,
  Unsubscribe,
} from 'firebase/firestore';
import { auth, firestore, ADMIN_UID, isFirebaseConfigured } from './firebase';
import { COLLECTIONS } from './firestore';
import { MemberAccount, UserRole } from '../types';
import { normalizeEmail } from './memberAccounts';

export interface AuthState {
  user: User | null;
  role: UserRole | null;
  isAdmin: boolean;
  memberAccount: MemberAccount | null;
  isLoading: boolean;
  error: string | null;
}

export interface MemberSignupInput {
  fullName: string;
  hallName: string;
  room: string;
  email: string;
  password: string;
  confirmPassword: string;
}

/**
 * Validates whether the logged-in Firebase user matches the authorized Admin UID.
 */
export function verifyIsAdmin(user: User | null): boolean {
  if (!user) return false;
  // Strict fail-closed verification: never allow any user if ADMIN_UID is not configured
  if (!ADMIN_UID || ADMIN_UID.trim().length === 0 || ADMIN_UID.includes('your-admin-uid')) {
    console.error('[Auth] VITE_FIREBASE_ADMIN_UID is not properly configured. Admin access denied.');
    return false;
  }
  return user.uid === ADMIN_UID;
}

/**
 * Sign in with email and password. Verifies Admin UID immediately.
 */
export async function adminLogin(email: string, password: string): Promise<User> {
  if (!isFirebaseConfigured || !auth) {
    throw new Error('Firebase is not configured. Please supply environment variables.');
  }

  const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
  const user = credential.user;

  if (!verifyIsAdmin(user)) {
    // If not the authorized Admin, sign out immediately to prevent unauthorized access
    await firebaseSignOut(auth);
    throw new Error('Access denied: You are not authorized as the Admin for this system.');
  }

  return user;
}

/**
 * Self-signup for new Mess Members.
 * - Creates Firebase Email/Password account.
 * - Sends Firebase Email Verification link.
 * - Creates a strictly pending `memberAccounts/{uid}` document (role='member', status='pending', memberId=null).
 */
export async function memberSignup(input: MemberSignupInput): Promise<{
  user: User;
  memberAccount: MemberAccount;
}> {
  if (!isFirebaseConfigured || !auth || !firestore) {
    throw new Error('Firebase is not configured. Cloud authentication is required for member signup.');
  }

  const fullName = input.fullName.trim();
  const hallName = input.hallName.trim();
  const room = input.room.trim();
  const email = normalizeEmail(input.email);

  if (fullName.length < 2) {
    throw new Error('Please enter your full name (at least 2 characters).');
  }
  if (hallName.length < 2) {
    throw new Error('Please enter your Hall Name.');
  }
  if (!room) {
    throw new Error('Please enter your Room Number.');
  }
  if (!email || !email.includes('@')) {
    throw new Error('Please enter a valid email address.');
  }
  if (input.password.length < 6) {
    throw new Error('Password must be at least 6 characters long.');
  }
  if (input.password !== input.confirmPassword) {
    throw new Error('Password and Confirm Password do not match.');
  }

  let credential;
  try {
    credential = await createUserWithEmailAndPassword(auth, email, input.password);
  } catch (err: any) {
    if (err?.code === 'auth/email-already-in-use') {
      throw new Error('This email address is already registered. Please sign in or use a different email.');
    }
    if (err?.code === 'auth/invalid-email') {
      throw new Error('Please enter a valid email address.');
    }
    if (err?.code === 'auth/weak-password') {
      throw new Error('Password is too weak. Please use at least 6 characters.');
    }
    throw err;
  }

  const user = credential.user;

  try {
    await updateProfile(user, { displayName: fullName });
  } catch {
    // Non-critical display name failure
  }

  try {
    await sendEmailVerification(user);
  } catch (err) {
    console.warn('[Auth] Failed to send verification email immediately:', err);
  }

  const now = Date.now();
  const pendingAccount: MemberAccount = {
    uid: user.uid,
    email,
    emailVerified: false,
    fullName,
    hallName,
    room,
    role: 'member',
    status: 'pending',
    memberId: null,
    appliedAt: now,
    updatedAt: now,
  };

  await setDoc(doc(firestore, COLLECTIONS.MEMBER_ACCOUNTS, user.uid), pendingAccount);

  return { user, memberAccount: pendingAccount };
}

/**
 * Syncs Firebase Auth's verified email status into `memberAccounts/{uid}` once verified.
 */
export async function syncEmailVerificationToAccount(user: User): Promise<MemberAccount | null> {
  if (!firestore || verifyIsAdmin(user)) return null;

  const accountRef = doc(firestore, COLLECTIONS.MEMBER_ACCOUNTS, user.uid);
  const snap = await getDoc(accountRef);
  if (!snap.exists()) return null;

  const account = snap.data() as MemberAccount;
  if (user.emailVerified && !account.emailVerified) {
    const now = Date.now();
    try {
      await updateDoc(accountRef, {
        emailVerified: true,
        updatedAt: now,
      });
      return { ...account, emailVerified: true, updatedAt: now };
    } catch (err) {
      console.warn('[Auth] Unable to sync emailVerified flag yet:', err);
    }
  }
  return account;
}

/**
 * Member login with email & password.
 */
export async function memberLogin(email: string, password: string): Promise<{
  user: User;
  memberAccount: MemberAccount | null;
}> {
  if (!isFirebaseConfigured || !auth || !firestore) {
    throw new Error('Firebase is not configured.');
  }

  const credential = await signInWithEmailAndPassword(auth, normalizeEmail(email), password);
  const user = credential.user;

  if (verifyIsAdmin(user)) {
    await firebaseSignOut(auth);
    throw new Error('This is an Admin account. Please use the "Admin Sign In" tab.');
  }

  await user.reload();
  await user.getIdToken(true);
  const refreshedUser = auth.currentUser || user;
  const memberAccount = await syncEmailVerificationToAccount(refreshedUser);

  return { user: refreshedUser, memberAccount };
}

/**
 * Sends a fresh Firebase verification email to the currently signed-in member.
 */
export async function resendMemberVerificationEmail(): Promise<void> {
  if (!auth || !auth.currentUser) {
    throw new Error('No signed-in user session found.');
  }
  await sendEmailVerification(auth.currentUser);
}

/**
 * Reloads Firebase Auth user & refreshes ID token + memberAccounts/{uid} record.
 */
export async function refreshMemberSession(): Promise<{
  user: User | null;
  memberAccount: MemberAccount | null;
}> {
  if (!auth || !auth.currentUser) {
    return { user: null, memberAccount: null };
  }
  await auth.currentUser.reload();
  await auth.currentUser.getIdToken(true);
  const refreshedUser = auth.currentUser;
  const memberAccount = await syncEmailVerificationToAccount(refreshedUser);
  return { user: refreshedUser, memberAccount };
}

/**
 * Subscribes to real-time updates for a Member's own `memberAccounts/{uid}` doc.
 */
export function subscribeToMemberAccount(
  uid: string,
  onData: (account: MemberAccount | null) => void
): Unsubscribe {
  if (!isFirebaseConfigured || !firestore || !uid) {
    onData(null);
    return () => {};
  }

  const accountRef = doc(firestore, COLLECTIONS.MEMBER_ACCOUNTS, uid);
  return onSnapshot(
    accountRef,
    (snap) => {
      onData(snap.exists() ? (snap.data() as MemberAccount) : null);
    },
    (err) => {
      console.warn('[Auth] MemberAccount subscription error:', err);
      onData(null);
    }
  );
}

/**
 * Sign out the current user (Admin or Member).
 */
export async function adminLogout(): Promise<void> {
  if (auth) {
    await firebaseSignOut(auth);
  }
}

/**
 * Listen to Firebase Auth state changes for both Admin and Member roles.
 */
export function subscribeToAuthState(
  callback: (user: User | null, isAdmin: boolean, role: UserRole | null) => void
): () => void {
  if (!isFirebaseConfigured || !auth) {
    callback(null, false, null);
    return () => {};
  }

  return onAuthStateChanged(auth, async (user) => {
    if (!user) {
      callback(null, false, null);
      return;
    }

    const isAdmin = verifyIsAdmin(user);
    if (isAdmin) {
      callback(user, true, 'admin');
      return;
    }

    // Authenticated non-admin user -> Member flow
    try {
      await syncEmailVerificationToAccount(user);
    } catch {
      // Safe fallback; real-time subscriber will read latest state
    }
    callback(user, false, 'member');
  });
}
