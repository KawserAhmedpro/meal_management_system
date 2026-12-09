import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { MealEntry, MealStatus } from '../../types';
import {
  addDaysToDateString,
  formatDhakaDateTime,
  getDhakaDateString,
  getMealDeadlineDisplay,
  getRemainingTimeLabel,
  getTomorrowDhakaDateString,
  isMealLockedForMember,
} from '../../utils/mealDeadline';
import {
  getTrustedServerNowMs,
  isServerTimeSynced,
  syncTrustedServerTime,
} from '../../services/serverTime';
import { subscribeToPublicMeta } from '../../services/publicPortal';
import { PublicPortalMeta } from '../../types/publicPortal';
import { SyncStatusIndicator } from '../../components/layout/SyncStatusIndicator';
import { Badge } from '../../components/ui/Badge';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import {
  UtensilsCrossed,
  User,
  Mail,
  Building,
  DoorClosed,
  Clock,
  Lock,
  CheckCircle2,
  AlertCircle,
  CalendarOff,
  LogOut,
  Globe,
  RefreshCw,
  Phone,
  Megaphone,
} from 'lucide-react';
import { formatDate } from '../../utils/formatters';

export const MemberDashboardPage: React.FC = () => {
  const { user, memberAccount, logout } = useAuth();
  const { saveOwnMemberMealEntry, pendingWritesCount } = useData();

  const memberId = memberAccount?.memberId || '';

  // Scoped Dexie queries strictly limited to THIS Member's profile, meals, and mess closures
  const ownMember = useLiveQuery(
    () => (memberId ? db.members.get(memberId) : Promise.resolve(undefined)),
    [memberId]
  );

  const ownMealEntries =
    useLiveQuery(
      () =>
        memberId
          ? db.mealEntries
              .where('memberId')
              .equals(memberId)
              .filter((m) => !m._isDeleted)
              .toArray()
          : Promise.resolve([]),
      [memberId]
    ) || [];

  const closures =
    useLiveQuery(() => db.dailyClosures.filter((c) => !c._isDeleted).toArray(), []) || [];

  const [serverNowMs, setServerNowMs] = useState<number>(() => getTrustedServerNowMs());
  const [serverClockSynced, setServerClockSynced] = useState<boolean>(() => isServerTimeSynced());
  const [savingDate, setSavingDate] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);
  const [portalMeta, setPortalMeta] = useState<PublicPortalMeta | null>(null);

  // Subscribe to public_portal/meta for Manager Contact & Admin Announcements
  useEffect(() => {
    const unsub = subscribeToPublicMeta((meta) => {
      setPortalMeta(meta);
    });
    return () => unsub();
  }, []);

  // Calibrate server time on load and keep UI ticking against monotonic delta
  useEffect(() => {
    let mounted = true;
    const calibrate = async () => {
      if (user?.uid && navigator.onLine) {
        const res = await syncTrustedServerTime(user.uid);
        if (mounted) {
          setServerNowMs(res.serverNowMs);
          setServerClockSynced(res.isSynced);
        }
      }
    };
    calibrate();

    const interval = setInterval(() => {
      if (mounted) {
        setServerNowMs(getTrustedServerNowMs());
        setServerClockSynced(isServerTimeSynced());
      }
    }, 10_000);

    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, [user?.uid]);

  const todayDhaka = getDhakaDateString(serverNowMs);
  const tomorrowDhaka = getTomorrowDhakaDateString(serverNowMs);

  // Build upcoming selectable schedule (Today + next 5 days)
  const scheduleDates = useMemo(() => {
    const dates: string[] = [];
    for (let i = 0; i <= 5; i++) {
      dates.push(addDaysToDateString(todayDhaka, i));
    }
    return dates;
  }, [todayDhaka]);

  const mealByDate = useMemo(() => {
    const map = new Map<string, MealEntry>();
    for (const entry of ownMealEntries) {
      map.set(entry.date, entry);
    }
    return map;
  }, [ownMealEntries]);

  const closureByDate = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of closures) {
      if (c.status === 'FULL_OFF') {
        map.set(c.date, c.reason || 'Mess Closed');
      }
    }
    return map;
  }, [closures]);

  const todayEntry = mealByDate.get(todayDhaka);
  const todayClosureReason = closureByDate.get(todayDhaka);
  const todayEffectiveStatus: MealStatus = todayClosureReason
    ? 'OFF'
    : todayEntry?.type || 'Blank';
  const todayEffectiveCount = todayClosureReason ? 0 : todayEntry?.count || 0;
  const isTodayLocked = isMealLockedForMember(todayDhaka, serverNowMs);

  const currentMonthStr = todayDhaka.substring(0, 7);
  const monthMealsHistory = useMemo(() => {
    return [...ownMealEntries]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 31);
  }, [ownMealEntries]);

  const totalCurrentMonthMeals = useMemo(() => {
    let sum = 0;
    for (const entry of ownMealEntries) {
      if (entry.month === currentMonthStr && !closureByDate.has(entry.date)) {
        sum += entry.count || 0;
      }
    }
    return sum;
  }, [ownMealEntries, currentMonthStr, closureByDate]);

  const handleSetMealStatus = async (date: string, status: MealStatus) => {
    setFeedback(null);
    setSavingDate(date);
    try {
      await saveOwnMemberMealEntry(date, status);
      const countLabel = status === 'ON' ? 1 : status === 'Double' ? 2 : 0;
      setFeedback({
        type: 'success',
        msg: navigator.onLine
          ? `Meal for ${formatDate(date)} updated to ${status} (${countLabel}) and synced to cloud.`
          : `Meal for ${formatDate(date)} saved locally as ${status} (${countLabel}). Will sync when online.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        msg: err.message || 'Unable to update meal status.',
      });
    } finally {
      setSavingDate(null);
    }
  };

  const displayName = ownMember?.name || memberAccount?.fullName || 'Member';
  const displayHall = ownMember?.hallName || memberAccount?.hallName || 'Omar Ekushe Hall';
  const displayRoom = ownMember?.room || memberAccount?.room || '-';
  const displayEmail = ownMember?.email || memberAccount?.email || user?.email || '-';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-500 text-white flex items-center justify-center shadow-sm shrink-0">
            <UtensilsCrossed className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
              Member Meal Portal
            </h1>
            <p className="text-[11px] text-slate-500 truncate">{displayHall}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <SyncStatusIndicator />
          <Link
            to="/public"
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 transition"
          >
            <Globe className="w-3.5 h-3.5" />
            Public Portal
          </Link>
          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-rose-50 hover:text-rose-700 text-slate-700 border border-slate-200 transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto p-4 sm:p-6 space-y-6">
        {/* Member Profile Card (Read-Only) */}
        <div className="bg-gradient-to-r from-slate-900 via-slate-850 to-slate-800 rounded-3xl p-6 text-white shadow-xl relative overflow-hidden">
          <div className="absolute -right-12 -bottom-12 w-56 h-56 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                  Approved Member • {memberId}
                </span>
                <span className="text-[11px] text-slate-400">Read-Only Profile</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-black tracking-tight flex items-center gap-2.5">
                <User className="w-6 h-6 text-emerald-400 shrink-0" />
                {displayName}
              </h2>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-300 pt-1">
                <span className="flex items-center gap-1.5">
                  <Building className="w-3.5 h-3.5 text-emerald-400" />
                  {displayHall}
                </span>
                <span className="flex items-center gap-1.5 font-mono font-semibold text-white">
                  <DoorClosed className="w-3.5 h-3.5 text-emerald-400" />
                  {displayRoom}
                </span>
                <span className="flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-emerald-400" />
                  {displayEmail}
                </span>
                {(() => {
                  const contactNum =
                    portalMeta?.managerContact !== undefined && portalMeta?.managerContact !== null
                      ? portalMeta.managerContact.trim()
                      : '01792468805';
                  if (!contactNum) return null;
                  return (
                    <a
                      href={`tel:${contactNum}`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 font-mono font-semibold transition"
                    >
                      <Phone className="w-3.5 h-3.5 text-emerald-400" />
                      Manager: {contactNum}
                    </a>
                  );
                })()}
              </div>
            </div>

            {/* Live Asia/Dhaka Server Clock & Monthly Count */}
            <div className="flex flex-col sm:flex-row gap-3 shrink-0">
              <div className="bg-slate-800/90 border border-slate-700 rounded-2xl p-3.5 min-w-[205px]">
                <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400 font-bold mb-1">
                  <span className="flex items-center gap-1">
                    <Clock className="w-3 h-3 text-emerald-400" />
                    Bangladesh Time
                  </span>
                  <span className={serverClockSynced ? 'text-emerald-400' : 'text-amber-400'}>
                    {serverClockSynced ? 'Server Synced' : 'Offline Clock'}
                  </span>
                </div>
                <div className="text-xs font-bold text-white font-mono">
                  {formatDhakaDateTime(serverNowMs)}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (user?.uid) {
                      const res = await syncTrustedServerTime(user.uid);
                      setServerNowMs(res.serverNowMs);
                      setServerClockSynced(res.isSynced);
                    }
                  }}
                  className="mt-1.5 text-[10px] text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-2.5 h-2.5" />
                  Sync Server Clock
                </button>
              </div>

              <div className="bg-emerald-600/20 border border-emerald-500/30 rounded-2xl p-3.5 min-w-[130px] flex flex-col justify-center">
                <span className="text-[10px] uppercase tracking-wider text-emerald-300 font-bold">
                  This Month ({currentMonthStr})
                </span>
                <span className="text-2xl font-black text-white font-mono mt-0.5">
                  {totalCurrentMonthMeals} <span className="text-xs font-semibold text-emerald-300">meals</span>
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Admin Announcement Banner */}
        {portalMeta?.announcement && portalMeta.announcement.trim().length > 0 && (
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 flex items-start gap-3 shadow-xs">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-700 flex items-center justify-center shrink-0">
              <Megaphone className="w-4 h-4" />
            </div>
            <div className="flex-1 min-w-0 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold uppercase tracking-wider text-amber-800">
                  Mess Announcement
                </span>
                {portalMeta.announcementUpdatedAt && (
                  <span className="text-[11px] text-amber-700">
                    {new Date(portalMeta.announcementUpdatedAt).toLocaleString()}
                  </span>
                )}
              </div>
              <p className="text-xs sm:text-sm text-slate-900 leading-relaxed whitespace-pre-wrap break-words">
                {portalMeta.announcement}
              </p>
            </div>
          </div>
        )}

        {/* Feedback Banner */}
        {feedback && (
          <div
            className={`p-4 rounded-2xl border text-xs flex items-center justify-between gap-3 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <div className="flex items-center gap-2 font-semibold">
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{feedback.msg}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="underline text-[11px] font-bold shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {pendingWritesCount > 0 && (
          <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>{pendingWritesCount}</strong> local meal change(s) queued in Outbox — will synchronize automatically with server validation.
            </span>
          </div>
        )}

        {/* Today's Meal Status Highlight */}
        <Card className="border-slate-200/90">
          <CardHeader
            title={`Today's Meal Status (${formatDate(todayDhaka)})`}
            subtitle="Today's meal is finalized after 10:00 PM Bangladesh Time on the previous night"
          />
          <CardContent>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl bg-slate-50 border border-slate-200">
              <div className="flex items-center gap-3">
                <div
                  className={`w-12 h-12 rounded-2xl flex items-center justify-center font-black text-lg ${
                    todayClosureReason
                      ? 'bg-rose-100 text-rose-700'
                      : todayEffectiveStatus === 'ON'
                      ? 'bg-emerald-600 text-white'
                      : todayEffectiveStatus === 'Double'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {todayEffectiveCount}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-base font-extrabold text-slate-900">
                      {todayClosureReason
                        ? `FULL MEAL OFF (${todayClosureReason})`
                        : `Meal ${todayEffectiveStatus}`}
                    </span>
                    <Badge
                      variant={
                        todayClosureReason
                          ? 'danger'
                          : todayEffectiveStatus === 'ON'
                          ? 'success'
                          : todayEffectiveStatus === 'Double'
                          ? 'info'
                          : 'neutral'
                      }
                      size="sm"
                    >
                      Count: {todayEffectiveCount}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
                    {isTodayLocked ? (
                      <>
                        <Lock className="w-3.5 h-3.5 text-rose-500" />
                        Locked ({getMealDeadlineDisplay(todayDhaka)} passed)
                      </>
                    ) : (
                      'Open for changes'
                    )}
                  </p>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Meal ON/OFF Controls with 10 PM Deadline */}
        <Card className="border-slate-200/90">
          <CardHeader
            title="Manage Upcoming Meals (10:00 PM BD Time Deadline)"
            subtitle="Turn your meal ON (1), Double (2), or OFF (0) before 10:00 PM Bangladesh Time on the previous night"
          />
          <CardContent className="space-y-3">
            {scheduleDates.map((dateStr) => {
              const entry = mealByDate.get(dateStr);
              const currentStatus: MealStatus = entry?.type || 'Blank';
              const isLocked = isMealLockedForMember(dateStr, serverNowMs);
              const closureReason = closureByDate.get(dateStr);
              const isTomorrow = dateStr === tomorrowDhaka;
              const isToday = dateStr === todayDhaka;
              const isSaving = savingDate === dateStr;

              return (
                <div
                  key={dateStr}
                  className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition ${
                    isLocked
                      ? 'bg-slate-50/70 border-slate-200/80'
                      : isTomorrow
                      ? 'bg-emerald-50/40 border-emerald-200'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        {formatDate(dateStr)}
                      </span>
                      {isToday && (
                        <Badge variant="neutral" size="sm">
                          Today
                        </Badge>
                      )}
                      {isTomorrow && (
                        <Badge variant="info" size="sm">
                          Tomorrow
                        </Badge>
                      )}
                      {closureReason && (
                        <Badge variant="danger" size="sm">
                          <CalendarOff className="w-3 h-3 mr-1" />
                          FULL OFF: {closureReason}
                        </Badge>
                      )}
                    </div>

                    <div className="text-[11px] flex items-center gap-1.5">
                      {isLocked ? (
                        <span className="text-rose-600 font-semibold flex items-center gap-1">
                          <Lock className="w-3 h-3" />
                          Locked — Deadline passed ({getMealDeadlineDisplay(dateStr)})
                        </span>
                      ) : (
                        <span className="text-emerald-700 font-medium flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {getRemainingTimeLabel(dateStr, serverNowMs)} ({getMealDeadlineDisplay(dateStr)})
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Meal Toggle Controls */}
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isLocked || isSaving}
                      onClick={() => handleSetMealStatus(dateStr, 'ON')}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                        currentStatus === 'ON'
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-emerald-50'
                      } disabled:opacity-45 disabled:cursor-not-allowed`}
                    >
                      ON (1)
                    </button>

                    <button
                      type="button"
                      disabled={isLocked || isSaving}
                      onClick={() => handleSetMealStatus(dateStr, 'Double')}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                        currentStatus === 'Double'
                          ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-blue-50'
                      } disabled:opacity-45 disabled:cursor-not-allowed`}
                    >
                      Double (2)
                    </button>

                    <button
                      type="button"
                      disabled={isLocked || isSaving}
                      onClick={() => handleSetMealStatus(dateStr, 'OFF')}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                        currentStatus === 'OFF'
                          ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-rose-50'
                      } disabled:opacity-45 disabled:cursor-not-allowed`}
                    >
                      OFF (0)
                    </button>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>

        {/* Own Meal History */}
        <Card className="border-slate-200/90">
          <CardHeader
            title="My Meal History"
            subtitle="Showing only your own recorded meal entries"
          />
          <CardContent>
            {monthMealsHistory.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">
                No meal entries recorded yet.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase">
                    <tr>
                      <th className="py-2.5 px-4">Date</th>
                      <th className="py-2.5 px-4 text-center">Status</th>
                      <th className="py-2.5 px-4 text-right">Effective Count</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {monthMealsHistory.map((entry) => {
                      const closed = closureByDate.get(entry.date);
                      const effCount = closed ? 0 : entry.count || 0;
                      return (
                        <tr key={entry.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-4 font-medium text-slate-800">
                            {formatDate(entry.date)}
                            {closed && (
                              <span className="ml-2 text-[10px] text-rose-600 font-semibold">
                                (Closed: {closed})
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-center">
                            <Badge
                              variant={
                                closed
                                  ? 'danger'
                                  : entry.type === 'ON'
                                  ? 'success'
                                  : entry.type === 'Double'
                                  ? 'info'
                                  : entry.type === 'OFF'
                                  ? 'danger'
                                  : 'neutral'
                              }
                              size="sm"
                            >
                              {closed ? 'FULL_OFF' : entry.type}
                            </Badge>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono font-bold text-slate-900">
                            {effCount}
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
      </main>
    </div>
  );
};
