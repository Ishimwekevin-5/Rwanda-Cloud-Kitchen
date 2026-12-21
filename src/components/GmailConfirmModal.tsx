import React, { useState } from 'react';
import { Mail, X, Send, AlertCircle, RefreshCw, CheckCircle2 } from 'lucide-react';
import { getGmailAccessToken, signInWithGoogle } from '../lib/firebase';
import { sendGmailEmail, type GmailEmailPayload } from '../lib/gmail';

interface GmailConfirmModalProps {
  open: boolean;
  email: GmailEmailPayload | null;
  title?: string;
  onClose: () => void;
  onSent?: (result: { id: string; recipients: string[] }) => void | Promise<void>;
}

export const GmailConfirmModal: React.FC<GmailConfirmModalProps> = ({
  open,
  email,
  title = 'Confirm Gmail Send',
  onClose,
  onSent,
}) => {
  const [sending, setSending] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  if (!open || !email) return null;

  const hasToken = Boolean(getGmailAccessToken());

  const handleReconnect = async () => {
    setError('');
    setReconnecting(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect Gmail account.');
    } finally {
      setReconnecting(false);
    }
  };

  const handleSend = async () => {
    setError('');
    const token = getGmailAccessToken();
    if (!token) {
      setError('Connect your Gmail account first using the button below.');
      return;
    }
    setSending(true);
    try {
      const res = await sendGmailEmail(token, email);
      setSent(true);
      await onSent?.({ id: res.id, recipients: email.to });
      setTimeout(() => {
        setSent(false);
        onClose();
      }, 900);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send email via Gmail.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-stone-200 bg-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-stone-200 bg-stone-50 px-5 py-3.5">
          <div className="flex items-center gap-2 text-stone-900">
            <Mail className="h-4 w-4 text-emerald-700" />
            <h3 className="text-sm font-semibold">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-stone-500 hover:bg-stone-200 hover:text-stone-800"
            aria-label="Close confirmation dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-5 text-sm">
          {!hasToken && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <span>Gmail token is not active in this browser session yet.</span>
              <button
                type="button"
                onClick={handleReconnect}
                disabled={reconnecting}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1.5 font-medium text-white hover:bg-amber-800 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${reconnecting ? 'animate-spin' : ''}`} />
                {reconnecting ? 'Connecting…' : 'Connect Gmail'}
              </button>
            </div>
          )}

          <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs">
            <div className="flex gap-2">
              <span className="w-16 shrink-0 font-semibold text-stone-500">To:</span>
              <span className="break-all font-medium text-stone-900">{email.to.join(', ')}</span>
            </div>
            <div className="flex gap-2">
              <span className="w-16 shrink-0 font-semibold text-stone-500">Subject:</span>
              <span className="font-medium text-stone-900">{email.subject}</span>
            </div>
          </div>

          <div className="rounded-xl border border-stone-200 bg-white p-3">
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              Message Preview
            </div>
            <p className="max-h-40 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-stone-700">
              {email.textPreview}
            </p>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {sent && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Email sent successfully through Gmail.</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-stone-200 bg-stone-50 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            disabled={sending}
            className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSend}
            disabled={sending || sent || !hasToken}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-800 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-900 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {sending ? 'Sending…' : 'Confirm & Send via Gmail'}
          </button>
        </div>
      </div>
    </div>
  );
};
