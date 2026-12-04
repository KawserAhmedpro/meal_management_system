import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { User } from 'firebase/auth';
import {
  adminLogin,
  adminLogout,
  memberLogin,
  memberSignup,
  MemberSignupInput,
  refreshMemberSession,
  resendMemberVerificationEmail,
  subscribeToAuthState,
  subscribeToMemberAccount,
  verifyIsAdmin,
} from '../services/auth';
import { isFirebaseConfigured, getFirebaseConfigStatus } from '../services/firebase';
import { resetServerTimeCalibration } from '../services/serverTime';
import { MemberAccount, UserRole } from '../types';

interface AuthContextType {
  user: User | null;
  role: UserRole | null;
  isAdmin: boolean;
  isApprovedMember: boolean;
  memberAccount: MemberAccount | null;
  isLoading: boolean;
  isFirebaseConfigured: boolean;
  missingConfigKeys: string[];
  login: (email: string, pass: string) => Promise<void>;
  signupMember: (input: MemberSignupInput) => Promise<MemberAccount>;
  loginMember: (email: string, pass: string) => Promise<MemberAccount | null>;
  resendVerification: () => Promise<void>;
  refreshMemberStatus: () => Promise<MemberAccount | null>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<UserRole | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [memberAccount, setMemberAccount] = useState<MemberAccount | null>(null);
  const [isMemberDocLoaded, setIsMemberDocLoaded] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(isFirebaseConfigured);

  const configStatus = getFirebaseConfigStatus();

  useEffect(() => {
    if (!isFirebaseConfigured) {
      setIsLoading(false);
      return;
    }

    const unsubscribe = subscribeToAuthState((currentUser, adminFlag, userRole) => {
      setUser(currentUser);
      setIsAdmin(adminFlag);
      setRole(userRole);
      if (!currentUser || adminFlag) {
        setMemberAccount(null);
        setIsMemberDocLoaded(true);
        setIsLoading(false);
      } else {
        setIsMemberDocLoaded(false);
      }
    });

    return unsubscribe;
  }, []);

  // Subscribe to Member's own account document when signed in as a Member
  useEffect(() => {
    if (!isFirebaseConfigured || !user || isAdmin) {
      return;
    }

    const unsub = subscribeToMemberAccount(user.uid, (acc) => {
      setMemberAccount(acc);
      setIsMemberDocLoaded(true);
      setIsLoading(false);
    });

    return unsub;
  }, [user, isAdmin]);

  const login = async (email: string, pass: string) => {
    setIsLoading(true);
    try {
      const loggedUser = await adminLogin(email, pass);
      setUser(loggedUser);
      const adminFlag = verifyIsAdmin(loggedUser);
      setIsAdmin(adminFlag);
      setRole(adminFlag ? 'admin' : null);
      setMemberAccount(null);
    } finally {
      setIsLoading(false);
    }
  };

  const signupMember = async (input: MemberSignupInput): Promise<MemberAccount> => {
    const { user: signedUpUser, memberAccount: pendingAcc } = await memberSignup(input);
    setUser(signedUpUser);
    setIsAdmin(false);
    setRole('member');
    setMemberAccount(pendingAcc);
    setIsMemberDocLoaded(true);
    return pendingAcc;
  };

  const loginMember = async (email: string, pass: string): Promise<MemberAccount | null> => {
    setIsLoading(true);
    try {
      const { user: loggedUser, memberAccount: acc } = await memberLogin(email, pass);
      setUser(loggedUser);
      setIsAdmin(false);
      setRole('member');
      setMemberAccount(acc);
      setIsMemberDocLoaded(true);
      return acc;
    } finally {
      setIsLoading(false);
    }
  };

  const resendVerification = async () => {
    await resendMemberVerificationEmail();
  };

  const refreshMemberStatus = useCallback(async (): Promise<MemberAccount | null> => {
    const { user: refreshedUser, memberAccount: refreshedAcc } = await refreshMemberSession();
    if (refreshedUser) {
      setUser({ ...refreshedUser } as User);
    }
    if (refreshedAcc) {
      setMemberAccount(refreshedAcc);
    }
    return refreshedAcc;
  }, []);

  const logout = async () => {
    setIsLoading(true);
    try {
      await adminLogout();
      resetServerTimeCalibration();
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.removeItem('dms_local_access_granted');
      }
      setUser(null);
      setRole(null);
      setIsAdmin(false);
      setMemberAccount(null);
      setIsMemberDocLoaded(false);
    } finally {
      setIsLoading(false);
    }
  };

  const isApprovedMember = Boolean(
    user &&
      !isAdmin &&
      role === 'member' &&
      user.emailVerified &&
      memberAccount &&
      memberAccount.role === 'member' &&
      memberAccount.status === 'approved' &&
      memberAccount.memberId
  );

  const effectiveLoading = isLoading || (Boolean(user && !isAdmin) && !isMemberDocLoaded);

  return (
    <AuthContext.Provider
      value={{
        user,
        role,
        isAdmin,
        isApprovedMember,
        memberAccount,
        isLoading: effectiveLoading,
        isFirebaseConfigured,
        missingConfigKeys: configStatus.missingKeys,
        login,
        signupMember,
        loginMember,
        resendVerification,
        refreshMemberStatus,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
