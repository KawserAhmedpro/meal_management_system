import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import {
  Utensils,
  Shield,
  Lock,
  Mail,
  AlertCircle,
  ArrowRight,
  Database,
  User,
  UserPlus,
  Building,
  DoorClosed,
  CheckCircle2,
  Clock,
  RefreshCw,
  LogOut,
  XCircle,
  Ban,
} from 'lucide-react';

export const LoginPage: React.FC = () => {
  const {
    user,
    isAdmin,
    isApprovedMember,
    memberAccount,
    login,
    signupMember,
    loginMember,
    resendVerification,
    refreshMemberStatus,
    logout,
    isFirebaseConfigured,
    missingConfigKeys,
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [portalMode, setPortalMode] = useState<'member' | 'admin'>('member');
  const [memberTab, setMemberTab] = useState<'signin' | 'signup'>('signin');

  // Admin form state
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');

  // Member Sign In state
  const [memberEmail, setMemberEmail] = useState('');
  const [memberPassword, setMemberPassword] = useState('');

  // Member Sign Up state (6 required fields, no Member ID required)
  const [fullName, setFullName] = useState('');
  const [hallName, setHallName] = useState('Omar Ekushe Hall');
  const [roomNumber, setRoomNumber] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const from = (location.state as any)?.from?.pathname;

  // Automatic redirect once authenticated & authorized
  useEffect(() => {
    if (user && isAdmin) {
      const target = from && from !== '/login' && from !== '/member' ? from : '/';
      navigate(target, { replace: true });
    } else if (user && isApprovedMember) {
      navigate('/member', { replace: true });
    }
  }, [user, isAdmin, isApprovedMember, navigate, from]);

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminEmail || !adminPassword) {
      setErrorMessage('Please enter both admin email and password.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    setInfoMessage(null);

    try {
      await login(adminEmail, adminPassword);
      const target = from && from !== '/login' && from !== '/member' ? from : '/';
      navigate(target, { replace: true });
    } catch (err: any) {
      console.error('Admin login error:', err);
      if (
        err.code === 'auth/invalid-credential' ||
        err.code === 'auth/wrong-password' ||
        err.code === 'auth/user-not-found'
      ) {
        setErrorMessage('Invalid admin email or password.');
      } else {
        setErrorMessage(err.message || 'Authentication failed. Please verify credentials.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleMemberSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberEmail || !memberPassword) {
      setErrorMessage('Please enter your email and password.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    setInfoMessage(null);

    try {
      await loginMember(memberEmail, memberPassword);
    } catch (err: any) {
      console.error('Member login error:', err);
      if (
        err.code === 'auth/invalid-credential' ||
        err.code === 'auth/wrong-password' ||
        err.code === 'auth/user-not-found'
      ) {
        setErrorMessage('Invalid email or password.');
      } else {
        setErrorMessage(err.message || 'Member sign in failed.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleMemberSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setInfoMessage(null);

    if (signupPassword !== confirmPassword) {
      setErrorMessage('Password and Confirm Password do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      await signupMember({
        fullName,
        hallName,
        room: roomNumber,
        email: signupEmail,
        password: signupPassword,
        confirmPassword,
      });
      setInfoMessage(
        'Account created! A verification email has been sent to your email address. Verify your email first, then wait for Admin approval.'
      );
    } catch (err: any) {
      console.error('Member signup error:', err);
      setErrorMessage(err.message || 'Failed to register member account.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    setErrorMessage(null);
    setInfoMessage(null);
    setIsSubmitting(true);
    try {
      await resendVerification();
      setInfoMessage('Verification email sent again! Please check your Inbox and Spam folder.');
    } catch (err: any) {
      setErrorMessage(err.message || 'Could not resend verification email.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRefreshMemberStatus = async () => {
    setErrorMessage(null);
    setInfoMessage(null);
    setIsSubmitting(true);
    try {
      await refreshMemberStatus();
    } catch (err: any) {
      setErrorMessage(err.message || 'Could not refresh status.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Signed-in non-admin user waiting for email verification / Admin approval / rejected / suspended
  if (user && !isAdmin && !isApprovedMember) {
    const isVerified = user.emailVerified;
    const status = memberAccount?.status || 'pending';

    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 sm:p-6 text-slate-100">
        <div className="w-full max-w-md space-y-6">
          <div className="text-center space-y-2">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-500 shadow-xl shadow-emerald-950/50 mb-2">
              <Utensils className="w-7 h-7 text-white" />
            </div>
            <h1 className="text-2xl font-black text-white tracking-tight">DINING MANAGEMENT SYSTEM</h1>
            <p className="text-xs text-slate-400 font-medium">Member Account Status</p>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-5">
            {errorMessage && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div className="flex-1 leading-relaxed">{errorMessage}</div>
              </div>
            )}

            {infoMessage && (
              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div className="flex-1 leading-relaxed">{infoMessage}</div>
              </div>
            )}

            {!isVerified ? (
              <div className="space-y-4">
                <div className="flex items-center gap-3 p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30">
                  <Mail className="w-6 h-6 text-amber-400 shrink-0" />
                  <div>
                    <h2 className="text-sm font-bold text-amber-200">Verify Your Email Address</h2>
                    <p className="text-xs text-amber-300/90 mt-1 leading-relaxed">
                      We sent a verification link to <strong>{user.email}</strong>. Please verify your email before Admin can approve your account.
                    </p>
                  </div>
                </div>

                <div className="flex flex-col gap-2.5">
                  <button
                    type="button"
                    onClick={handleRefreshMemberStatus}
                    disabled={isSubmitting}
                    className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl transition flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-4 h-4 ${isSubmitting ? 'animate-spin' : ''}`} />
                    I&apos;ve Verified My Email — Check Status
                  </button>

                  <button
                    type="button"
                    onClick={handleResendVerification}
                    disabled={isSubmitting}
                    className="w-full py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs rounded-xl border border-slate-700 transition disabled:opacity-50"
                  >
                    Resend Verification Email
                  </button>
                </div>
              </div>
            ) : status === 'rejected' ? (
              <div className="space-y-4">
                <div className="flex items-start gap-3 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30">
                  <XCircle className="w-6 h-6 text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-sm font-bold text-rose-200">Signup Request Declined</h2>
                    <p className="text-xs text-rose-300/90 mt-1 leading-relaxed">
                      {memberAccount?.rejectionReason || 'Your membership application was declined by the Mess Admin.'}
                    </p>
                  </div>
                </div>
              </div>
            ) : status === 'suspended' ? (
              <div className="space-y-4">
                <div className="flex items-start gap-3 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30">
                  <Ban className="w-6 h-6 text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-sm font-bold text-rose-200">Account Suspended / Inactive</h2>
                    <p className="text-xs text-rose-300/90 mt-1 leading-relaxed">
                      Your member account is currently suspended or deactivated. Please contact the Mess Admin for assistance.
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-start gap-3 p-4 rounded-2xl bg-blue-500/10 border border-blue-500/30">
                  <Clock className="w-6 h-6 text-blue-400 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-sm font-bold text-blue-200">Pending Admin Approval</h2>
                    <p className="text-xs text-blue-200/80 mt-1 leading-relaxed">
                      Your email is verified! Your application is waiting for Mess Admin approval. Meal controls will unlock once approved.
                    </p>
                  </div>
                </div>

                {memberAccount && (
                  <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Full Name:</span>
                      <span className="font-semibold text-white">{memberAccount.fullName}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Hall:</span>
                      <span className="font-semibold text-white">{memberAccount.hallName}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Room:</span>
                      <span className="font-semibold text-white">{memberAccount.room}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Email:</span>
                      <span className="font-semibold text-emerald-400">{memberAccount.email} ✓ Verified</span>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleRefreshMemberStatus}
                  disabled={isSubmitting}
                  className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl transition flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${isSubmitting ? 'animate-spin' : ''}`} />
                  Check Approval Status
                </button>
              </div>
            )}

            <div className="pt-4 border-t border-slate-800 flex items-center justify-between">
              <Link
                to="/public"
                className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 transition"
              >
                Open Public Portal →
              </Link>
              <button
                type="button"
                onClick={logout}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-rose-400 transition"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 sm:p-6 text-slate-100">
      <div className="w-full max-w-md space-y-6">
        {/* Brand / Header */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-500 shadow-xl shadow-emerald-950/50 mb-2">
            <Utensils className="w-7 h-7 text-white" />
          </div>
          <h1 className="text-2xl font-black text-white tracking-tight">DINING MANAGEMENT SYSTEM</h1>
          <p className="text-xs text-slate-400 font-medium">Cloud-Synchronized Mess &amp; Member Portal</p>
        </div>

        {/* Configuration Notice if Firebase environment is missing */}
        {!isFirebaseConfigured && (
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs space-y-2">
            <div className="flex items-center gap-2 font-bold text-amber-200">
              <Database className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Firebase Environment Not Configured</span>
            </div>
            <p className="leading-relaxed text-amber-300/90">
              The application is currently running in local-only mode. To enable cloud sync and authentication,
              add your Firebase configuration in your environment:
            </p>
            <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-amber-400 font-mono">
              {missingConfigKeys.map((k) => (
                <li key={k}>{k}</li>
              ))}
            </ul>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => {
                  sessionStorage.setItem('dms_local_access_granted', 'true');
                  navigate('/');
                }}
                className="w-full py-2 px-3 bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold rounded-xl transition text-xs flex items-center justify-center gap-1.5"
              >
                Continue in Local IndexedDB Mode
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Separated Role Switcher: Member vs Admin */}
        <div className="bg-slate-900/90 border border-slate-800 p-1.5 rounded-2xl grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => {
              setPortalMode('member');
              setErrorMessage(null);
              setInfoMessage(null);
            }}
            className={`py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition ${
              portalMode === 'member'
                ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-950/50'
                : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
            }`}
          >
            <User className="w-4 h-4" />
            Member Portal / Signup
          </button>

          <button
            type="button"
            onClick={() => {
              setPortalMode('admin');
              setErrorMessage(null);
              setInfoMessage(null);
            }}
            className={`py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition ${
              portalMode === 'admin'
                ? 'bg-slate-800 text-white border border-slate-700 shadow-lg'
                : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
            }`}
          >
            <Shield className="w-4 h-4 text-emerald-400" />
            Admin Login
          </button>
        </div>

        {/* Auth Card */}
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl relative overflow-hidden">
          {errorMessage && (
            <div className="mb-5 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="flex-1 leading-relaxed">{errorMessage}</div>
            </div>
          )}

          {infoMessage && (
            <div className="mb-5 p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div className="flex-1 leading-relaxed">{infoMessage}</div>
            </div>
          )}

          {portalMode === 'admin' ? (
            <>
              <div className="flex items-center justify-between pb-4 border-b border-slate-800/80 mb-6">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-400">
                    <Shield className="w-4 h-4" />
                  </div>
                  <span className="text-sm font-bold text-white tracking-tight">Admin Sign In</span>
                </div>
                <span className="text-[10px] font-mono tracking-wider uppercase px-2.5 py-1 rounded-full bg-slate-800 text-slate-300 font-semibold border border-slate-700/60">
                  Authorized Only
                </span>
              </div>

              <form onSubmit={handleAdminSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Admin Email Address
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                      <Mail className="w-4 h-4" />
                    </div>
                    <input
                      type="email"
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      placeholder="admin@yourmess.com"
                      required
                      disabled={isSubmitting}
                      className="w-full pl-10 pr-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition disabled:opacity-50"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                      <Lock className="w-4 h-4" />
                    </div>
                    <input
                      type="password"
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      placeholder="••••••••••••"
                      required
                      disabled={isSubmitting}
                      className="w-full pl-10 pr-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition disabled:opacity-50"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting || !isFirebaseConfigured}
                  className="w-full mt-2 py-3 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-sm rounded-xl shadow-lg shadow-emerald-950/40 transition active:scale-[0.99] disabled:opacity-50 disabled:pointer-events-none flex items-center justify-center gap-2"
                >
                  {isSubmitting ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      <span>Signing In...</span>
                    </>
                  ) : (
                    <>
                      <span>Sign In as Admin</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
            </>
          ) : (
            <>
              {/* Member Sign In / Member Self-Signup sub-tabs */}
              <div className="flex items-center justify-between pb-4 border-b border-slate-800/80 mb-5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMemberTab('signin');
                      setErrorMessage(null);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                      memberTab === 'signin'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Member Login
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMemberTab('signup');
                      setErrorMessage(null);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                      memberTab === 'signup'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Member Signup
                  </button>
                </div>
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700/60">
                  Member Role
                </span>
              </div>

              {memberTab === 'signin' ? (
                <form onSubmit={handleMemberSignIn} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                      Member Email Address
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                        <Mail className="w-4 h-4" />
                      </div>
                      <input
                        type="email"
                        value={memberEmail}
                        onChange={(e) => setMemberEmail(e.target.value)}
                        placeholder="student@example.com"
                        required
                        disabled={isSubmitting}
                        className="w-full pl-10 pr-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition disabled:opacity-50"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                      Password
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                        <Lock className="w-4 h-4" />
                      </div>
                      <input
                        type="password"
                        value={memberPassword}
                        onChange={(e) => setMemberPassword(e.target.value)}
                        placeholder="••••••••••••"
                        required
                        disabled={isSubmitting}
                        className="w-full pl-10 pr-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition disabled:opacity-50"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting || !isFirebaseConfigured}
                    className="w-full mt-2 py-3 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-sm rounded-xl shadow-lg shadow-emerald-950/40 transition active:scale-[0.99] disabled:opacity-50 disabled:pointer-events-none flex items-center justify-center gap-2"
                  >
                    {isSubmitting ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        <span>Signing In...</span>
                      </>
                    ) : (
                      <>
                        <span>Sign In as Member</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>

                  <p className="text-[11px] text-center text-slate-400">
                    New border?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setMemberTab('signup');
                        setErrorMessage(null);
                      }}
                      className="text-emerald-400 hover:underline font-semibold"
                    >
                      Register for a Member account
                    </button>
                  </p>
                </form>
              ) : (
                <form onSubmit={handleMemberSignUp} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Full Name *
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                        <User className="w-4 h-4" />
                      </div>
                      <input
                        type="text"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="e.g. Tariqul Islam"
                        required
                        disabled={isSubmitting}
                        className="w-full pl-10 pr-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        Hall Name *
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-500">
                          <Building className="w-3.5 h-3.5" />
                        </div>
                        <input
                          type="text"
                          value={hallName}
                          onChange={(e) => setHallName(e.target.value)}
                          placeholder="Omar Ekushe Hall"
                          required
                          disabled={isSubmitting}
                          className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        Room Number *
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-500">
                          <DoorClosed className="w-3.5 h-3.5" />
                        </div>
                        <input
                          type="text"
                          value={roomNumber}
                          onChange={(e) => setRoomNumber(e.target.value)}
                          placeholder="e.g. 205 or ROOM-205"
                          required
                          disabled={isSubmitting}
                          className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Email Address *
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                        <Mail className="w-4 h-4" />
                      </div>
                      <input
                        type="email"
                        value={signupEmail}
                        onChange={(e) => setSignupEmail(e.target.value)}
                        placeholder="student@example.com"
                        required
                        disabled={isSubmitting}
                        className="w-full pl-10 pr-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        Password *
                      </label>
                      <input
                        type="password"
                        value={signupPassword}
                        onChange={(e) => setSignupPassword(e.target.value)}
                        placeholder="Min 6 chars"
                        minLength={6}
                        required
                        disabled={isSubmitting}
                        className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        Confirm Password *
                      </label>
                      <input
                        type="password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Repeat password"
                        minLength={6}
                        required
                        disabled={isSubmitting}
                        className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting || !isFirebaseConfigured}
                    className="w-full mt-2 py-3 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-sm rounded-xl shadow-lg shadow-emerald-950/40 transition active:scale-[0.99] disabled:opacity-50 disabled:pointer-events-none flex items-center justify-center gap-2"
                  >
                    {isSubmitting ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        <span>Creating Account...</span>
                      </>
                    ) : (
                      <>
                        <span>Submit Member Signup</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>

                  <p className="text-[11px] text-slate-400 leading-relaxed text-center">
                    Email verification and Admin approval are required before you can access meal controls.
                  </p>
                </form>
              )}
            </>
          )}

          <div className="mt-6 pt-4 border-t border-slate-800/80 text-center space-y-2">
            <Link
              to="/public"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 hover:text-emerald-300 transition"
            >
              <span>Looking for Member Dining Updates? Open Public Portal →</span>
            </Link>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Public signup only creates Member applications. Admin access is strictly restricted.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
