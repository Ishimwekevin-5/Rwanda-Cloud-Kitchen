import { useCallback, useEffect, useState } from 'react';
import {
  Mail,
  Send,
  RefreshCw,
  Bell,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Users,
  Inbox,
} from 'lucide-react';
import {
  authFetch,
  getGmailAccessToken,
  signInWithGoogle,
  subscribeGmailToken,
} from '../../lib/firebase.ts';
import {
  buildOrderReminderEmail,
  buildTeamCustomMessageEmail,
  buildTeamOrderAlertEmail,
  fetchRecentGmailMessages,
  type GmailEmailPayload,
  type GmailMessageSummary,
} from '../../lib/gmail.ts';
import type { AppUser } from '../../types.ts';
import { formatRwf, formatShortDate } from '../../types.ts';
import { GmailConfirmModal } from '../GmailConfirmModal.tsx';

interface OrderSummary {
  id: string;
  orderNumber: string;
  employeeName: string;
  employeePhone: string;
  customerEmail: string;
  locationName: string;
  expectedDate: string;
  shiftStartTime: string;
  targetArrivalTime: string;
  totalAmountRwf: number;
  orderStatus: string;
  paymentStatus: string;
  prepMinutesTotal: number;
  totalRequiredMinutes: number;
  teamDeadlineAt: string | null;
  isTightWindow: boolean;
  depositPlan: string;
  reminderSentAt: string | null;
  teamAlertSentAt: string | null;
  items: { productNameSnapshot: string; quantity: number; lineTotalRwf: number }[];
}

