import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { Card, CardHeader, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Phone, Megaphone, CheckCircle2, AlertCircle, Trash2, Send } from 'lucide-react';

export const MessNoticeControlCard: React.FC = () => {
  const { settings, updateSettings, syncPublicPortal, isCloudConnected, selectedMonth } = useApp();

  const [contact, setContact] = useState<string>(settings.managerContact ?? '01792468805');
  const [announcement, setAnnouncement] = useState<string>(settings.announcement ?? '');
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  useEffect(() => {
    setContact(settings.managerContact ?? '01792468805');
    setAnnouncement(settings.announcement ?? '');
  }, [settings.managerContact, settings.announcement]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setFeedback(null);
    try {
      const trimmedContact = contact.trim();
      const trimmedNotice = announcement.trim();
      await updateSettings({
        managerContact: trimmedContact,
        announcement: trimmedNotice,
        announcementUpdatedAt: trimmedNotice ? Date.now() : null,
      });

      if (isCloudConnected) {
        await syncPublicPortal(selectedMonth);
      }

      setFeedback({
        type: 'success',
        msg: 'Manager contact & announcement saved and published to Public Portal & Member Dashboard.',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        msg: `Saved locally, but cloud publish failed: ${err?.message || 'Ensure Firestore rules are updated.'}`,
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleClearAnnouncement = async () => {
    setIsSaving(true);
    setFeedback(null);
    try {
      setAnnouncement('');
      await updateSettings({
        announcement: '',
        announcementUpdatedAt: null,
      });
      if (isCloudConnected) {
        await syncPublicPortal(selectedMonth);
      }
      setFeedback({
        type: 'success',
        msg: 'Announcement cleared from Public Portal & Member Dashboard.',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        msg: err?.message || 'Failed to clear announcement.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Card className="border-slate-200/90 shadow-subtle">
      <CardHeader
        title="Manager Contact & Mess Announcement"
        subtitle="Displayed live on the Public Portal and every Member Dashboard (editable anytime)"
      />
      <CardContent>
        {feedback && (
          <div
            className={`mb-4 p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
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
            <button type="button" onClick={() => setFeedback(null)} className="text-[11px] font-bold underline">
              Dismiss
            </button>
          </div>
        )}

        <form onSubmit={handleSave} className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-4 space-y-1.5">
            <label className="block text-xs font-bold text-slate-700">
              Manager Contact Number
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-emerald-600 absolute left-3 top-2.5 pointer-events-none" />
              <input
                type="text"
                maxLength={40}
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder="01792468805"
                className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100 font-mono text-slate-800"
              />
            </div>
            <p className="text-[11px] text-slate-400">
              Shown to members &amp; public visitors for urgent dining contact.
            </p>
          </div>

          <div className="lg:col-span-8 space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-bold text-slate-700">
                Mess Notice / Text Announcement (Optional)
              </label>
              <span className="text-[10px] text-slate-400 font-mono">
                {announcement.length}/1000
              </span>
            </div>
            <div className="relative">
              <Megaphone className="w-4 h-4 text-amber-600 absolute left-3 top-3 pointer-events-none" />
              <textarea
                rows={2}
                maxLength={1000}
                value={announcement}
                onChange={(e) => setAnnouncement(e.target.value)}
                placeholder="Write an announcement for all members and Public Portal (leave empty to hide banner)..."
                className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100 text-slate-800"
              />
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              {Boolean(settings.announcement || announcement) && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isSaving}
                  onClick={handleClearAnnouncement}
                  icon={<Trash2 className="w-3.5 h-3.5 text-rose-600" />}
                  className="text-rose-600 border-rose-200 hover:bg-rose-50"
                >
                  Clear Notice
                </Button>
              )}
              <Button
                type="submit"
                size="sm"
                variant="primary"
                isLoading={isSaving}
                icon={<Send className="w-3.5 h-3.5" />}
              >
                Save &amp; Publish Notice / Contact
              </Button>
            </div>
          </div>
        </form>
      </CardContent>
    </Card>
  );
};
