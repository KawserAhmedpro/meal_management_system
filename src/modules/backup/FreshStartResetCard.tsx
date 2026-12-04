import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import {
  executeFreshStartReset,
  FRESH_START_RESET_PLAN,
  RESET_CONFIRMATION_PHRASE,
} from '../../services/freshStartReset';
import { Card, CardHeader, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import {
  AlertTriangle,
  RotateCcw,
  ShieldCheck,
  CheckCircle2,
  Trash2,
} from 'lucide-react';

export const FreshStartResetCard: React.FC = () => {
  const { user, isAdmin, isFirebaseConfigured } = useAuth();
  const [backupConfirmed, setBackupConfirmed] = useState(false);
  const [includeCloud, setIncludeCloud] = useState(true);
  const [confirmationText, setConfirmationText] = useState('');
  const [isResetting, setIsResetting] = useState(false);
  const [showPlan, setShowPlan] = useState(false);
  const [resultMsg, setResultMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const canExecute =
    backupConfirmed &&
    confirmationText.trim() === RESET_CONFIRMATION_PHRASE &&
    (!includeCloud || !isFirebaseConfigured || Boolean(user && isAdmin));

  const handleExecuteReset = async () => {
    setIsResetting(true);
    setResultMsg(null);
    try {
      const res = await executeFreshStartReset({
        backupVerified: backupConfirmed,
        confirmationPhrase: confirmationText,
        includeCloud: includeCloud && isFirebaseConfigured,
        adminUid: user?.uid,
      });

      const deletedSummary = Object.entries(res.cloudDeletedCounts)
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ');

      setResultMsg({
        type: 'success',
        text: `Fresh Start Reset completed cleanly! Local IndexedDB + Outbox cleared.${
          deletedSummary ? ` Cloud deleted: ${deletedSummary}.` : ''
        }`,
      });
      setConfirmationText('');
      setBackupConfirmed(false);
    } catch (err: any) {
      setResultMsg({
        type: 'error',
        text: err.message || 'Fresh Start Reset failed.',
      });
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <Card className="border-rose-200/80 shadow-sm">
      <CardHeader
        title="Fresh Start — Operational Data Reset"
        subtitle="Safely clear old operational records (members, meals, expenses, deposits, managers, closures, portal snapshots) while preserving Admin Auth, Rules, categories, and settings"
        action={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowPlan(!showPlan)}
          >
            {showPlan ? 'Hide Reset Plan' : 'View Reset Plan'}
          </Button>
        }
      />

      <CardContent className="space-y-4 text-xs">
        {resultMsg && (
          <div
            className={`p-3.5 rounded-xl border flex items-center gap-2 font-semibold ${
              resultMsg.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {resultMsg.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{resultMsg.text}</span>
          </div>
        )}

        {showPlan && (
          <div className="overflow-x-auto rounded-2xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase">
                <tr>
                  <th className="py-2.5 px-3">Collection / Table</th>
                  <th className="py-2.5 px-3">Scope</th>
                  <th className="py-2.5 px-3">Action</th>
                  <th className="py-2.5 px-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {FRESH_START_RESET_PLAN.map((item) => (
                  <tr key={item.target}>
                    <td className="py-2 px-3 font-mono font-semibold text-slate-800">{item.target}</td>
                    <td className="py-2 px-3 text-slate-600">{item.scope}</td>
                    <td className="py-2 px-3">
                      <Badge
                        variant={item.action === 'PRESERVE' ? 'success' : 'danger'}
                        size="sm"
                      >
                        {item.action}
                      </Badge>
                    </td>
                    <td className="py-2 px-3 text-slate-500">{item.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 space-y-2">
          <div className="font-bold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            Backup Verification Required Before Destructive Reset
          </div>
          <p className="text-[11px] text-amber-800 leading-relaxed">
            Before resetting operational data, ensure you have exported a separate JSON backup above and/or created a Cloud Firestore export in Firebase Console. Resetting clears pending Outbox ops, receipts, conflicts, and resets Member ID sequence to 0.
          </p>
        </div>

        <div className="space-y-3 bg-slate-50 p-4 rounded-2xl border border-slate-200">
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={backupConfirmed}
              onChange={(e) => setBackupConfirmed(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded text-emerald-600"
            />
            <span className="font-semibold text-slate-800">
              I confirm a separate Firestore / JSON backup has been created and saved safely.
            </span>
          </label>

          {isFirebaseConfigured && isAdmin && (
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includeCloud}
                onChange={(e) => setIncludeCloud(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded text-rose-600"
              />
              <span className="font-semibold text-slate-800">
                Also reset Cloud Firestore operational collections &amp; Public Portal (Admin authorized)
              </span>
            </label>
          )}

          <div className="pt-1">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              Type <code className="bg-white px-1.5 py-0.5 rounded border border-slate-300 text-rose-700">{RESET_CONFIRMATION_PHRASE}</code> to enable reset:
            </label>
            <input
              type="text"
              value={confirmationText}
              onChange={(e) => setConfirmationText(e.target.value)}
              placeholder={RESET_CONFIRMATION_PHRASE}
              className="w-full max-w-sm px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono focus:outline-none focus:ring-2 focus:ring-rose-500"
            />
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>Admin Auth, Security Rules, Categories, and Settings are preserved.</span>
            </div>

            <Button
              type="button"
              variant="danger"
              disabled={!canExecute || isResetting}
              isLoading={isResetting}
              onClick={handleExecuteReset}
              icon={<Trash2 className="w-4 h-4" />}
            >
              Execute Fresh Start Reset
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
};