export function GmailTab({ user }: { user: AppUser }) {
  const [gmailConnected, setGmailConnected] = useState(Boolean(getGmailAccessToken()));
  const [connecting, setConnecting] = useState(false);
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [messages, setMessages] = useState<GmailMessageSummary[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [recipientsText, setRecipientsText] = useState('ishimwekevin199@gmail.com');
  const [savingSettings, setSavingSettings] = useState(false);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [nowMs, setNowMs] = useState(Date.now());

  const [pendingEmail, setPendingEmail] = useState<{
    email: GmailEmailPayload;
    title: string;
    orderId?: string;
    markType?: 'reminder' | 'team_alert';
  } | null>(null);

  useEffect(() => {
    const unsub = subscribeGmailToken(setGmailConnected);
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      unsub();
      window.clearInterval(tick);
    };
  }, []);

  const loadData = useCallback(async () => {
    try {
      setError('');
      const [ordRes, settingsRes] = await Promise.all([
        authFetch('/api/ops/orders'),
        authFetch('/api/admin/settings'),
      ]);
      const ordData = await ordRes.json();
      if (!ordRes.ok) throw new Error(ordData.error || 'Unable to load orders.');
      setOrders(ordData.orders ?? []);

      if (settingsRes.ok) {
        const sData = await settingsRes.json();
        const found = (sData.settings ?? []).find(
          (s: { settingKey: string; settingValue?: { teamRecipients?: string[] } }) =>
            s.settingKey === 'gmail_team_settings',
        );
        const list = found?.settingValue?.teamRecipients;
        if (Array.isArray(list) && list.length > 0) {
          setRecipientsText(list.join(', '));
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Gmail alerts data.');
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const loadInbox = useCallback(async () => {
    const token = getGmailAccessToken();
    if (!token) return;
    try {
      setLoadingMessages(true);
      setError('');
      const list = await fetchRecentGmailMessages(token, 'RCK OR "Rwanda Cloud Kitchens"', 8);
      setMessages(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Gmail messages.');
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    if (gmailConnected) {
      void loadInbox();
    }
  }, [gmailConnected, loadInbox]);

  const parsedRecipients = recipientsText
    .split(/[\n,;]+/)
    .map((e) => e.trim())
    .filter((e) => e.includes('@'));

  const handleConnect = async () => {
    setError('');
    setConnecting(true);
    try {
      await signInWithGoogle();
      setFeedback('Gmail connected for this browser session.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect Gmail.');
    } finally {
      setConnecting(false);
    }
  };

  const handleSaveRecipients = async () => {
    if (parsedRecipients.length === 0) {
      setError('Enter at least one valid team email address.');
      return;
    }
    try {
      setSavingSettings(true);
      setError('');
      const res = await authFetch('/api/admin/settings/gmail_team_settings', {
        method: 'PUT',
        body: JSON.stringify({
          settingValue: { teamRecipients: parsedRecipients },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save team recipients.');
      setFeedback('Team Gmail alert recipients saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSavingSettings(false);
    }
  };

  const formatCountdown = (deadlineIso: string | null) => {
    if (!deadlineIso) return null;
    const diffMs = new Date(deadlineIso).getTime() - nowMs;
    const absSec = Math.floor(Math.abs(diffMs) / 1000);
    const mins = Math.floor(absSec / 60);
    const secs = absSec % 60;
    const label = `${mins}m ${String(secs).padStart(2, '0')}s`;
    return { overdue: diffMs < 0, urgent: diffMs >= 0 && diffMs < 15 * 60 * 1000, label };
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E2E5E1] pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#141715]">
            Gmail Alerts &amp; Reminders
          </h1>
          <p className="mt-0.5 text-sm text-[#4B544F]">
            Send real-time order alerts to your team, future-order reminder cards to employees, and dispatch updates via Gmail.
          </p>
        </div>

        <button
          type="button"
          onClick={handleConnect}
          disabled={connecting}
          className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs font-semibold transition-colors cursor-pointer ${
            gmailConnected
              ? 'border border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
              : 'bg-[#0F4C3A] text-white hover:bg-[#0A372A]'
          }`}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${connecting ? 'animate-spin' : ''}`} />
          {connecting ? 'Connecting…' : gmailConnected ? 'Gmail Connected · Refresh' : 'Connect Gmail Account'}
        </button>
      </div>

      {!gmailConnected && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <Mail className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div>
            <strong>Session authorization required:</strong> For security, Gmail tokens are kept strictly in memory and never saved to browser storage. Click <strong>Connect Gmail Account</strong> above once per session to send alerts and view recent RCK messages. Every send asks for your confirmation before sending.
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#B91C1C]">
          {error}
        </div>
      )}
      {feedback && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Team Recipients Config */}
        <div className="space-y-3 rounded-2xl border border-[#E2E5E1] bg-white p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#141715]">
            <Users className="h-4 w-4 text-[#0F4C3A]" />
            Team Alert Recipients (Owner &amp; Supervisors)
          </div>
          <p className="text-xs text-[#6A736E]">
            Separate email addresses with commas or new lines. Real-time order alerts will be addressed to this team list.
          </p>
          <textarea
            rows={3}
            value={recipientsText}
            onChange={(e) => setRecipientsText(e.target.value)}
            placeholder="ishimwekevin199@gmail.com, supervisor@example.com"
            className="w-full rounded-xl border border-[#CFD5D0] p-3 text-xs font-mono focus:border-[#0F4C3A] focus:outline-none"
          />
          <button
            type="button"
            disabled={savingSettings}
            onClick={() => void handleSaveRecipients()}
            className="min-h-[38px] rounded-lg bg-[#141715] px-4 text-xs font-semibold text-white hover:bg-stone-800 disabled:opacity-50 cursor-pointer"
          >
            {savingSettings ? 'Saving…' : 'Save Team Recipients'}
          </button>
        </div>

        {/* Compose Custom Team Message */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!subject.trim() || !body.trim()) return;
            if (parsedRecipients.length === 0) {
              setError('Add at least one valid recipient email first.');
              return;
            }
            setPendingEmail({
              title: 'Send Team Message via Gmail',
              email: buildTeamCustomMessageEmail({
                recipients: parsedRecipients,
                subject: subject.trim(),
                body: body.trim(),
                senderEmail: user.email,
              }),
            });
          }}
          className="space-y-3 rounded-2xl border border-[#E2E5E1] bg-white p-5"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-[#141715]">
            <Send className="h-4 w-4 text-[#0F4C3A]" />
            Compose Dispatch / Team Message
          </div>
          <input
            type="text"
            required
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject (e.g. Evening dispatch priority — Remera)"
            className="w-full min-h-[38px] rounded-lg border border-[#CFD5D0] px-3 text-xs focus:border-[#0F4C3A] focus:outline-none"
          />
          <textarea
            rows={3}
            required
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write a real-time message to supervisors or delivery riders…"
            className="w-full rounded-xl border border-[#CFD5D0] p-3 text-xs focus:border-[#0F4C3A] focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F4C3A] px-4 text-xs font-semibold text-white hover:bg-[#0A372A] cursor-pointer"
          >
            <Mail className="h-3.5 w-3.5" />
            Preview &amp; Send via Gmail
          </button>
        </form>
      </div>

      {/* Live Orders Alert Queue */}
      <section className="rounded-2xl border border-[#E2E5E1] bg-white overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#ECEFEA] px-5 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#141715]">
            <Bell className="h-4 w-4 text-[#0F4C3A]" />
            Order Alerts &amp; Future Reminder Cards
          </div>
          <span className="text-xs text-[#6A736E]">{orders.length} active/recent orders</span>
        </div>
        <div className="divide-y divide-[#F0F2EF]">
          {orders.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#6A736E]">No orders found yet.</div>
          ) : (
            orders.slice(0, 15).map((o) => {
              const cd = formatCountdown(o.teamDeadlineAt);
              const isCompleted = ['Collected', 'Completed', 'Cancelled', 'Refunded'].includes(o.orderStatus);
              return (
                <div
                  key={o.id}
                  className={`flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs ${
                    o.isTightWindow ? 'bg-red-50/60' : ''
                  }`}
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-[#141715]">{o.orderNumber}</span>
                      <span className="text-[#4B544F]">{o.locationName}</span>
                      <span className="font-mono text-[#6A736E]">{formatRwf(o.totalAmountRwf)}</span>
                      {o.isTightWindow && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-800">
                          <AlertTriangle className="h-3 w-3" /> RED TIGHT
                        </span>
                      )}
                      {cd && !isCompleted && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                            cd.overdue
                              ? 'bg-red-100 text-red-800'
                              : cd.urgent
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-50 text-emerald-800'
                          }`}
                        >
                          <Clock className="h-3 w-3" />
                          {cd.overdue ? `OVERDUE ${cd.label}` : `${cd.label} left`}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#6A736E]">
                      {o.employeeName} · {o.expectedDate} · Shift {o.shiftStartTime || 'Scheduled'} (arrive {o.targetArrivalTime || '30m pre-shift'})
                      {o.customerEmail ? ` · Email: ${o.customerEmail}` : ''}
                    </div>
                    <div className="flex flex-wrap gap-3 text-[10px] text-[#6A736E]">
                      <span>Team alert: {o.teamAlertSentAt ? `Sent ${formatShortDate(o.teamAlertSentAt)}` : 'Not sent'}</span>
                      <span>Reminder card: {o.reminderSentAt ? `Sent ${formatShortDate(o.reminderSentAt)}` : 'Not sent'}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (parsedRecipients.length === 0) {
                          setError('Add at least one team recipient email first.');
                          return;
                        }
                        setPendingEmail({
                          title: `Send Team Alert for ${o.orderNumber}`,
                          orderId: o.id,
                          markType: 'team_alert',
                          email: buildTeamOrderAlertEmail(
                            {
                              orderNumber: o.orderNumber,
                              employeeName: o.employeeName,
                              employeePhone: o.employeePhone,
                              locationName: o.locationName,
                              expectedDate: o.expectedDate,
                              shiftStartTime: o.shiftStartTime,
                              targetArrivalTime: o.targetArrivalTime,
                              totalAmountRwf: o.totalAmountRwf,
                              prepMinutesTotal: o.prepMinutesTotal,
                              totalRequiredMinutes: o.totalRequiredMinutes,
                              isTightWindow: o.isTightWindow,
                              depositPlan: o.depositPlan,
                              orderStatus: o.orderStatus,
                              paymentStatus: o.paymentStatus,
                              items: o.items.map((i) => ({
                                name: i.productNameSnapshot,
                                quantity: i.quantity,
                                lineTotalRwf: i.lineTotalRwf,
                              })),
                            },
                            parsedRecipients,
                          ),
                        });
                      }}
                      className="min-h-[34px] rounded-lg bg-[#0F4C3A] px-3 text-[11px] font-semibold text-white hover:bg-[#0A372A] cursor-pointer"
                    >
                      Alert Team
                    </button>
                    {o.customerEmail && (
                      <button
                        type="button"
                        onClick={() => {
                          setPendingEmail({
                            title: `Send Reminder Order Card to ${o.customerEmail}`,
                            orderId: o.id,
                            markType: 'reminder',
                            email: buildOrderReminderEmail(
                              {
                                orderNumber: o.orderNumber,
                                employeeName: o.employeeName,
                                locationName: o.locationName,
                                expectedDate: o.expectedDate,
                                shiftStartTime: o.shiftStartTime,
                                targetArrivalTime: o.targetArrivalTime,
                                totalAmountRwf: o.totalAmountRwf,
                                prepMinutesTotal: o.prepMinutesTotal,
                                totalRequiredMinutes: o.totalRequiredMinutes,
                                isTightWindow: o.isTightWindow,
                                depositPlan: o.depositPlan,
                                orderStatus: o.orderStatus,
                                paymentStatus: o.paymentStatus,
                                items: o.items.map((i) => ({
                                  name: i.productNameSnapshot,
                                  quantity: i.quantity,
                                  lineTotalRwf: i.lineTotalRwf,
                                })),
                              },
                              o.customerEmail,
                            ),
                          });
                        }}
                        className="min-h-[34px] rounded-lg border border-[#0F4C3A] px-3 text-[11px] font-semibold text-[#0F4C3A] hover:bg-[#EFF5F2] cursor-pointer"
                      >
                        Send Reminder Card
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Recent Gmail RCK Messages */}
      <section className="rounded-2xl border border-[#E2E5E1] bg-white overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#ECEFEA] px-5 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#141715]">
            <Inbox className="h-4 w-4 text-[#0F4C3A]" />
            Recent RCK Gmail Messages
          </div>
          {gmailConnected && (
            <button
              type="button"
              onClick={() => void loadInbox()}
              disabled={loadingMessages}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C3A] hover:underline cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingMessages ? 'animate-spin' : ''}`} />
              Refresh Inbox
            </button>
          )}
        </div>
        <div className="divide-y divide-[#F0F2EF]">
          {!gmailConnected ? (
            <div className="p-6 text-center text-xs text-[#6A736E]">
              Connect Gmail to view recent RCK order alerts and replies.
            </div>
          ) : loadingMessages ? (
            <div className="p-6 text-center text-xs text-[#6A736E]">Loading recent Gmail messages…</div>
          ) : messages.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#6A736E]">No matching RCK messages found yet.</div>
          ) : (
            messages.map((m) => (
              <div key={m.id} className="px-5 py-3 text-xs space-y-0.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#141715]">{m.subject}</span>
                  <span className="font-mono text-[10px] text-[#6A736E]">{m.date}</span>
                </div>
                <div className="text-[11px] text-[#6A736E]">To: {m.to || m.from}</div>
                <p className="text-[11px] text-[#4B544F] line-clamp-2">{m.snippet}</p>
              </div>
            ))
          )}
        </div>
      </section>

      <GmailConfirmModal
        open={Boolean(pendingEmail)}
        email={pendingEmail?.email ?? null}
        title={pendingEmail?.title}
        onClose={() => setPendingEmail(null)}
        onSent={async ({ recipients }) => {
          if (pendingEmail?.orderId && pendingEmail.markType) {
            await authFetch(`/api/ops/orders/${pendingEmail.orderId}/mark-email-sent`, {
              method: 'POST',
              body: JSON.stringify({ type: pendingEmail.markType, recipients }),
            });
            await loadData();
          } else {
            setSubject('');
            setBody('');
          }
          setFeedback(`Email sent via Gmail to ${recipients.join(', ')}.`);
          void loadInbox();
        }}
      />
    </div>
  );
}
