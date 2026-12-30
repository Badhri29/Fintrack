import React from 'react';
import { ShieldCheck, FileText, X } from 'lucide-react';

interface LegalModalProps {
  isOpen: boolean;
  initialTab?: 'privacy' | 'terms';
  onClose: () => void;
}

export const LegalModal: React.FC<LegalModalProps> = ({ isOpen, initialTab = 'privacy', onClose }) => {
  const [tab, setTab] = React.useState<'privacy' | 'terms'>(initialTab);

  React.useEffect(() => {
    setTab(initialTab);
  }, [initialTab, isOpen]);

  if (!isOpen) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: 'rgba(2, 6, 23, 0.78)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16
      }}
      onClick={onClose}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 680,
          maxHeight: '86vh',
          background: '#0F172A',
          color: '#E2E8F0',
          border: '1px solid rgba(148, 163, 184, 0.25)',
          borderRadius: 18,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.6)'
        }}
      >
        <div style={{
          padding: '16px 20px',
          borderBottom: '1px solid rgba(148, 163, 184, 0.16)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12
        }}>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={() => setTab('privacy')}
              style={{
                padding: '7px 14px',
                borderRadius: 8,
                border: tab === 'privacy' ? '1.5px solid #6366F1' : '1px solid rgba(148, 163, 184, 0.2)',
                background: tab === 'privacy' ? 'rgba(99, 102, 241, 0.2)' : 'transparent',
                color: '#FFF',
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6
              }}
            >
              <ShieldCheck size={15} /> Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => setTab('terms')}
              style={{
                padding: '7px 14px',
                borderRadius: 8,
                border: tab === 'terms' ? '1.5px solid #10B981' : '1px solid rgba(148, 163, 184, 0.2)',
                background: tab === 'terms' ? 'rgba(16, 185, 129, 0.2)' : 'transparent',
                color: '#FFF',
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6
              }}
            >
              <FileText size={15} /> Terms &amp; Conditions
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'transparent', border: 'none', color: '#94A3B8', cursor: 'pointer', padding: 4 }}
          >
            <X size={20} />
          </button>
        </div>

        <div style={{ padding: '20px 22px', overflowY: 'auto', fontSize: 13.5, lineHeight: 1.65 }}>
          {tab === 'privacy' ? (
            <div>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: '#A5B4FC', marginBottom: 8 }}>
                INDIA DPDP ACT 2023 • CERT-IN • GOOGLE PLAY COMPLIANT
              </div>
              <h3 style={{ margin: '0 0 10px', color: '#FFF', fontSize: 18 }}>FinTrack Privacy Policy</h3>
              <p><strong>1. Data Collected:</strong> Name, email, encrypted auth credentials (Argon2id password hash, optional 2FA TOTP secret, FIDO2 Passkey public key), financial entries you create, and optional Email Auto-Sync / AI Voice inputs when explicitly enabled by you.</p>
              <p><strong>2. Security &amp; Encryption:</strong> Passwords use <strong>Argon2id</strong>; 2FA secrets and IMAP App Passwords are encrypted at rest using <strong>AES-256-GCM</strong>; all traffic uses <strong>HTTPS/TLS</strong>. FinTrack never sells or shares your financial data.</p>
              <p><strong>3. Audit &amp; Breach Protection:</strong> Login timestamps, IP addresses, and device types are recorded in tamper-resistant hash-chained logs to detect unauthorized access.</p>
              <p><strong>4. Your Rights (DPDP Act 2023):</strong> Export your data anytime via <em>Settings → Data &amp; Backup Export</em>, or permanently delete any section / your entire account via <em>Settings → Granular Section Resets</em>.</p>
              <p><strong>5. Grievance &amp; Privacy Contact:</strong> <strong>fintracktool@gmail.com</strong></p>
            </div>
          ) : (
            <div>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: '#6EE7B7', marginBottom: 8 }}>
                GOVERNING LAW: INDIA (IT ACT 2000 &amp; DPDP ACT 2023)
              </div>
              <h3 style={{ margin: '0 0 10px', color: '#FFF', fontSize: 18 }}>Terms &amp; Conditions</h3>
              <p><strong>1. Non-Advisory Tool Disclaimer:</strong> FinTrack is a personal expense, credit cycle, and net-worth tracking application. It is <strong>not</strong> an RBI-licensed bank/NBFC or a SEBI-registered investment or tax adviser.</p>
              <p><strong>2. Account &amp; 2FA Responsibility:</strong> You are responsible for safeguarding your password, Authenticator app, and 8 single-use Backup Codes, and for using Email Auto-Sync only on mailboxes you own.</p>
              <p><strong>3. Acceptable Use:</strong> Attempting to bypass rate limits, CAPTCHA, or authentication controls is strictly prohibited.</p>
              <p><strong>4. Backups &amp; Liability:</strong> FinTrack is provided on an "as-is" basis; please keep periodic exports via <em>Settings → Data &amp; Backup Export</em>.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
