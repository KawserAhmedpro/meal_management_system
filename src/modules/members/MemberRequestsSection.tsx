import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import {
  approveMemberApplication,
  rejectMemberApplication,
  suspendMemberAccount,
  reactivateMemberAccount,
  subscribeToAllMemberAccounts,
} from '../../services/memberAccounts';
import { MemberAccount } from '../../types';
import { Card, CardHeader, CardContent } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import {
  UserCheck,
  UserPlus,
  Mail,
  Building,
  DoorClosed,
  CheckCircle2,
  XCircle,
  Ban,
  RotateCcw,
  AlertCircle,
  Clock,
  ShieldCheck,
} from 'lucide-react';
import { formatDate } from '../../utils/formatters';

export const MemberRequestsSection: React.FC = () => {
  const { user, isAdmin, isFirebaseConfigured } = useAuth();
  const [accounts, setAccounts] = useState<MemberAccount[]>([]);
  const [activeTab, setActiveTab] = useState<'pending' | 'approved' | 'other'>('pending');
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  useEffect(() => {
    if (!isFirebaseConfigured || !isAdmin || !user) {
      setAccounts([]);
      return;
    }

    const unsub = subscribeToAllMemberAccounts(
      (list) => setAccounts(list),
      (err) => setFeedback({ type: 'error', msg: `Could not load member requests: ${err.message}` })
    );
    return () => unsub();
  }, [isFirebaseConfigured, isAdmin, user]);

  const pendingAccounts = accounts.filter((a) => a.status === 'pending');
  const approvedAccounts = accounts.filter((a) => a.status === 'approved');
  const otherAccounts = accounts.filter((a) => a.status === 'rejected' || a.status === 'suspended');

  const handleApprove = async (account: MemberAccount) => {
    if (!user) return;
    setBusyUid(account.uid);
    setFeedback(null);
    try {
      const created = await approveMemberApplication(account, user.uid);
      setFeedback({
        type: 'success',
        msg: `Approved ${account.fullName} (${account.email}) and assigned Member ID ${created.id}.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        msg: err.message || 'Failed to approve application.',
      });
    } finally {
      setBusyUid(null);
    }
  };

  const handleReject = async (account: MemberAccount) => {
    setBusyUid(account.uid);
    setFeedback(null);
    try {
      await rejectMemberApplication(account.uid);
      setFeedback({
        type: 'success',
        msg: `Rejected application for ${account.fullName} (${account.email}).`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        msg: err.message || 'Failed to reject application.',
      });
    } finally {
      setBusyUid(null);
    }
  };

  const handleSuspend = async (account: MemberAccount) => {
    setBusyUid(account.uid);
    setFeedback(null);
    try {
      await suspendMemberAccount(account);
      setFeedback({
        type: 'success',
        msg: `Suspended member account for ${account.fullName}.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        msg: err.message || 'Failed to suspend member account.',
      });
    } finally {
      setBusyUid(null);
    }
  };

  const handleReactivate = async (account: MemberAccount) => {
    setBusyUid(account.uid);
    setFeedback(null);
    try {
      await reactivateMemberAccount(account);
      setFeedback({
        type: 'success',
        msg: `Reactivated member account for ${account.fullName}.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        msg: err.message || 'Failed to reactivate member account.',
      });
    } finally {
      setBusyUid(null);
    }
  };

  const displayedList =
    activeTab === 'pending'
      ? pendingAccounts
      : activeTab === 'approved'
      ? approvedAccounts
      : otherAccounts;

  return (
    <Card className="border-slate-200/90 shadow-subtle">
      <CardHeader
        title="Member Signup Requests"
        subtitle="Review email-verified member self-registrations, approve accounts, or manage suspended borders"
        action={
          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => setActiveTab('pending')}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                activeTab === 'pending'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Clock className="w-3.5 h-3.5 text-amber-600" />
              Pending ({pendingAccounts.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('approved')}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                activeTab === 'approved'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
              Approved ({approvedAccounts.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('other')}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                activeTab === 'other'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Ban className="w-3.5 h-3.5 text-rose-500" />
              Suspended / Rejected ({otherAccounts.length})
            </button>
          </div>
        }
      />

      <CardContent className="space-y-4">
        {feedback && (
          <div
            className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <span className="flex items-center gap-2 font-medium">
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              {feedback.msg}
            </span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-[11px] font-bold underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {!isFirebaseConfigured || !isAdmin ? (
          <div className="p-6 text-center text-xs text-slate-500 bg-slate-50 rounded-2xl border border-slate-200">
            Sign in as Cloud Admin to manage Member Signup Requests.
          </div>
        ) : displayedList.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400 bg-slate-50/70 rounded-2xl border border-dashed border-slate-200">
            {activeTab === 'pending'
              ? 'No pending member signup requests right now.'
              : activeTab === 'approved'
              ? 'No self-registered members approved yet.'
              : 'No suspended or rejected member accounts.'}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Applicant</th>
                  <th className="py-3 px-4">Hall &amp; Room</th>
                  <th className="py-3 px-4">Email Verification</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedList.map((acc) => {
                  const isBusy = busyUid === acc.uid;
                  const appliedDateStr = acc.appliedAt
                    ? formatDate(new Date(acc.appliedAt).toISOString().split('T')[0])
                    : '-';

                  return (
                    <tr key={acc.uid} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">{acc.fullName}</div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                          <Mail className="w-3 h-3 text-slate-400" />
                          {acc.email}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          Applied: {appliedDateStr}
                          {acc.memberId ? ` • ID: ${acc.memberId}` : ''}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1 text-slate-700 font-medium">
                          <Building className="w-3.5 h-3.5 text-slate-400" />
                          {acc.hallName}
                        </div>
                        <div className="flex items-center gap-1 text-slate-600 font-mono text-[11px] mt-0.5">
                          <DoorClosed className="w-3.5 h-3.5 text-slate-400" />
                          {acc.room}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        {acc.emailVerified ? (
                          <Badge variant="success" size="sm">
                            <ShieldCheck className="w-3 h-3 mr-1" />
                            Verified
                          </Badge>
                        ) : (
                          <Badge variant="warning" size="sm">
                            Unverified
                          </Badge>
                        )}
                      </td>

                      <td className="py-3.5 px-4">
                        <Badge
                          variant={
                            acc.status === 'approved'
                              ? 'success'
                              : acc.status === 'pending'
                              ? 'info'
                              : 'danger'
                          }
                          size="sm"
                        >
                          {acc.status.toUpperCase()}
                        </Badge>
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          {acc.status === 'pending' && (
                            <>
                              <Button
                                size="sm"
                                variant="primary"
                                disabled={!acc.emailVerified || isBusy}
                                isLoading={isBusy}
                                onClick={() => handleApprove(acc)}
                                title={
                                  acc.emailVerified
                                    ? 'Approve application & create member profile'
                                    : 'Applicant must verify email before approval'
                                }
                                icon={<UserPlus className="w-3.5 h-3.5" />}
                              >
                                Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={isBusy}
                                onClick={() => handleReject(acc)}
                                className="text-rose-600 border-rose-200 hover:bg-rose-50"
                                icon={<XCircle className="w-3.5 h-3.5" />}
                              >
                                Reject
                              </Button>
                            </>
                          )}

                          {acc.status === 'approved' && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={isBusy}
                              isLoading={isBusy}
                              onClick={() => handleSuspend(acc)}
                              className="text-amber-700 border-amber-200 hover:bg-amber-50"
                              icon={<Ban className="w-3.5 h-3.5" />}
                            >
                              Suspend
                            </Button>
                          )}

                          {acc.status === 'suspended' && acc.memberId && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={isBusy || !acc.emailVerified}
                              isLoading={isBusy}
                              onClick={() => handleReactivate(acc)}
                              className="text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                              icon={<RotateCcw className="w-3.5 h-3.5" />}
                            >
                              Reactivate
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
};
