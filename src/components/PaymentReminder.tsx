import { useState } from 'react';
import { Mail, CheckCircle2, AlertCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) + ' IST';

/** Lets an administrator email the student of an unpaid order a warm "try your payment again" reminder from support@ibiareview.com. */
export function PaymentReminder({ orderId, email, lastSentAt, count }: { orderId: string; email: string | null; lastSentAt?: string | null; count?: number }) {
  const [step, setStep] = useState<'idle' | 'confirm' | 'sending' | 'sent'>('idle');
  const [sentAt, setSentAt] = useState<string | null>(lastSentAt ?? null);
  const [sentCount, setSentCount] = useState(count ?? (lastSentAt ? 1 : 0));
  const [error, setError] = useState('');

  const send = async () => {
    setStep('sending'); setError('');
    try {
      const { data, error: err } = await supabase.functions.invoke('send-payment-reminder', { body: { order_id: orderId, force: sentCount > 0 } });
      if (err) {
        let msg = 'The email could not be sent. Please try again.';
        try { const b = await (err as { context?: Response }).context?.json(); if (b?.error) msg = String(b.error); } catch { /* keep the default */ }
        throw new Error(msg);
      }
      setSentAt((data as { sent_at?: string })?.sent_at ?? new Date().toISOString());
      setSentCount((c) => c + 1);
      setStep('sent');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The email could not be sent.');
      setStep('idle');
    }
  };

  return (
    <section className="admin-panel pay-reminder">
      <h3>Payment reminder</h3>
      <p className="pay-reminder-text">
        Send {email ? <strong>{email}</strong> : 'the student'} a warm email from <strong>support@ibiareview.com</strong> saying their review is waiting. It lists their payment attempts, shows the plan and amount, and gives three tips to try again.
      </p>
      {sentAt && <p className="pay-reminder-done"><CheckCircle2 aria-hidden="true" /> {step === 'sent' ? 'Reminder sent' : 'Last reminder sent'} {when(sentAt)}{sentCount > 1 ? ` (${sentCount} sent in total)` : ''}</p>}
      {error && <div className="admin-form-error"><AlertCircle aria-hidden="true" />{error}</div>}
      {step === 'confirm' ? (
        <div className="pay-reminder-confirm">
          <span>{sentCount > 0 ? 'A reminder was already sent. Send another to ' : 'Send the reminder to '}<strong>{email ?? 'this student'}</strong>?</span>
          <button type="button" className="admin-secondary-button" onClick={() => setStep('idle')}>Cancel</button>
          <button type="button" className="admin-primary-button" onClick={() => void send()}>Yes, send</button>
        </div>
      ) : (
        <button type="button" className="admin-primary-button pay-reminder-btn" disabled={step === 'sending' || !email} onClick={() => setStep('confirm')}>
          <Mail aria-hidden="true" /> {step === 'sending' ? 'Sending…' : sentCount > 0 ? 'Send another reminder' : 'Send payment reminder'}
        </button>
      )}
    </section>
  );
}
