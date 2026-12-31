import React, { useState, useEffect, useRef } from 'react';
import {
  Shield,
  CheckCircle,
  AlertCircle,
  LogOut,
  Sun,
  Moon,
  Laptop,
  Palette,
  User,
  Save,
  Download,
  Bell,
  Sliders,
  Lock,
  Trash2,
  Camera,
  RefreshCw,
  ArrowRightLeft,
  Mail,
  RotateCcw,
  Send,
  Volume2,
  Clock,
  Upload,
  ChevronDown,
  ChevronRight,
  Calendar,
  CreditCard,
  Smartphone,
  Copy,
  Key,
  Check,
  Mic,
  Square
} from 'lucide-react';
import { playNotificationChime, NOTIFICATION_SOUNDS, getActiveSoundTone, setActiveSoundTone } from '../services/soundService';
import { aiVoiceService, GEMINI_PRESET_VOICES, VOICE_PREVIEW_TEXT, type CustomSavedVoice } from '../services/aiVoiceService';
import { useAuth } from '../context/AuthContext';
import { useTheme, type ThemeMode } from '../context/ThemeContext';
import { currencyService, SUPPORTED_CURRENCIES } from '../services/currencyService';
import { getAppLanguage, setAppLanguage, type AppLanguage } from '../services/languageService';
import { cardService } from '../services/cardService';
import { loanService } from '../services/loanService';
import { bankAccountService } from '../services/bankAccountService';
import api from '../services/api';
import { webAuthnService } from '../services/webAuthnService';
import { biometricLockService } from '../services/biometricLockService';
import { LegalModal } from '../components/LegalModal';
import QRCode from 'qrcode';

export interface SubscriptionPlanItem {
  id: number;
  planCode: string;
  planName: string;
  price: number;
  currency: string;
  billingPeriod: string;
  maxCreditCards: number;
  canAccessDashboard: boolean;
  canAccessReports: boolean;
  canAccessLoans: boolean;
  canAccessBudget: boolean;
  canExportData: boolean;
  canUseEodDigest: boolean;
  description?: string;
  isActive: boolean;
}

const PRESET_AVATARS = [
  'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=150&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=150&auto=format&fit=crop&q=80',
];

export const SettingsView: React.FC = () => {
  const { user, logout, updateUser } = useAuth();
  const { theme, setTheme, effectiveTheme } = useTheme();

  // Notification Preferences State (Connected to backend)
  const [notifSettings, setNotifSettings] = useState<any>({
    txSoftware: true,
    txMail: false,
    logoutMail: false,
    pwdResetSoftware: true,
    pwdResetMail: true,
    eodMail: false,
    eodFrequency: 'DAILY',
    eodTime: '20:00',
    accessSoftware: true,
    accessMail: true,
    loginMail: true,
    maintenanceSoftware: true,
    maintenanceMail: true,
    ccBillAlertSoftware: true,
    ccBillAlertMail: true,
    ccBillAlertDays: '3',
    ccBillAlertTime: '09:00',
    emiAlertSoftware: true,
    emiAlertMail: true,
    emiAlertDays: '3',
    emiAlertTime: '09:00'
  });
  const [eodTesting, setEodTesting] = useState<boolean>(false);
  const [notifMsg, setNotifMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Subscription Plans & Upgrade State
  const [plans, setPlans] = useState<SubscriptionPlanItem[]>([]);
  const [plansLoading, setPlansLoading] = useState<boolean>(true);
  const [myPendingRequests, setMyPendingRequests] = useState<string[]>([]);
  const [requestingPlanCode, setRequestingPlanCode] = useState<string | null>(null);
  const [reqMsg, setReqMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Mobile Accordion state
  const [isMobile, setIsMobile] = useState<boolean>(() => typeof window !== 'undefined' && window.innerWidth <= 860);
  const [expandedSections, setExpandedSections] = useState<Set<string>>(() => new Set<string>());
  const [activeSettingsSection, setActiveSettingsSection] = useState<string>('profile');
  const [appLanguage, setAppLanguageState] = useState<AppLanguage>(() => getAppLanguage());
  const rightPaneRef = useRef<HTMLDivElement | null>(null);

  const settingsNavItems: Array<{
    id: string;
    title: string;
    subtitle: string;
    color: string;
    bg: string;
    icon: React.ReactNode;
  }> = [
    { id: 'profile', title: 'Profile Information', subtitle: 'Photo, identity & contact details', color: '#6366F1', bg: 'rgba(99, 102, 241, 0.14)', icon: <User size={17} /> },
    { id: 'appearance', title: 'Appearance & Theme', subtitle: 'Dark, Light & system mode', color: '#EC4899', bg: 'rgba(236, 72, 153, 0.14)', icon: <Palette size={17} /> },
    { id: 'currency', title: 'Currency & System', subtitle: 'Live FX rates & date/number formats', color: '#10B981', bg: 'rgba(16, 185, 129, 0.14)', icon: <RefreshCw size={17} /> },
    { id: 'defaults', title: 'Default Preferences', subtitle: 'Default transaction type & category', color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.14)', icon: <Sliders size={17} /> },
    { id: 'notifications', title: 'Notifications & Reports', subtitle: 'Alert matrix, EOD & due reminders', color: '#0EA5E9', bg: 'rgba(14, 165, 233, 0.14)', icon: <Bell size={17} /> },
    { id: 'audio', title: 'Audio Chimes', subtitle: 'Software notification sound tones', color: '#8B5CF6', bg: 'rgba(139, 92, 246, 0.14)', icon: <Volume2 size={17} /> },
    { id: 'data', title: 'Data & Backup Export', subtitle: 'CSV export & full JSON workspace backup', color: '#14B8A6', bg: 'rgba(20, 184, 166, 0.14)', icon: <Download size={17} /> },
    { id: 'security', title: 'Security & Password', subtitle: 'Update account password safely', color: '#3B82F6', bg: 'rgba(59, 130, 246, 0.14)', icon: <Lock size={17} /> },
    { id: 'resets', title: 'Section Resets', subtitle: 'Reset budgets, ledger or full app', color: '#EF4444', bg: 'rgba(239, 68, 68, 0.14)', icon: <RotateCcw size={17} /> },
    { id: 'sms', title: 'SMS Auto-Track', subtitle: 'iOS / Android webhook automation', color: '#22C55E', bg: 'rgba(34, 197, 94, 0.14)', icon: <Smartphone size={17} /> },
    { id: 'subscription', title: 'Subscription & Plans', subtitle: 'View quotas & upgrade packages', color: '#A855F7', bg: 'rgba(168, 85, 247, 0.14)', icon: <Shield size={17} /> },
    { id: 'ai_voice', title: 'AI Voice & Cloning', subtitle: 'Natural Gemini TTS & custom voice cloning', color: '#6366F1', bg: 'rgba(99, 102, 241, 0.14)', icon: <Mic size={17} /> },
    { id: 'email_sync', title: 'Email Auto-Sync', subtitle: 'Read credit card alerts from external mail', color: '#06B6D4', bg: 'rgba(6, 182, 212, 0.14)', icon: <Mail size={17} /> },
    { id: 'mobile_app', title: 'Android App', subtitle: 'Download FinTrack mobile APK', color: '#10B981', bg: 'rgba(16, 185, 129, 0.14)', icon: <Smartphone size={17} /> },
    { id: 'legal', title: 'Privacy & Terms', subtitle: 'DPDP 2023 Policy, Terms & Compliance', color: '#64748B', bg: 'rgba(100, 116, 139, 0.16)', icon: <Shield size={17} /> }
  ];

  const [legalModal, setLegalModal] = useState<{ open: boolean; tab: 'privacy' | 'terms' }>({ open: false, tab: 'privacy' });

  // AI Voice & Cloning State
  const [selectedAiVoice, setSelectedAiVoice] = useState<string>(() => aiVoiceService.getSelectedVoice(user?.email));
  const [customAiVoices, setCustomAiVoices] = useState<CustomSavedVoice[]>(() => aiVoiceService.getCustomVoices(user?.email));
  const [voiceDisplayName, setVoiceDisplayName] = useState<string>('');
  const [recordingTarget, setRecordingTarget] = useState<'sample' | 'consent' | null>(null);
  const [sampleBlob, setSampleBlob] = useState<Blob | null>(null);
  const [consentBlob, setConsentBlob] = useState<Blob | null>(null);
  const [cloningVoice, setCloningVoice] = useState<boolean>(false);
  const [previewingVoice, setPreviewingVoice] = useState<boolean>(false);
  const [voiceStatusMsg, setVoiceStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const mediaChunksRef = useRef<BlobPart[]>([]);

  const startVoiceRecording = async (target: 'sample' | 'consent') => {
    setVoiceStatusMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      mediaChunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) mediaChunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        const blob = new Blob(mediaChunksRef.current, { type: rec.mimeType || 'audio/webm' });
        if (target === 'sample') setSampleBlob(blob);
        else setConsentBlob(blob);
        stream.getTracks().forEach(t => t.stop());
        setRecordingTarget(null);
      };
      mediaRecRef.current = rec;
      setRecordingTarget(target);
      rec.start();
    } catch (err: any) {
      setVoiceStatusMsg({ type: 'error', text: err?.message || 'Microphone permission denied.' });
    }
  };

  const stopVoiceRecording = () => {
    if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
      try { mediaRecRef.current.stop(); } catch {}
    }
  };

  const handleSaveClonedVoice = async () => {
    if (!sampleBlob || !consentBlob) return;
    setCloningVoice(true);
    setVoiceStatusMsg(null);
    try {
      const created = await aiVoiceService.createAndSaveCustomVoice(
        voiceDisplayName.trim() || `My Voice ${customAiVoices.length + 1}`,
        sampleBlob,
        consentBlob,
        user?.email
      );
      setCustomAiVoices(aiVoiceService.getCustomVoices(user?.email));
      setSelectedAiVoice(created.geminiVoiceId || 'Kore');
      setVoiceDisplayName('');
      setSampleBlob(null);
      setConsentBlob(null);
      setVoiceStatusMsg({ type: 'success', text: `Saved and activated custom voice "${created.displayName}"!` });
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Voice replication failed.';
      setVoiceStatusMsg({ type: 'error', text: msg });
    } finally {
      setCloningVoice(false);
    }
  };

  // Email Auto-Sync State (External IMAP)
  const [emailSyncCfg, setEmailSyncCfg] = useState<{
    enabled: boolean;
    emailAddress: string;
    hasPassword: boolean;
    imapHost: string;
    imapPort: number;
    foldersCsv: string;
    lastSyncedAt?: string;
    lastSyncStatus?: string;
    lastImportedCount?: number;
  }>({
    enabled: false,
    emailAddress: '',
    hasPassword: false,
    imapHost: 'imap.gmail.com',
    imapPort: 993,
    foldersCsv: 'INBOX'
  });
  const [emailAppPassword, setEmailAppPassword] = useState<string>('');
  const [availableMailFolders, setAvailableMailFolders] = useState<string[]>([]);
  const [loadingFolders, setLoadingFolders] = useState<boolean>(false);
  const [savingEmailSync, setSavingEmailSync] = useState<boolean>(false);
  const [syncingEmailNow, setSyncingEmailNow] = useState<boolean>(false);
  const [emailSyncMsg, setEmailSyncMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    api.get('/email-sync/config').then(res => {
      if (res.data?.success && res.data.data) {
        setEmailSyncCfg(res.data.data);
      }
    }).catch(() => {});
  }, [user?.email]);

  const handleSaveEmailSyncConfig = async () => {
    setSavingEmailSync(true);
    setEmailSyncMsg(null);
    try {
      await api.put('/email-sync/config', {
        ...emailSyncCfg,
        ...(emailAppPassword.trim() ? { appPassword: emailAppPassword.trim() } : {})
      });
      setEmailSyncCfg(prev => ({ ...prev, hasPassword: prev.hasPassword || Boolean(emailAppPassword.trim()) }));
      setEmailAppPassword('');
      setEmailSyncMsg({ type: 'success', text: 'Email Auto-Sync configuration saved!' });
    } catch (err: any) {
      setEmailSyncMsg({ type: 'error', text: err?.response?.data?.message || 'Failed to save configuration.' });
    } finally {
      setSavingEmailSync(false);
    }
  };

  // --- Two-Step Authentication (2FA) & Security Hardening State ---
  const [securityStatus, setSecurityStatus] = useState<{
    twoFactorEnabled: boolean;
    twoFactorEnabledAt?: string;
    backupCodesRemaining: number;
    isVerified?: boolean;
    recentActivity: Array<{ id: number; action: string; details: string; ipAddress?: string; userAgent?: string; createdAt: string }>;
  }>({ twoFactorEnabled: Boolean(user?.twoFactorEnabled), backupCodesRemaining: 0, recentActivity: [] });
  const [twoFaLoading, setTwoFaLoading] = useState(false);
  const [twoFaSetupData, setTwoFaSetupData] = useState<{ secret: string; otpAuthUri: string; qrDataUrl: string } | null>(null);
  const [twoFaVerifyCode, setTwoFaVerifyCode] = useState('');
  const [generatedBackupCodes, setGeneratedBackupCodes] = useState<string[] | null>(null);
  const [copiedBackupCodes, setCopiedBackupCodes] = useState(false);
  const [showDisable2faBox, setShowDisable2faBox] = useState(false);
  const [disable2faPassword, setDisable2faPassword] = useState('');
  const [disable2faCode, setDisable2faCode] = useState('');
  const [showRegenCodesBox, setShowRegenCodesBox] = useState(false);
  const [regenCodesPassword, setRegenCodesPassword] = useState('');
  const [securityMsg, setSecurityMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [revokingSessions, setRevokingSessions] = useState(false);
  const [passkeys, setPasskeys] = useState<Array<{ id: number; deviceName: string; createdAt: string; lastUsedAt?: string }>>([]);
  const [newPasskeyName, setNewPasskeyName] = useState('');
  const [activeSessions, setActiveSessions] = useState<Array<{ id: number; deviceName: string; ipAddress?: string; lastUsedAt?: string; createdAt?: string }>>([]);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometricEnabled, setBiometricEnabled] = useState(() => biometricLockService.isEnabled(user?.email));

  useEffect(() => {
    void biometricLockService.isHardwareAvailable().then(setBiometricAvailable);
  }, []);

  const handleToggleBiometricLock = async () => {
    if (!biometricEnabled) {
      const ok = await biometricLockService.authenticate('Verify Fingerprint / Face Unlock to enable App Lock');
      if (ok) {
        biometricLockService.setEnabled(true, user?.email);
        setBiometricEnabled(true);
        setSecurityMsg({ type: 'success', text: 'Android Fingerprint / Face App Lock enabled!' });
      } else {
        setSecurityMsg({ type: 'error', text: 'Biometric verification cancelled or failed.' });
      }
    } else {
      biometricLockService.setEnabled(false, user?.email);
      setBiometricEnabled(false);
      setSecurityMsg({ type: 'success', text: 'Android Fingerprint / Face App Lock disabled.' });
    }
  };

  const loadSecurityStatus = async () => {
    try {
      const [secRes, pkRes, sessRes] = await Promise.all([
        api.get('/auth/security-status'),
        api.get('/auth/passkeys').catch(() => null),
        api.get('/auth/sessions').catch(() => null)
      ]);
      if (secRes.data?.success && secRes.data.data) {
        setSecurityStatus(secRes.data.data);
      }
      if (pkRes?.data?.success && Array.isArray(pkRes.data.data)) {
        setPasskeys(pkRes.data.data);
      }
      if (sessRes?.data?.success && Array.isArray(sessRes.data.data)) {
        setActiveSessions(sessRes.data.data);
      }
    } catch {}
  };

  const handleRegisterPasskey = async () => {
    setTwoFaLoading(true);
    setSecurityMsg(null);
    try {
      await webAuthnService.registerPasskey(newPasskeyName || 'My Passkey / Security Key');
      if (user?.email) {
        localStorage.setItem('fintrack_passkey_email', user.email);
      }
      setNewPasskeyName('');
      setSecurityMsg({ type: 'success', text: 'FIDO2 Passkey / Hardware Security Key registered!' });
      await loadSecurityStatus();
    } catch (err: any) {
      setSecurityMsg({ type: 'error', text: err?.response?.data?.error || err?.message || 'Passkey registration failed.' });
    } finally {
      setTwoFaLoading(false);
    }
  };

  const handleDeletePasskey = async (id: number) => {
    try {
      await api.delete(`/auth/passkeys/${id}`);
      setSecurityMsg({ type: 'success', text: 'Passkey removed.' });
      await loadSecurityStatus();
    } catch (err: any) {
      setSecurityMsg({ type: 'error', text: err?.response?.data?.error || 'Could not remove passkey.' });
    }
  };

  const handleRevokeSingleSession = async (id: number) => {
    try {
      await api.delete(`/auth/sessions/${id}`);
      setSecurityMsg({ type: 'success', text: 'Device session signed out.' });
      await loadSecurityStatus();
    } catch (err: any) {
      setSecurityMsg({ type: 'error', text: err?.response?.data?.error || 'Could not sign out device.' });
    }
  };

  useEffect(() => {
    if (user?.email) {
      void loadSecurityStatus();
    }
  }, [user?.email]);

  const handleStart2faSetup = async () => {
    setTwoFaLoading(true);
    setSecurityMsg(null);
    try {
      const res = await api.post('/auth/2fa/setup');
      const { secret, otpAuthUri } = res.data?.data || {};
      if (!secret || !otpAuthUri) throw new Error('Setup failed');
      const qrDataUrl = await QRCode.toDataURL(otpAuthUri, { width: 200, margin: 2 });
      setTwoFaSetupData({ secret, otpAuthUri, qrDataUrl });
      setTwoFaVerifyCode('');
    } catch (err: any) {
      setSecurityMsg({ type: 'error', text: err?.response?.data?.error || 'Could not start 2FA setup.' });
    } finally {
      setTwoFaLoading(false);
    }
  };

  const handleVerifyAndEnable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFaLoading(true);
    setSecurityMsg(null);
    try {
      const res = await api.post('/auth/2fa/enable', { totpCode: twoFaVerifyCode.trim() });
      const codes: string[] = res.data?.data?.backupCodes || [];
      setGeneratedBackupCodes(codes);
      setTwoFaSetupData(null);
      setTwoFaVerifyCode('');
      setSecurityMsg({ type: 'success', text: res.data?.message || 'Two-Step Authentication enabled!' });
      await loadSecurityStatus();
    } catch (err: any) {
      setSecurityMsg({ type: 'error', text: err?.response?.data?.error || 'Invalid 6-digit Authenticator code.' });
    } finally {
      setTwoFaLoading(false);
    }
  };

  const handleDisable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFaLoading(true);
    setSecurityMsg(null);
    try {
      const trimmed = disable2faCode.trim();
      const isTotp = /^\d{6}$/.test(trimmed);
      const res = await api.post('/auth/2fa/disable', {
        password: disable2faPassword,
        ...(isTotp ? { totpCode: trimmed } : { backupCode: trimmed })
      });
      setShowDisable2faBox(false);
      setDisable2faPassword('');
      setDisable2faCode('');
      setGeneratedBackupCodes(null);
      setSecurityMsg({ type: 'success', text: res.data?.message || 'Two-Step Authentication disabled.' });
      await loadSecurityStatus();
    } catch (err: any) {
      setSecurityMsg({ type: 'error', text: err?.response?.data?.error || 'Failed to disable 2FA.' });
    } finally {
      setTwoFaLoading(false);
    }
  };

  const handleRegenerateBackupCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFaLoading(true);
    setSecurityMsg(null);
    try {
      const res = await api.post('/auth/2fa/regenerate-backup-codes', { password: regenCodesPassword });
      const codes: string[] = res.data?.data?.backupCodes || [];
      setGeneratedBackupCodes(codes);
      setShowRegenCodesBox(false);
      setRegenCodesPassword('');
      setSecurityMsg({ type: 'success', text: res.data?.message || 'New backup codes generated.' });
      await loadSecurityStatus();
    } catch (err: any) {
      setSecurityMsg({ type: 'error', text: err?.response?.data?.error || 'Could not regenerate backup codes.' });
    } finally {
      setTwoFaLoading(false);
    }
  };

  const handleRevokeAllSessions = async () => {
    setRevokingSessions(true);
    setSecurityMsg(null);
    try {
      const res = await api.post('/auth/revoke-all-sessions');
      if (res.data?.token) {
        localStorage.setItem('token', res.data.token);
      }
      setSecurityMsg({ type: 'success', text: res.data?.message || 'All other sessions signed out.' });
      await loadSecurityStatus();
    } catch (err: any) {
      setSecurityMsg({ type: 'error', text: err?.response?.data?.error || 'Could not revoke sessions.' });
    } finally {
      setRevokingSessions(false);
    }
  };

  const handleDownloadBackupCodes = (codes: string[]) => {
    const content = [
      'FinTrack Two-Step Authentication Backup Recovery Codes',
      `Account: ${user?.email || ''}`,
      `Generated: ${new Date().toLocaleString()}`,
      '',
      'Keep these codes in a safe place. Each code can be used ONCE to sign in or reset a forgotten password:',
      '',
      ...codes.map((c, idx) => `${idx + 1}. ${c}`)
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fintrack-backup-codes-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFetchMailFolders = async () => {
    setLoadingFolders(true);
    setEmailSyncMsg(null);
    try {
      const res = await api.get('/email-sync/folders');
      if (res.data?.success && Array.isArray(res.data.data)) {
        setAvailableMailFolders(res.data.data);
      }
    } catch (err: any) {
      setEmailSyncMsg({ type: 'error', text: err?.response?.data?.message || 'Could not list mailbox folders. Save Email & App Password first.' });
    } finally {
      setLoadingFolders(false);
    }
  };

  const handleSyncEmailNow = async () => {
    setSyncingEmailNow(true);
    setEmailSyncMsg(null);
    try {
      const res = await api.post('/email-sync/sync-now');
      if (res.data?.success && res.data.data) {
        const d = res.data.data;
        setEmailSyncMsg({ type: 'success', text: d.message || `Imported ${d.importedCount || 0} transaction(s).` });
        if ((d.importedCount || 0) > 0) {
          window.dispatchEvent(new CustomEvent('fintrack-transactions-changed'));
        }
        api.get('/email-sync/config').then(r => {
          if (r.data?.success && r.data.data) setEmailSyncCfg(r.data.data);
        }).catch(() => {});
      }
    } catch (err: any) {
      setEmailSyncMsg({ type: 'error', text: err?.response?.data?.message || 'Email sync failed.' });
    } finally {
      setSyncingEmailNow(false);
    }
  };

  const handleSelectSettingsSection = (id: string) => {
    setActiveSettingsSection(id);
    if (rightPaneRef.current) {
      rightPaneRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth <= 860);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const toggleSection = (sec: string) => {
    if (!isMobile) return;
    setExpandedSections(prev => {
      const next = new Set(prev);
      if (next.has(sec)) next.delete(sec);
      else next.add(sec);
      return next;
    });
  };

  const renderSectionHeader = (
    sectionId: string,
    icon: React.ReactNode,
    title: string,
    subtitle: string,
    iconBg: string,
    iconColor: string
  ) => {
    const isExpanded = !isMobile || expandedSections.has(sectionId);
    return (
      <div
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          if (!isMobile) return;
          toggleSection(sectionId);
        }}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: isExpanded ? 20 : 0,
          cursor: isMobile ? 'pointer' : 'default',
          userSelect: 'none',
          gap: 12,
          padding: isMobile ? '4px 0' : 0
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              background: iconBg,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: iconColor,
              flexShrink: 0
            }}
          >
            {icon}
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 style={{ fontSize: isMobile ? 15 : 17, fontWeight: 700, color: 'var(--text-primary)', margin: 0, whiteSpace: isMobile ? 'normal' : 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: 1.3 }}>
              {title}
            </h2>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: isMobile ? 'normal' : 'nowrap' }}>
              {subtitle}
            </span>
          </div>
        </div>

        {isMobile && (
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: 9,
              background: isExpanded ? 'rgba(99, 102, 241, 0.18)' : 'rgba(255, 255, 255, 0.06)',
              color: isExpanded ? 'var(--accent-indigo)' : 'var(--text-secondary)',
              border: isExpanded ? '1px solid rgba(99, 102, 241, 0.35)' : '1px solid var(--border-color)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            <ChevronDown
              size={18}
              style={{
                transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                transition: 'transform 0.22s ease'
              }}
            />
          </div>
        )}
      </div>
    );
  };

  // Granular Reset state
  const [resetSectionLoading, setResetSectionLoading] = useState<string | null>(null);
  const [resetMsg, setResetMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Profile states
  const [name, setName] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [age, setAge] = useState<string>('');
  const [gender, setGender] = useState<string>('Prefer not to say');
  const [bio, setBio] = useState<string>('');
  const [photo, setPhoto] = useState<string>(() => {
    return user?.photo || (typeof window !== 'undefined' ? localStorage.getItem('fintrack_user_photo') : '') || '';
  });
  const [profileSaving, setProfileSaving] = useState<boolean>(false);
  const [profileMessage, setProfileMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // System Configuration states
  const [currencyCode, setCurrencyCode] = useState<string>(() => {
    return currencyService.getActiveCurrencyCode();
  });
  const [dateFormat, setDateFormat] = useState<string>(() => {
    return localStorage.getItem('fintrack_date_format') || 'DD/MM/YYYY';
  });
  const [numberFormat, setNumberFormat] = useState<string>(() => {
    return localStorage.getItem('fintrack_number_format') || 'indian';
  });
  const [financialYear, setFinancialYear] = useState<string>(() => {
    return localStorage.getItem('fintrack_financial_year') || 'apr_mar';
  });
  const [ratesRefreshing, setRatesRefreshing] = useState<boolean>(false);
  const [ratesUpdatedTime, setRatesUpdatedTime] = useState<string>('Live');
  const [swapPreview, setSwapPreview] = useState<boolean>(false);
  const [configMessage, setConfigMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Default Transaction preferences states
  const [defaultType, setDefaultType] = useState<string>(() => {
    return localStorage.getItem('fintrack-default-transaction-type') || 'expense';
  });
  const [defaultPaymentMode, setDefaultPaymentMode] = useState<string>(() => {
    return localStorage.getItem('fintrack-default-payment-mode') || 'upi';
  });
  const [defaultCategory, setDefaultCategory] = useState<string>(() => {
    return localStorage.getItem('fintrack-default-category') || 'Food & Groceries';
  });
  const [defaultCard, setDefaultCard] = useState<string>(() => {
    return localStorage.getItem('fintrack-default-card') || '';
  });
  const [defaultNote, setDefaultNote] = useState<string>(() => {
    return localStorage.getItem('fintrack-default-note') || '';
  });
  const [autoFocusAmount, setAutoFocusAmount] = useState<boolean>(() => {
    return localStorage.getItem('fintrack-autofocus-amount') !== 'false';
  });
  const [txMessage, setTxMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Audio chime preference
  const [soundEffects, setSoundEffects] = useState<boolean>(() => {
    return localStorage.getItem('fintrack_notif_sound') === 'true';
  });
  const [soundTone, setSoundTone] = useState<string>(() => getActiveSoundTone());

  // Export states
  const [exporting, setExporting] = useState<boolean>(false);
  const [exportIncludeCsv, setExportIncludeCsv] = useState<boolean>(true);
  const [exportIncludeJson, setExportIncludeJson] = useState<boolean>(true);
  const [sendingBackupMail, setSendingBackupMail] = useState<boolean>(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [passChanging, setPassChanging] = useState<boolean>(false);
  const [passMessage, setPassMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // SMS Auto-Track Webhook State
  const [smsEnabled, setSmsEnabled] = useState<boolean>(false);
  const [smsToken, setSmsToken] = useState<string>('');
  const [smsWebhookUrl, setSmsWebhookUrl] = useState<string>('');
  const [smsLoading, setSmsLoading] = useState<boolean>(false);
  const [smsCopiedField, setSmsCopiedField] = useState<'url' | 'token' | 'body' | null>(null);
  const [smsPlatformTab, setSmsPlatformTab] = useState<'ios' | 'android'>('ios');
  const [smsSampleText, setSmsSampleText] = useState<string>(
    'Rs. 450.00 debited from A/c **1234 on 08-12-2026 via UPI to Swiggy. Ref 634219801.'
  );
  const [smsTestResult, setSmsTestResult] = useState<any>(null);
  const [smsTestLoading, setSmsTestLoading] = useState<boolean>(false);
  const [smsMsg, setSmsMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    fetchProfile();
    fetchNotificationSettings();
    fetchUserPreferences();
    fetchSubscriptionPlans();
    fetchMyAccessRequests();
    fetchSmsSyncConfig();
  }, []);

  const fetchSmsSyncConfig = async () => {
    try {
      const res = await api.get('/sms-sync/config');
      if (res.data?.success && res.data.data) {
        setSmsEnabled(Boolean(res.data.data.enabled));
        setSmsToken(res.data.data.token || '');
        setSmsWebhookUrl(res.data.data.webhookUrl || '');
      }
    } catch {
      // Ignore if endpoint not yet available or view-only
    }
  };

  const handleGenerateSmsToken = async () => {
    setSmsLoading(true);
    setSmsMsg(null);
    try {
      const res = await api.post('/sms-sync/token');
      if (res.data?.success && res.data.data) {
        setSmsEnabled(Boolean(res.data.data.enabled));
        setSmsToken(res.data.data.token || '');
        setSmsWebhookUrl(res.data.data.webhookUrl || '');
        setSmsMsg({ type: 'success', text: 'Personal SMS Sync token generated & enabled!' });
      }
    } catch (err: any) {
      setSmsMsg({ type: 'error', text: err.response?.data?.message || 'Failed to generate SMS token.' });
    } finally {
      setSmsLoading(false);
    }
  };

  const handleToggleSmsSync = async () => {
    setSmsLoading(true);
    setSmsMsg(null);
    const next = !smsEnabled;
    try {
      const res = await api.put('/sms-sync/toggle', { enabled: next });
      if (res.data?.success) {
        setSmsEnabled(next);
        if (res.data.data?.token) setSmsToken(res.data.data.token);
        await fetchSmsSyncConfig();
        setSmsMsg({ type: 'success', text: next ? 'SMS Auto-Tracking enabled.' : 'SMS Auto-Tracking paused.' });
      }
    } catch (err: any) {
      setSmsMsg({ type: 'error', text: err.response?.data?.message || 'Failed to update SMS Auto-Tracking.' });
    } finally {
      setSmsLoading(false);
    }
  };

  const handleCopySmsValue = async (field: 'url' | 'token' | 'body', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setSmsCopiedField(field);
      setTimeout(() => setSmsCopiedField(null), 2000);
    } catch {}
  };

  const handleTestSmsParse = async (save: boolean) => {
    if (!smsSampleText.trim()) return;
    setSmsTestLoading(true);
    setSmsMsg(null);
    setSmsTestResult(null);
    try {
      const res = await api.post('/sms-sync/test', { message: smsSampleText, save });
      if (res.data?.success) {
        setSmsTestResult(res.data);
        if (save && res.data.saved) {
          setSmsMsg({ type: 'success', text: 'Parsed SMS and saved as a real transaction!' });
        }
      }
    } catch (err: any) {
      setSmsMsg({ type: 'error', text: err.response?.data?.message || 'Failed to test SMS parser.' });
    } finally {
      setSmsTestLoading(false);
    }
  };

  const fetchUserPreferences = async () => {
    try {
      const res = await api.get('/user/preferences');
      if (res.data?.success && res.data.data) {
        const p = res.data.data;
        if (p.currency) {
          setCurrencyCode(p.currency);
          currencyService.setActiveCurrency(p.currency, false);
        }
        if (p.currencyFormat) {
          setNumberFormat(p.currencyFormat);
          localStorage.setItem('fintrack_number_format', p.currencyFormat);
        }
        if (p.theme && !localStorage.getItem('fintrack_theme') && !localStorage.getItem('theme')) {
          setTheme(p.theme as any);
        }
        if (p.defaultType) {
          setDefaultType(p.defaultType);
          localStorage.setItem('fintrack-default-transaction-type', p.defaultType);
        }
        if (p.defaultPaymentMode) {
          setDefaultPaymentMode(p.defaultPaymentMode);
          localStorage.setItem('fintrack-default-payment-mode', p.defaultPaymentMode);
        }
        if (p.defaultCategory) {
          setDefaultCategory(p.defaultCategory);
          localStorage.setItem('fintrack-default-category', p.defaultCategory);
        }
        if (p.soundEffects !== undefined) {
          setSoundEffects(Boolean(p.soundEffects));
          localStorage.setItem('fintrack_notif_sound', p.soundEffects ? 'true' : 'false');
        }
        if (p.soundTone) {
          setSoundTone(p.soundTone);
          setActiveSoundTone(p.soundTone);
        }
      }
    } catch {}
  };

  const fetchNotificationSettings = async () => {
    try {
      const res = await api.get('/user/notification-settings');
      if (res.data?.success && res.data.data) {
        setNotifSettings(res.data.data);
      }
    } catch {}
  };

  const handleToggleNotif = async (field: string, val: any) => {
    const updated = { ...notifSettings, [field]: val };
    setNotifSettings(updated);
    try {
      await api.put('/user/notification-settings', { [field]: val });
      setNotifMsg({ type: 'success', text: 'Notification preferences updated!' });
      setTimeout(() => setNotifMsg(null), 3000);
    } catch {
      setNotifMsg({ type: 'error', text: 'Failed to update preferences.' });
    }
  };

  const handleTriggerTestEod = async () => {
    setEodTesting(true);
    try {
      const res = await api.post('/user/trigger-eod');
      if (res.data?.success) {
        setNotifMsg({ type: 'success', text: res.data.message || 'Sample EOD financial digest sent to your email!' });
        setTimeout(() => setNotifMsg(null), 5000);
      }
    } catch (err: any) {
      setNotifMsg({ type: 'error', text: err.response?.data?.error || 'Failed to dispatch test EOD digest.' });
    } finally {
      setEodTesting(false);
    }
  };

  const handleResetSectionData = async (section: string) => {
    const labels: Record<string, string> = {
      expected: 'Expected Budget targets (resets planned monthly budget allocations for all years)',
      actual: 'Actual Transactions ledger (deletes all recorded income & expense transactions)',
      loans: 'Loans & EMI section (deletes all loan accounts and EMI histories)',
      cards: 'Credit Cards section (deletes all credit cards and card spends)',
      categories: 'Categories and Subcategories (resets custom categories back to defaults)',
      entire_app: 'ENTIRE FinTrack application (all transactions, budgets, cards, loans, categories for your account ONLY)'
    };

    if (!window.confirm(`Are you sure you want to reset ${labels[section] || section}? This action cannot be undone.`)) {
      return;
    }

    setResetSectionLoading(section);
    setResetMsg(null);

    try {
      const userEmail = (user?.email || 'guest').toLowerCase();

      if (section === 'expected' || section === 'entire_app') {
        const cleanEmail = String(userEmail || '').trim().toLowerCase();
        localStorage.removeItem(`fintrack_budget_store_${userEmail}`);
        localStorage.removeItem(`fintrack_budgets_${userEmail}`);
        try {
          for (let i = localStorage.length - 1; i >= 0; i--) {
            const k = localStorage.key(i);
            if (!k) continue;
            const matchesHyphenBudget =
              (k.startsWith('fintrack-budget-') || k.startsWith('fintrack-budget-transactions-')) &&
              (!cleanEmail || k.endsWith(`_${cleanEmail}`) || !k.includes('@'));
            if (
              k.startsWith('fintrack_budget_') ||
              k.startsWith(`fintrack_budget_store_${userEmail}`) ||
              matchesHyphenBudget
            ) {
              localStorage.removeItem(k);
            }
          }
        } catch {}
      }

      if (section === 'actual' || section === 'entire_app') {
        localStorage.removeItem(`fintrack_transactions_${userEmail}`);
        localStorage.removeItem(`fintrack_cached_transactions_${userEmail}`);
      }

      if (section === 'loans' || section === 'entire_app') {
        localStorage.removeItem(`fintrack_loans_list_${userEmail}`);
        localStorage.removeItem(`fintrack_loan_repayments_${userEmail}`);
        localStorage.removeItem(`fintrack_loan_txs_${userEmail}`);
      }

      if (section === 'cards' || section === 'entire_app') {
        localStorage.removeItem(`fintrack_credit_cards_${userEmail}`);
        localStorage.removeItem(`fintrack_credit_card_txs_${userEmail}`);
        localStorage.removeItem(`fintrack_card_txs_${userEmail}`);
      }

      const res = await api.post('/user/reset-section', { section });
      if (res.data?.success) {
        setResetMsg({ type: 'success', text: res.data.message || 'Reset completed successfully!' });

        if (section === 'expected') {
          window.dispatchEvent(new CustomEvent('fintrack-budget-changed'));
          window.dispatchEvent(new CustomEvent('fintrack-budget-transactions-changed'));
        } else if (section === 'actual') {
          window.dispatchEvent(new CustomEvent('fintrack-transactions-changed'));
        } else if (section === 'loans') {
          window.dispatchEvent(new CustomEvent('fintrack-loans-changed'));
        } else if (section === 'cards') {
          window.dispatchEvent(new CustomEvent('fintrack-cards-updated'));
        }

        window.dispatchEvent(new CustomEvent('fintrack-data-synced'));

        setTimeout(() => {
          if (section === 'entire_app') {
            window.location.reload();
          }
        }, 1200);
      }
    } catch (err: any) {
      setResetMsg({ type: 'error', text: err.response?.data?.error || 'Reset operation failed. Please try again.' });
    } finally {
      setResetSectionLoading(null);
    }
  };

  const fetchSubscriptionPlans = async () => {
    setPlansLoading(true);
    try {
      const res = await api.get('/subscription-plans');
      if (res.data && res.data.success && Array.isArray(res.data.data)) {
        setPlans(res.data.data);
      }
    } catch (err) {
      console.error('Failed to load subscription plans', err);
    } finally {
      setPlansLoading(false);
    }
  };

  const fetchMyAccessRequests = async () => {
    try {
      const res = await api.get('/access-requests/my');
      if (res.data && res.data.success && Array.isArray(res.data.data)) {
        const pending = res.data.data
          .filter((r: any) => r.status === 'PENDING')
          .map((r: any) => (r.requestType || '').toUpperCase());
        setMyPendingRequests(pending);
      }
    } catch (err) {
      console.error('Failed to load access requests', err);
    }
  };

  const handleRequestPlanUpgrade = async (plan: SubscriptionPlanItem) => {
    setRequestingPlanCode(plan.planCode);
    try {
      await api.post('/access-requests', {
        requestType: `SUBSCRIPTION_${plan.planCode}`,
        details: `User requested upgrade to ${plan.planName} tier (${plan.planCode})`
      });
      setMyPendingRequests(prev => [...prev, `SUBSCRIPTION_${plan.planCode}`, `PLAN_UPGRADE_${plan.planCode}`, plan.planCode]);
      setReqMsg({
        type: 'success',
        text: 'Upgrade request has been sent, approval is pending.'
      });
      setTimeout(() => setReqMsg(null), 6000);
    } catch (err: any) {
      setReqMsg({
        type: 'error',
        text: err?.response?.data?.error || 'Could not send upgrade request. Please try again.'
      });
    } finally {
      setRequestingPlanCode(null);
    }
  };

  const fetchProfile = async () => {
    try {
      const res = await api.get('/profile');
      if (res.data && res.data.success && res.data.data) {
        const u = res.data.data;
        setName(u.name || user?.name || '');
        setPhone(u.phone || '');
        setAge(u.age ? String(u.age) : '');
        setGender(u.gender || 'Prefer not to say');
        setBio(u.bio || localStorage.getItem('fintrack_profile_bio') || '');
        if (u.photo) {
          setPhoto(u.photo);
          updateUser({ photo: u.photo });
        }
      } else if (user) {
        setName(user.name || '');
        setBio(localStorage.getItem('fintrack_profile_bio') || '');
        if (user.photo) setPhoto(user.photo);
      }
    } catch {
      if (user) {
        setName(user.name || '');
        setBio(localStorage.getItem('fintrack_profile_bio') || '');
        if (user.photo) setPhoto(user.photo);
      }
    }
  };

  const applyPhotoChange = async (newPhoto: string) => {
    setPhoto(newPhoto);
    if (newPhoto) {
      localStorage.setItem('fintrack_user_photo', newPhoto);
    } else {
      localStorage.removeItem('fintrack_user_photo');
    }
    updateUser({ photo: newPhoto });
    window.dispatchEvent(new CustomEvent('fintrack-profile-updated', { detail: { photo: newPhoto } }));

    // Immediately persist photo to database
    try {
      await api.put('/profile', {
        name: name.trim() || user?.name,
        phone: phone.trim() ? phone.trim() : null,
        age: age ? Number(age) : null,
        gender,
        photo: newPhoto || null
      });
    } catch (err) {
      console.warn('Auto-persist photo error:', err);
    }
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Use FileReader and Canvas compression to keep base64 compact (~30KB)
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_SIZE = 240;
        let width = img.width;
        let height = img.height;
        if (width > height) {
          if (width > MAX_SIZE) {
            height = Math.round((height * MAX_SIZE) / width);
            width = MAX_SIZE;
          }
        } else {
          if (height > MAX_SIZE) {
            width = Math.round((width * MAX_SIZE) / height);
            height = MAX_SIZE;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          const compressed = canvas.toDataURL('image/jpeg', 0.85);
          applyPhotoChange(compressed);
        }
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  const handleRemovePhoto = () => {
    applyPhotoChange('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSaving(true);
    setProfileMessage(null);
    try {
      const res = await api.put('/profile', {
        name: name.trim(),
        phone: phone.trim() ? phone.trim() : null,
        age: age ? Number(age) : null,
        gender,
        photo: photo || null
      });

      localStorage.setItem('fintrack_profile_bio', bio.trim());
      if (photo) localStorage.setItem('fintrack_user_photo', photo);
      else localStorage.removeItem('fintrack_user_photo');

      const updatedUser = res.data;
      updateUser({
        name: updatedUser?.name || name.trim(),
        phone: updatedUser?.phone || phone.trim(),
        age: updatedUser?.age,
        gender: updatedUser?.gender,
        photo: updatedUser?.photo ?? photo
      });
      window.dispatchEvent(new CustomEvent('fintrack-profile-updated', { detail: { name: name.trim(), photo } }));
      setProfileMessage({ type: 'success', text: 'Profile & photo saved successfully!' });
    } catch (err: any) {
      console.error('Failed to save profile:', err);
      const errMsg = err?.response?.data?.message || err?.message || 'Failed to save profile. Please check your details.';
      setProfileMessage({ type: 'error', text: errMsg });
    } finally {
      setProfileSaving(false);
    }
  };

  const handleCurrencyChange = (newCode: string) => {
    setCurrencyCode(newCode);
    currencyService.setActiveCurrency(newCode);
    setConfigMessage({
      type: 'success',
      text: `Currency converted to ${newCode}. All values update using live exchange rates.`
    });
    setTimeout(() => setConfigMessage(null), 3500);
  };

  const handleRefreshRates = async () => {
    setRatesRefreshing(true);
    await currencyService.fetchLiveRates();
    setRatesRefreshing(false);
    setRatesUpdatedTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    setConfigMessage({ type: 'success', text: 'Real-time exchange rates refreshed from global markets!' });
    setTimeout(() => setConfigMessage(null), 3000);
  };

  const handleDateFormatChange = (fmt: string) => {
    setDateFormat(fmt);
    localStorage.setItem('fintrack_date_format', fmt);
    setConfigMessage({ type: 'success', text: `Date display format updated to ${fmt}` });
    setTimeout(() => setConfigMessage(null), 3000);
  };

  const handleNumberFormatChange = (fmt: string) => {
    setNumberFormat(fmt);
    localStorage.setItem('fintrack_number_format', fmt);
    window.dispatchEvent(new CustomEvent('fintrack-currency-change'));
    setConfigMessage({ type: 'success', text: `Number grouping format updated to ${fmt === 'indian' ? 'Lakhs (1,00,000)' : 'Millions (100,000)'}` });
    setTimeout(() => setConfigMessage(null), 3000);
  };

  const handleFinancialYearChange = (fy: string) => {
    setFinancialYear(fy);
    localStorage.setItem('fintrack_financial_year', fy);
    setConfigMessage({ type: 'success', text: `Financial year cycle set to ${fy === 'apr_mar' ? 'April - March' : 'January - December'}` });
    setTimeout(() => setConfigMessage(null), 3000);
  };

  const handleSaveTransactionDefaults = (updates: Partial<{
    type: string;
    mode: string;
    category: string;
    card: string;
    note: string;
    autofocus: boolean;
  }>) => {
    if (updates.type !== undefined) {
      setDefaultType(updates.type);
      localStorage.setItem('fintrack-default-transaction-type', updates.type);
    }
    if (updates.mode !== undefined) {
      setDefaultPaymentMode(updates.mode);
      localStorage.setItem('fintrack-default-payment-mode', updates.mode);
    }
    if (updates.category !== undefined) {
      setDefaultCategory(updates.category);
      localStorage.setItem('fintrack-default-category', updates.category);
    }
    if (updates.card !== undefined) {
      setDefaultCard(updates.card);
      localStorage.setItem('fintrack-default-card', updates.card);
    }
    if (updates.note !== undefined) {
      setDefaultNote(updates.note);
      localStorage.setItem('fintrack-default-note', updates.note);
    }
    if (updates.autofocus !== undefined) {
      setAutoFocusAmount(updates.autofocus);
      localStorage.setItem('fintrack-autofocus-amount', String(updates.autofocus));
    }
    setTxMessage({ type: 'success', text: 'Default transaction preferences updated!' });
    setTimeout(() => setTxMessage(null), 3000);
  };



  const buildCsvBackupPayload = async () => {
    const res = await api.get('/transactions');
    const transactions = (res.data && res.data.success && Array.isArray(res.data.data)) ? res.data.data : [];
    const activeCur = currencyService.getActiveCurrencyCode();
    const headers = ['ID', 'Date', 'Type', 'Category', 'Subcategory', `Amount (${activeCur})`, 'Amount (Base INR)', 'Payment Mode', 'Card/Account', 'Description'];
    const rows = transactions.map((t: any) => {
      const baseAmt = Number(t.amount) || 0;
      const convertedAmt = (Math.round(currencyService.convertFromBase(baseAmt) * 100) / 100).toFixed(2);
      return [
        t.id,
        t.date || '',
        t.type || '',
        `"${(t.category || '').replace(/"/g, '""')}"`,
        `"${(t.subcategory || '').replace(/"/g, '""')}"`,
        convertedAmt,
        baseAmt,
        t.paymentMode || '',
        `"${(t.card || '').replace(/"/g, '""')}"`,
        `"${(t.description || '').replace(/"/g, '""')}"`
      ];
    });
    const rawCsv = [headers.join(','), ...rows.map((r: any[]) => r.join(','))].join('\n');
    const filename = `FinTrack_Transactions_${new Date().toISOString().substring(0, 10)}.csv`;
    return { rawCsv, filename, count: transactions.length };
  };

  const buildJsonBackupPayload = async () => {
    let transactions: any[] = [];
    try {
      const res = await api.get('/transactions');
      if (res.data && res.data.success && Array.isArray(res.data.data)) {
        transactions = res.data.data;
      }
    } catch (err) {
      console.warn('Could not fetch remote transactions for backup:', err);
    }

    const budgets: Record<string, any> = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && (key.startsWith('fintrack-budget') || key.startsWith('fintrack_budget') || key.startsWith('fintrack_deleted_categories'))) {
          budgets[key] = localStorage.getItem(key);
        }
      }
    } catch {}

    const backupData = {
      version: '2.0',
      exportDate: new Date().toISOString(),
      user: { name: user?.name, email: user?.email },
      settings: {
        currency: currencyCode,
        dateFormat,
        numberFormat,
        financialYear,
        theme
      },
      cards: cardService.getCards(user?.email),
      loans: loanService.getLoans(user?.email),
      bankAccounts: bankAccountService.getAccounts(user?.email),
      cashWallet: bankAccountService.getCashBalance(user?.email),
      budgets,
      transactions
    };
    const rawJson = JSON.stringify(backupData, null, 2);
    const filename = `FinTrack_Full_Workspace_${new Date().toISOString().substring(0, 10)}.json`;
    return { rawJson, filename };
  };

  const triggerBlobDownload = (content: string, filename: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDownloadSelectedExports = async () => {
    if (!exportIncludeCsv && !exportIncludeJson) {
      setExportMessage('Please check at least one format (CSV or JSON).');
      return;
    }
    setExporting(true);
    setExportMessage(null);
    try {
      const downloaded: string[] = [];
      if (exportIncludeCsv) {
        const csv = await buildCsvBackupPayload();
        triggerBlobDownload(csv.rawCsv, csv.filename, 'text/csv;charset=utf-8;');
        downloaded.push(`CSV (${csv.count} txns)`);
      }
      if (exportIncludeJson) {
        const json = await buildJsonBackupPayload();
        triggerBlobDownload(json.rawJson, json.filename, 'application/json;charset=utf-8;');
        downloaded.push('JSON (Full Backup)');
      }
      setExportMessage(`Downloaded: ${downloaded.join(' + ')}`);
      setTimeout(() => setExportMessage(null), 4500);
    } catch {
      setExportMessage('Failed to download selected export file(s).');
    } finally {
      setExporting(false);
    }
  };

  const handleSendSelectedExportsMail = async () => {
    if (!exportIncludeCsv && !exportIncludeJson) {
      setExportMessage('Please check at least one format (CSV or JSON).');
      return;
    }
    setSendingBackupMail(true);
    setExportMessage(null);
    try {
      const payload: Record<string, string> = {};
      if (exportIncludeCsv) {
        const csv = await buildCsvBackupPayload();
        payload.csvContent = csv.rawCsv;
        payload.csvFilename = csv.filename;
      }
      if (exportIncludeJson) {
        const json = await buildJsonBackupPayload();
        payload.jsonContent = json.rawJson;
        payload.jsonFilename = json.filename;
      }
      const res = await api.post('/export/send-email', payload);
      if (res.data?.success) {
        setExportMessage(res.data.message || 'Backup email sent to admin successfully!');
      } else {
        setExportMessage(res.data?.message || 'Failed to send backup email.');
      }
      setTimeout(() => setExportMessage(null), 5000);
    } catch (err: any) {
      setExportMessage(err?.response?.data?.message || 'Failed to send backup email.');
    } finally {
      setSendingBackupMail(false);
    }
  };

  const handleImportJSON = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const content = e.target?.result as string;
        const data = JSON.parse(content);

        // 1. Restore cards
        if (Array.isArray(data.cards) && data.cards.length > 0) {
          cardService.saveCards(data.cards, user?.email);
        }

        // 2. Restore loans
        if (Array.isArray(data.loans) && data.loans.length > 0) {
          loanService.saveLoans(data.loans, user?.email);
        }

        // 3. Restore bank accounts
        if (Array.isArray(data.bankAccounts) && data.bankAccounts.length > 0) {
          bankAccountService.saveAccounts(data.bankAccounts, user?.email);
        }

        // 4. Restore cash wallet
        if (data.cashWallet && typeof data.cashWallet.balance === 'number') {
          bankAccountService.updateCashBalance(data.cashWallet.balance, data.cashWallet.notes || 'Imported cash reserve', user?.email);
        }

        // 5. Restore budgets
        if (data.budgets && typeof data.budgets === 'object') {
          Object.keys(data.budgets).forEach(k => {
            if (data.budgets[k]) {
              localStorage.setItem(k, data.budgets[k]);
            }
          });
        }

        // Dispatch all reactive refresh events
        window.dispatchEvent(new CustomEvent('fintrack-cards-updated', { detail: data.cards }));
        window.dispatchEvent(new CustomEvent('fintrack-loans-changed', { detail: data.loans }));
        window.dispatchEvent(new CustomEvent('fintrack-accounts-updated', { detail: data.bankAccounts }));
        window.dispatchEvent(new CustomEvent('fintrack-cash-updated', { detail: data.cashWallet }));
        window.dispatchEvent(new CustomEvent('fintrack-transactions-changed'));

        setExportMessage(`Full Workspace Data (${data.cards?.length || 0} cards, ${data.loans?.length || 0} loans, accounts & budgets) imported successfully!`);
        setTimeout(() => setExportMessage(null), 5000);
      } catch (err: any) {
        setExportMessage('Invalid JSON backup file: ' + (err?.message || 'Parse error'));
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  };


  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      setPassMessage({ type: 'error', text: 'Please enter your current password.' });
      return;
    }
    if (newPassword.length < 8) {
      setPassMessage({ type: 'error', text: 'New password must be at least 8 characters (include uppercase, lowercase, number & special char).' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPassMessage({ type: 'error', text: 'New passwords do not match.' });
      return;
    }

    setPassChanging(true);
    setPassMessage(null);
    try {
      const res = await api.post('/auth/change-password', {
        currentPassword,
        newPassword
      });
      if (res.data?.token) {
        localStorage.setItem('token', res.data.token);
      }
      setPassMessage({ type: 'success', text: res.data?.message || 'Password changed successfully!' });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      void loadSecurityStatus();
    } catch (err: any) {
      setPassMessage({ type: 'error', text: err?.response?.data?.error || 'Failed to update password.' });
    } finally {
      setPassChanging(false);
    }
  };

  const getInitials = (n?: string) => {
    if (!n) return 'U';
    const parts = n.trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    return n.substring(0, 2).toUpperCase();
  };

  const themeOptions: { id: ThemeMode; label: string; desc: string; icon: React.ReactNode }[] = [
    {
      id: 'dark',
      label: 'Dark Mode',
      desc: 'High contrast dark glassmorphism',
      icon: <Moon size={22} />
    },
    {
      id: 'light',
      label: 'Light Mode',
      desc: 'Crisp white glassmorphism palette',
      icon: <Sun size={22} />
    },
    {
      id: 'system',
      label: 'System Default',
      desc: 'Automatically follow OS preference',
      icon: <Laptop size={22} />
    }
  ];

  // Real-time calculation example for UI
  const currentRate = currencyService.getRate(currencyCode);
  const convertedSample = (1000 * currentRate).toFixed(currencyCode === 'JPY' ? 0 : 2);
  const inverseRate = currentRate > 0 ? (1 / currentRate).toFixed(2) : '0';
  const swappedSample = currentRate > 0 ? (100 / currentRate).toFixed(2) : '0';
  const activeCfg = currencyService.getCurrencyConfig(currencyCode);

  return (
    <main
      className="fintrack-page-container ft-settings-page"
      style={{
        height: isMobile ? 'auto' : 'calc(100vh - 104px)',
        maxHeight: isMobile ? 'none' : 'calc(100vh - 104px)',
        overflow: isMobile ? 'visible' : 'hidden',
        display: 'flex',
        flexDirection: 'column',
        paddingBottom: isMobile ? 24 : 0,
        boxSizing: 'border-box'
      }}
    >
      <style>{`
        @keyframes ftSettingsFadeIn {
          from { opacity: 0; transform: translateY(6px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .ft-settings-split-shell {
          display: grid;
          grid-template-columns: 40% 60%;
          flex: 1;
          min-height: 0;
          height: 100%;
          overflow: hidden;
          gap: 0;
        }
        .ft-settings-left-pane,
        .ft-settings-right-pane {
          height: 100%;
          min-height: 0;
          overflow-y: auto;
          overflow-x: hidden;
          border: none !important;
          box-shadow: none !important;
          background: transparent;
          box-sizing: border-box;
        }
        .ft-settings-left-pane {
          padding: 4px 16px 24px 0;
        }
        .ft-settings-right-pane {
          padding: 4px 8px 32px 20px;
        }
        .ft-settings-left-pane::-webkit-scrollbar,
        .ft-settings-right-pane::-webkit-scrollbar {
          width: 6px;
        }
        .ft-settings-left-pane::-webkit-scrollbar-thumb,
        .ft-settings-right-pane::-webkit-scrollbar-thumb {
          background: rgba(148, 163, 184, 0.25);
          border-radius: 999px;
        }
        .ft-settings-nav-btn {
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 11px 14px;
          border-radius: 12px;
          border: none !important;
          background: transparent;
          cursor: pointer;
          text-align: left;
          transition: background 0.16s ease, transform 0.16s ease;
        }
        .ft-settings-nav-btn:hover {
          background: rgba(99, 102, 241, 0.08);
        }
        .ft-settings-nav-btn.active {
          background: rgba(99, 102, 241, 0.14);
        }
        /* Seamless right pane: remove outer card borders & shadows */
        .ft-settings-right-pane .settings-grid {
          display: block !important;
          margin: 0 !important;
          padding: 0 !important;
        }
        .ft-settings-right-pane .settings-grid > .summary-card,
        .ft-settings-right-pane > .summary-card {
          display: none !important;
          border: none !important;
          box-shadow: none !important;
          background: transparent !important;
          margin-top: 0 !important;
          padding: 4px 4px 20px !important;
          max-width: 100% !important;
          animation: ftSettingsFadeIn 0.22s ease both;
        }
        .ft-settings-right-pane[data-active-section="profile"] .settings-grid > .summary-card:nth-child(1),
        .ft-settings-right-pane[data-active-section="appearance"] .settings-grid > .summary-card:nth-child(2),
        .ft-settings-right-pane[data-active-section="currency"] .settings-grid > .summary-card:nth-child(3),
        .ft-settings-right-pane[data-active-section="defaults"] .settings-grid > .summary-card:nth-child(4),
        .ft-settings-right-pane[data-active-section="notifications"] .settings-grid > .summary-card:nth-child(5),
        .ft-settings-right-pane[data-active-section="audio"] .settings-grid > .summary-card:nth-child(6),
        .ft-settings-right-pane[data-active-section="data"] .settings-grid > .summary-card:nth-child(7),
        .ft-settings-right-pane[data-active-section="security"] .settings-grid > .summary-card:nth-child(8),
        .ft-settings-right-pane[data-active-section="resets"] .settings-grid > .summary-card:nth-child(9),
        .ft-settings-right-pane[data-active-section="sms"] > .summary-card:nth-of-type(2),
        .ft-settings-right-pane[data-active-section="subscription"] > .summary-card:nth-of-type(3),
        .ft-settings-right-pane[data-active-section="ai_voice"] > .summary-card:nth-of-type(4),
        .ft-settings-right-pane[data-active-section="email_sync"] > .summary-card:nth-of-type(5),
        .ft-settings-right-pane[data-active-section="mobile_app"] > .summary-card:nth-of-type(6),
        .ft-settings-right-pane[data-active-section="legal"] > .summary-card:nth-of-type(7) {
          display: block !important;
        }
        @media (max-width: 860px) {
          main.dashboard-container {
            height: auto !important;
            overflow: visible !important;
            max-width: 100% !important;
          }
          .ft-settings-split-shell {
            grid-template-columns: minmax(0, 1fr) !important;
            width: 100% !important;
            max-width: 100% !important;
            height: auto !important;
            overflow: visible !important;
          }
          .ft-settings-left-pane {
            display: none;
          }
          .ft-settings-right-pane {
            width: 100% !important;
            max-width: 100% !important;
            min-width: 0 !important;
            height: auto !important;
            overflow: visible !important;
            padding: 0 !important;
          }
          .ft-settings-right-pane .settings-grid {
            width: 100% !important;
            max-width: 100% !important;
            min-width: 0 !important;
          }
          .ft-settings-right-pane .settings-grid > .summary-card,
          .ft-settings-right-pane > .summary-card {
            display: block !important;
            width: 100% !important;
            max-width: 100% !important;
            min-width: 0 !important;
            box-sizing: border-box !important;
          }
        }
      `}</style>

      {/* Fixed Page Header */}
      <div className="page-header" style={{ flexShrink: 0, marginBottom: 12, paddingBottom: 8 }}>
        <div>
          <h1 className="page-title" style={{ margin: 0 }}>Settings &amp; Preferences</h1>
          <p className="page-subtitle" style={{ margin: '2px 0 0' }}>Manage your profile photo, visual appearance, real-time currency conversion &amp; defaults</p>
        </div>
        <div>
          <button
            onClick={logout}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              background: 'rgba(239, 68, 68, 0.15)',
              color: '#EF4444',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              padding: '10px 18px',
              borderRadius: 8,
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.2s'
            }}
          >
            <LogOut size={16} />
            Log Out
          </button>
        </div>
      </div>

      {/* Borderless 40% / 60% Independent-Scroll Split Screen */}
      <div className="ft-settings-split-shell">
        {/* LEFT PANE (40%): Section Titles Navigation */}
        <nav className="ft-settings-left-pane" aria-label="Settings sections">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {settingsNavItems.map(item => {
              const isActive = activeSettingsSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectSettingsSection(item.id)}
                  className={`ft-settings-nav-btn${isActive ? ' active' : ''}`}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                    <div
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 10,
                        background: isActive ? item.color : item.bg,
                        color: isActive ? '#FFFFFF' : item.color,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        transition: 'all 0.18s ease'
                      }}
                    >
                      {item.icon}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13.5, fontWeight: isActive ? 700 : 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {item.title}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: 1 }}>
                        {item.subtitle}
                      </div>
                    </div>
                  </div>
                  <ChevronRight
                    size={16}
                    style={{
                      color: isActive ? item.color : 'var(--text-muted)',
                      opacity: isActive ? 1 : 0.45,
                      flexShrink: 0,
                      transition: 'transform 0.16s ease'
                    }}
                  />
                </button>
              );
            })}
          </div>
        </nav>

        {/* RIGHT PANE (60%): Active Section Settings */}
        <div
          ref={rightPaneRef}
          className="ft-settings-right-pane"
          data-active-section={activeSettingsSection}
        >
      <div className="settings-grid">
        
        {/* 1. Profile Information Card with Photo Upload */}
        <div className="summary-card" style={{ padding: isMobile ? '16px 14px' : 28 }}>
          {isMobile ? (
            renderSectionHeader('profile', <User size={22} />, 'Profile Information', 'Personal identity, photo & contact details', 'rgba(99, 102, 241, 0.15)', 'var(--accent-indigo)')
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 12,
                    background: 'rgba(99, 102, 241, 0.15)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--accent-indigo)'
                  }}
                >
                  <User size={22} />
                </div>
                <div>
                  <h2 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                    Profile Information
                  </h2>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                    Personal identity, photo & contact details
                  </span>
                </div>
              </div>

              {/* Profile Avatar Badge on PC view top-right */}
              <div
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: '50%',
                  background: 'linear-gradient(135deg, var(--accent-indigo) 0%, var(--accent-purple) 100%)',
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 700,
                  fontSize: 18,
                  boxShadow: '0 4px 14px rgba(99, 102, 241, 0.35)',
                  overflow: 'hidden',
                  position: 'relative'
                }}
              >
                {photo ? (
                  <img
                    src={photo}
                    alt="Profile"
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                ) : (
                  getInitials(name || user?.name)
                )}
              </div>
            </div>
          )}
          <div style={{ display: (!isMobile || expandedSections.has('profile')) ? 'block' : 'none' }}>

            {isMobile && (
            <div
              style={{
                width: 52,
                height: 52,
                borderRadius: '50%',
                background: 'linear-gradient(135deg, var(--accent-indigo) 0%, var(--accent-purple) 100%)',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontSize: 18,
                boxShadow: '0 4px 14px rgba(99, 102, 241, 0.35)',
                overflow: 'hidden',
                position: 'relative'
              }}
            >
              {photo ? (
                <img
                  src={photo}
                  alt="Profile"
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              ) : (
                getInitials(name || user?.name)
              )}
            </div>
            )}

          {/* Photo Management Section */}
          <div
            style={{
              padding: '14px 16px',
              borderRadius: 12,
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-color)',
              marginBottom: 16
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                  Profile Photo
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                  Upload a photo to display in the top navigation bar and account badges
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handlePhotoUpload}
                  accept="image/*"
                  style={{ display: 'none' }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '8px 12px',
                    borderRadius: 8,
                    background: 'rgba(99, 102, 241, 0.15)',
                    color: 'var(--accent-indigo)',
                    border: '1px solid rgba(99, 102, 241, 0.3)',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  <Camera size={14} />
                  {photo ? 'Change Photo' : 'Upload Photo'}
                </button>

                {photo && (
                  <button
                    type="button"
                    onClick={handleRemovePhoto}
                    style={{
                      padding: '8px 12px',
                      borderRadius: 8,
                      background: 'rgba(239, 68, 68, 0.12)',
                      color: '#EF4444',
                      border: '1px solid rgba(239, 68, 68, 0.25)',
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>

            {/* Quick Preset Avatars */}
            <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border-color)' }}>
              <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, display: 'block', marginBottom: 8 }}>
                OR CHOOSE A PRESET AVATAR:
              </span>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                {PRESET_AVATARS.map((pUrl, idx) => (
                  <img
                    key={idx}
                    src={pUrl}
                    alt={`Preset ${idx + 1}`}
                    onClick={() => applyPhotoChange(pUrl)}
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: '50%',
                      objectFit: 'cover',
                      cursor: 'pointer',
                      border: photo === pUrl ? '2px solid var(--accent-indigo)' : '1px solid var(--border-color)',
                      transform: photo === pUrl ? 'scale(1.15)' : 'none',
                      transition: 'all 0.2s ease'
                    }}
                  />
                ))}
              </div>
            </div>
          </div>

          <form onSubmit={handleSaveProfile} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                FULL NAME
              </label>
              <input
                type="text"
                className="modal-input"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="Enter your full name"
                required
              />
            </div>

            <div className="settings-form-row">
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  EMAIL ADDRESS
                </label>
                <input
                  type="email"
                  className="modal-input"
                  value={user?.email || ''}
                  disabled
                  style={{ opacity: 0.65, cursor: 'not-allowed' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  PHONE NUMBER
                </label>
                <input
                  type="text"
                  className="modal-input"
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                />
              </div>
            </div>

            <div className="settings-form-row">
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  AGE
                </label>
                <input
                  type="number"
                  className="modal-input"
                  value={age}
                  onChange={e => setAge(e.target.value)}
                  placeholder="e.g. 28"
                  min="1"
                  max="120"
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  GENDER
                </label>
                <select
                  className="modal-select"
                  value={gender}
                  onChange={e => setGender(e.target.value)}
                >
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Non-binary">Non-binary</option>
                  <option value="Prefer not to say">Prefer not to say</option>
                </select>
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                OCCUPATION / BIO (OPTIONAL)
              </label>
              <input
                type="text"
                className="modal-input"
                value={bio}
                onChange={e => setBio(e.target.value)}
                placeholder="e.g. Software Engineer, Freelancer, Investor"
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}>
              <button
                type="submit"
                className="btn-primary"
                disabled={profileSaving}
                style={{ display: 'flex', alignItems: 'center', gap: 8 }}
              >
                <Save size={16} />
                {profileSaving ? 'Saving...' : 'Save Profile'}
              </button>

              {profileMessage && (
                <span
                  style={{
                    fontSize: 13,
                    color: profileMessage.type === 'success' ? '#10B981' : '#EF4444',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6
                  }}
                >
                  {profileMessage.type === 'success' ? <CheckCircle size={16} /> : <AlertCircle size={16} />}
                  {profileMessage.text}
                </span>
              )}
            </div>
          </form>
          </div>
        </div>

        {/* 2. Appearance & Theme Mode Card */}
        <div className="summary-card" style={{ padding: isMobile ? '16px 14px' : 28 }}>
          {renderSectionHeader('appearance', <Palette size={22} />, 'Appearance & Theme Mode', 'Applied synchronously across all dashboard, table and modal views', 'rgba(236, 72, 153, 0.15)', '#EC4899')}
          <div style={{ display: (!isMobile || expandedSections.has('appearance')) ? 'block' : 'none' }}>

          <div className="settings-theme-grid">
            {themeOptions.map(opt => {
              const active = theme === opt.id;
              return (
                <div
                  key={opt.id}
                  onClick={() => setTheme(opt.id)}
                  style={{
                    padding: '18px 14px',
                    borderRadius: 14,
                    border: active
                      ? '2px solid var(--accent-indigo)'
                      : '1px solid var(--border-color)',
                    background: active
                      ? 'rgba(99, 102, 241, 0.15)'
                      : 'var(--bg-secondary)',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    textAlign: 'center',
                    gap: 10,
                    transition: 'all 0.2s',
                    position: 'relative'
                  }}
                >
                  <div style={{ color: active ? 'var(--accent-indigo)' : 'var(--text-secondary)' }}>
                    {opt.icon}
                  </div>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-primary)' }}>
                      {opt.label}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}>
                      {opt.desc}
                    </div>
                  </div>

                  {active && (
                    <div
                      style={{
                        position: 'absolute',
                        top: 8,
                        right: 8,
                        color: '#10B981'
                      }}
                    >
                      <CheckCircle size={16} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div
            style={{
              marginTop: 22,
              padding: '14px 16px',
              borderRadius: 10,
              background: 'rgba(99, 102, 241, 0.08)',
              border: '1px solid rgba(99, 102, 241, 0.2)',
              fontSize: 13,
              color: 'var(--text-secondary)'
            }}
          >
            Active palette: <strong style={{ color: 'var(--accent-indigo)' }}>{effectiveTheme.toUpperCase()}</strong> ({theme} preference).
            Every component including charts, ledgers, modals, and tables automatically re-render based on this mode.
          </div>

          {/* Language Selector (English / Tamil - translates entire website live) */}
          <div style={{ marginTop: 24, paddingTop: 20, borderTop: '1px solid var(--border-color)' }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>
              Language
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 14 }}>
              Choose your preferred display language across the entire website
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
              {[
                { id: 'en' as AppLanguage, label: 'English', sub: 'Default English UI' },
                { id: 'ta' as AppLanguage, label: 'தமிழ் (Tamil)', sub: 'முழு இணையதளம் தமிழ் மொழியில்' }
              ].map(opt => {
                const active = appLanguage === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-no-translate="true"
                    onClick={() => {
                      setAppLanguageState(opt.id);
                      setAppLanguage(opt.id);
                    }}
                    style={{
                      padding: '14px 16px',
                      borderRadius: 12,
                      border: active ? '2px solid var(--accent-indigo)' : '1px solid var(--border-color)',
                      background: active ? 'rgba(99, 102, 241, 0.12)' : 'var(--bg-secondary)',
                      cursor: 'pointer',
                      textAlign: 'left',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      transition: 'all 0.18s ease'
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-primary)' }}>{opt.label}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>{opt.sub}</div>
                    </div>
                    {active && <CheckCircle size={18} color="#10B981" />}
                  </button>
                );
              })}
            </div>
          </div>
          </div>
        </div>

        {/* 3. Real-Time Currency Conversion & System Configuration Card */}
        <div className="summary-card" style={{ padding: isMobile ? '16px 14px' : 28 }}>
          {renderSectionHeader('currency', <RefreshCw size={22} />, 'Real-Time Currency & System', 'Live exchange rates & currency conversion across all pages', 'rgba(16, 185, 129, 0.15)', '#10B981')}
          <div style={{ display: (!isMobile || expandedSections.has('currency')) ? 'block' : 'none' }}>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
              <button
                type="button"
                onClick={handleRefreshRates}
                disabled={ratesRefreshing}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '8px 14px',
                  borderRadius: 8,
                  background: 'rgba(16, 185, 129, 0.15)',
                  color: '#10B981',
                  border: '1px solid rgba(16, 185, 129, 0.3)',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
                title="Refresh live exchange rates"
              >
                <RefreshCw size={13} className={ratesRefreshing ? 'animate-spin' : ''} />
                {ratesRefreshing ? 'Syncing...' : 'Sync Rates'}
              </button>
            </div>

          {/* Real-Time Conversion Display matching Google Converter style */}
          {currencyCode === 'INR' ? (
            <div
              style={{
                padding: '16px 20px',
                borderRadius: 14,
                background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.08) 0%, rgba(139, 92, 246, 0.08) 100%)',
                border: '1px solid rgba(99, 102, 241, 0.25)',
                marginBottom: 20
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                    Base Currency: Indian Rupee (INR ₹)
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                    All transactions are recorded natively in INR. Live exchange benchmarks against major currencies:
                  </div>
                </div>
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Updated {ratesUpdatedTime}</span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10 }}>
                {[
                  { code: 'USD', flag: '🇺🇸', label: '1 USD' },
                  { code: 'EUR', flag: '🇪🇺', label: '1 EUR' },
                  { code: 'GBP', flag: '🇬🇧', label: '1 GBP' },
                  { code: 'AED', flag: '🇦🇪', label: '1 AED' }
                ].map(c => {
                  const r = currencyService.getRate(c.code);
                  const inrVal = r > 0 ? (1 / r).toFixed(2) : '--';
                  return (
                    <div
                      key={c.code}
                      style={{
                        padding: '8px 12px',
                        borderRadius: 8,
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border-color)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between'
                      }}
                    >
                      <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        {c.flag} {c.label}
                      </span>
                      <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                        ₹{inrVal}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div
              style={{
                padding: '16px 20px',
                borderRadius: 14,
                background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.12) 0%, rgba(139, 92, 246, 0.12) 100%)',
                border: '1px solid rgba(99, 102, 241, 0.3)',
                marginBottom: 20
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 600 }}>
                    {!swapPreview ? '₹1,000.00 INR =' : `100.00 ${currencyCode} =`}
                  </div>
                  <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--text-primary)', marginTop: 4 }}>
                    {!swapPreview ? (
                      <>
                        {activeCfg.symbol} {convertedSample} <span style={{ fontSize: 16, color: 'var(--accent-indigo)' }}>{currencyCode}</span>
                      </>
                    ) : (
                      <>
                        ₹ {swappedSample} <span style={{ fontSize: 16, color: 'var(--accent-indigo)' }}>INR</span>
                      </>
                    )}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                    Real-time market rate • 1 {currencyCode} = ₹{inverseRate} INR (1 INR = {currentRate.toFixed(4)} {currencyCode}) • {ratesUpdatedTime}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSwapPreview(!swapPreview)}
                  title="Swap conversion direction"
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 12,
                    background: 'rgba(99, 102, 241, 0.2)',
                    border: '1px solid rgba(99, 102, 241, 0.3)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--accent-indigo)',
                    cursor: 'pointer',
                    transition: 'all 0.2s'
                  }}
                >
                  <ArrowRightLeft size={20} />
                </button>
              </div>
            </div>
          )}

          {configMessage && (
            <div style={{ padding: '8px 12px', borderRadius: 8, background: 'rgba(16, 185, 129, 0.12)', color: '#10B981', fontSize: 12, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 16 }}>
              <CheckCircle size={14} />
              {configMessage.text}
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Currency Selector */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '14px 16px',
              background: 'var(--bg-secondary)',
              borderRadius: 10,
              border: '1px solid var(--border-color)'
            }}>
              <div>
                <span style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: 14, display: 'block' }}>
                  System Currency
                </span>
                <span style={{ color: 'var(--text-secondary)', fontSize: 12 }}>
                  Converts amounts across dashboard, tables & ledger in real-time
                </span>
              </div>
              <select
                className="modal-select"
                style={{ width: isMobile ? '100%' : 190, minWidth: isMobile ? 0 : 190 }}
                value={currencyCode}
                onChange={e => handleCurrencyChange(e.target.value)}
              >
                {SUPPORTED_CURRENCIES.map(c => (
                  <option key={c.code} value={c.code}>
                    {c.flag} {c.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Date Display Format */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '14px 16px',
              background: 'var(--bg-secondary)',
              borderRadius: 10,
              border: '1px solid var(--border-color)'
            }}>
              <div>
                <span style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: 14, display: 'block' }}>
                  Date Display Format
                </span>
                <span style={{ color: 'var(--text-secondary)', fontSize: 12 }}>
                  Table and transaction timestamp presentation
                </span>
              </div>
              <select
                className="modal-select"
                style={{ width: isMobile ? '100%' : 160, minWidth: isMobile ? 0 : 160 }}
                value={dateFormat}
                onChange={e => handleDateFormatChange(e.target.value)}
              >
                <option value="DD/MM/YYYY">DD/MM/YYYY (India/UK)</option>
                <option value="MM/DD/YYYY">MM/DD/YYYY (US)</option>
                <option value="YYYY-MM-DD">YYYY-MM-DD (ISO)</option>
              </select>
            </div>

            {/* Number Grouping Format */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '14px 16px',
              background: 'var(--bg-secondary)',
              borderRadius: 10,
              border: '1px solid var(--border-color)'
            }}>
              <div>
                <span style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: 14, display: 'block' }}>
                  Number Grouping System
                </span>
                <span style={{ color: 'var(--text-secondary)', fontSize: 12 }}>
                  Separator style for currency amounts
                </span>
              </div>
              <select
                className="modal-select"
                style={{ width: isMobile ? '100%' : 180, minWidth: isMobile ? 0 : 180 }}
                value={numberFormat}
                onChange={e => handleNumberFormatChange(e.target.value)}
              >
                <option value="indian">Indian (1,00,000 Lakhs)</option>
                <option value="international">International (100,000 Millions)</option>
              </select>
            </div>

            {/* Financial Year Cycle */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '14px 16px',
              background: 'var(--bg-secondary)',
              borderRadius: 10,
              border: '1px solid var(--border-color)'
            }}>
              <div>
                <span style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: 14, display: 'block' }}>
                  Financial Year Cycle
                </span>
                <span style={{ color: 'var(--text-secondary)', fontSize: 12 }}>
                  Fiscal period calculation interval
                </span>
              </div>
              <select
                className="modal-select"
                style={{ width: isMobile ? '100%' : 180, minWidth: isMobile ? 0 : 180 }}
                value={financialYear}
                onChange={e => handleFinancialYearChange(e.target.value)}
              >
                <option value="apr_mar">April 1 – March 31 (FY)</option>
                <option value="jan_dec">January 1 – December 31 (CY)</option>
              </select>
            </div>

            {/* System Info Readouts */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 4 }}>
              <div style={{ padding: '12px 14px', background: 'var(--bg-secondary)', borderRadius: 10, border: '1px solid var(--border-color)' }}>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase' }}>
                  Backend Database
                </div>
                <div style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: 700, marginTop: 4 }}>
                  MySQL 8.0 (Spring JPA)
                </div>
              </div>

              <div style={{ padding: '12px 14px', background: 'var(--bg-secondary)', borderRadius: 10, border: '1px solid var(--border-color)' }}>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase' }}>
                  API Server Status
                </div>
                <div style={{ fontSize: 13, color: '#10B981', fontWeight: 700, marginTop: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#10B981', display: 'inline-block', boxShadow: '0 0 6px #10B981' }} />
                  Live & Connected
                </div>
              </div>
            </div>
          </div>
          </div>
        </div>

        {/* 4. Default Transaction Preferences Card */}
        <div className="summary-card" style={{ padding: isMobile ? '16px 14px' : 28 }}>
          {renderSectionHeader('preferences', <Sliders size={22} />, 'Default Transaction Preferences', 'Pre-configured defaults for the Add Transaction modal', 'rgba(245, 158, 11, 0.15)', '#F59E0B')}
          <div style={{ display: (!isMobile || expandedSections.has('preferences')) ? 'block' : 'none' }}>
            {txMessage && (
              <div style={{ marginBottom: 14, fontSize: 13, color: '#10B981', display: 'flex', alignItems: 'center', gap: 5 }}>
                <CheckCircle size={15} /> {txMessage.text}
              </div>
            )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* 1. Default Type */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '14px 16px',
              background: 'var(--bg-secondary)',
              borderRadius: 10,
              border: '1px solid var(--border-color)'
            }}>
              <div>
                <div style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: 14 }}>
                  Default Transaction Type
                </div>
                <div style={{ color: 'var(--text-secondary)', fontSize: 12, marginTop: 2 }}>
                  Selected automatically when opening the new transaction modal
                </div>
              </div>
              <select
                className="modal-select"
                style={{ width: isMobile ? '100%' : 150, minWidth: isMobile ? 0 : 150 }}
                value={defaultType}
                onChange={e => handleSaveTransactionDefaults({ type: e.target.value })}
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
                <option value="savings">Savings</option>
              </select>
            </div>

            {/* 2. Default Payment Mode */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '14px 16px',
              background: 'var(--bg-secondary)',
              borderRadius: 10,
              border: '1px solid var(--border-color)'
            }}>
              <div>
                <div style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: 14 }}>
                  Default Payment Mode
                </div>
                <div style={{ color: 'var(--text-secondary)', fontSize: 12, marginTop: 2 }}>
                  Standard mode of payment for daily entries
                </div>
              </div>
              <select
                className="modal-select"
                style={{ width: isMobile ? '100%' : 170, minWidth: isMobile ? 0 : 170 }}
                value={defaultPaymentMode}
                onChange={e => handleSaveTransactionDefaults({ mode: e.target.value })}
              >
                <option value="upi">UPI</option>
                <option value="credit">Credit Card</option>
                <option value="debit">Debit Card</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="netbanking">Net Banking / NEFT</option>
                <option value="cash">Cash</option>
              </select>
            </div>

            {/* 3. Default Category */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '14px 16px',
              background: 'var(--bg-secondary)',
              borderRadius: 10,
              border: '1px solid var(--border-color)'
            }}>
              <div>
                <div style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: 14 }}>
                  Default Category
                </div>
                <div style={{ color: 'var(--text-secondary)', fontSize: 12, marginTop: 2 }}>
                  Pre-selected category when adding an expense
                </div>
              </div>
              <select
                className="modal-select"
                style={{ width: isMobile ? '100%' : 180, minWidth: isMobile ? 0 : 180 }}
                value={defaultCategory}
                onChange={e => handleSaveTransactionDefaults({ category: e.target.value })}
              >
                <option value="Food & Groceries">Food & Groceries</option>
                <option value="Housing & Rent">Housing & Rent</option>
                <option value="Dining & Entertainment">Dining & Entertainment</option>
                <option value="Transportation & Auto">Transportation & Auto</option>
                <option value="Utilities & Internet">Utilities & Internet</option>
                <option value="Shopping & Personal">Shopping & Personal</option>
                <option value="Healthcare & Medical">Healthcare & Medical</option>
                <option value="Salary">Salary (Income)</option>
                <option value="Investments">Investments (Savings)</option>
              </select>
            </div>

            {/* 4. Default Card Label */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '14px 16px',
              background: 'var(--bg-secondary)',
              borderRadius: 10,
              border: '1px solid var(--border-color)'
            }}>
              <div>
                <div style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: 14 }}>
                  Default Card / Account Label
                </div>
                <div style={{ color: 'var(--text-secondary)', fontSize: 12, marginTop: 2 }}>
                  Auto-fills card name when Credit/Debit mode is selected
                </div>
              </div>
              <input
                type="text"
                className="modal-input"
                style={{ width: isMobile ? '100%' : 170, minWidth: isMobile ? 0 : 170 }}
                placeholder="e.g. HDFC Millennia"
                value={defaultCard}
                onChange={e => handleSaveTransactionDefaults({ card: e.target.value })}
              />
            </div>

            {/* 5. Default Transaction Note */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '14px 16px',
              background: 'var(--bg-secondary)',
              borderRadius: 10,
              border: '1px solid var(--border-color)'
            }}>
              <div>
                <div style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: 14 }}>
                  Default Transaction Note
                </div>
                <div style={{ color: 'var(--text-secondary)', fontSize: 12, marginTop: 2 }}>
                  Pre-fills the description/note when adding a transaction
                </div>
              </div>
              <input
                type="text"
                className="modal-input"
                style={{ width: isMobile ? '100%' : 170, minWidth: isMobile ? 0 : 170 }}
                placeholder="e.g. Regular Expense"
                value={defaultNote}
                onChange={e => handleSaveTransactionDefaults({ note: e.target.value })}
              />
            </div>

            {/* 6. Auto Focus Amount Checkbox */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '14px 16px',
              background: 'var(--bg-secondary)',
              borderRadius: 10,
              border: '1px solid var(--border-color)'
            }}>
              <div>
                <div style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: 14 }}>
                  Auto-focus Amount Input
                </div>
                <div style={{ color: 'var(--text-secondary)', fontSize: 12, marginTop: 2 }}>
                  Automatically position cursor in the amount input when modal opens
                </div>
              </div>
              <input
                type="checkbox"
                checked={autoFocusAmount}
                onChange={e => handleSaveTransactionDefaults({ autofocus: e.target.checked })}
                style={{ width: 18, height: 18, cursor: 'pointer', accentColor: 'var(--accent-indigo)' }}
              />
            </div>
          </div>
          </div>
        </div>

        {/* 5. Notification Controls & Daily Reports Card */}
        <div className="summary-card" style={{ padding: isMobile ? '16px 14px' : 28 }}>
          {renderSectionHeader('notifications', <Bell size={22} />, 'Notification Controls & Daily Reports', 'Granular Software (in-app) & SMTP Mail dual-channel preferences', 'rgba(59, 130, 246, 0.15)', '#3B82F6')}
          <div style={{ display: (!isMobile || expandedSections.has('notifications')) ? 'block' : 'none' }}>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 14 }}>
              <button
                type="button"
                onClick={handleTriggerTestEod}
                disabled={eodTesting}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 14px',
                  borderRadius: 8,
                  background: 'var(--bg-secondary)',
                  color: '#38BDF8',
                  border: '1px solid rgba(56, 189, 248, 0.3)',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
                title="Dispatches a test EOD Financial Summary with PDF directly to your email"
              >
                <Mail size={14} />
                {eodTesting ? 'Dispatching Test Email...' : 'Send Test EOD Digest'}
              </button>
            </div>

          {notifMsg && (
            <div
              style={{
                marginBottom: 16,
                padding: '10px 14px',
                borderRadius: 8,
                background: notifMsg.type === 'success' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                color: notifMsg.type === 'success' ? '#10B981' : '#EF4444',
                fontSize: 13,
                display: 'flex',
                alignItems: 'center',
                gap: 8
              }}
            >
              {notifMsg.type === 'success' ? <CheckCircle size={16} /> : <AlertCircle size={16} />}
              {notifMsg.text}
            </div>
          )}

          {/* Matrix Table */}
          <div style={{ overflowX: 'auto', border: '1px solid var(--border-color)', borderRadius: 12, marginBottom: 20 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 13 }}>
              <thead>
                <tr style={{ background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)' }}>
                  <th style={{ padding: '12px 16px', color: 'var(--text-secondary)', fontWeight: 600 }}>EVENT TYPE</th>
                  <th style={{ padding: '12px 16px', color: 'var(--text-secondary)', fontWeight: 600, textAlign: 'center' }}>
                    SOFTWARE (IN-APP)
                  </th>
                  <th style={{ padding: '12px 16px', color: 'var(--text-secondary)', fontWeight: 600, textAlign: 'center' }}>
                    EMAIL NOTIFICATION
                  </th>
                </tr>
              </thead>
              <tbody>
                {/* 1. Transaction */}
                <tr style={{ borderBottom: '1px solid var(--border-color)' }}>
                  <td style={{ padding: '14px 16px' }}>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>New Transaction Recorded</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Triggered on every income or expense entry</div>
                  </td>
                  <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                    <input
                      type="checkbox"
                      checked={notifSettings.txSoftware}
                      onChange={e => handleToggleNotif('txSoftware', e.target.checked)}
                      style={{ width: 18, height: 18, accentColor: '#6366F1', cursor: 'pointer' }}
                    />
                  </td>
                  <td style={{ padding: '14px 16px', textAlign: 'center', color: 'var(--text-secondary)', fontSize: 12 }}>
                    <span style={{ padding: '3px 8px', borderRadius: 4, background: 'rgba(100, 116, 139, 0.15)' }}>
                      In-App Only
                    </span>
                  </td>
                </tr>

                {/* 2. Password Reset */}
                <tr style={{ borderBottom: '1px solid var(--border-color)' }}>
                  <td style={{ padding: '14px 16px' }}>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>Password Reset & OTP</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Security alerts when credentials change</div>
                  </td>
                  <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                    <input
                      type="checkbox"
                      checked={notifSettings.pwdResetSoftware}
                      onChange={e => handleToggleNotif('pwdResetSoftware', e.target.checked)}
                      style={{ width: 18, height: 18, accentColor: '#6366F1', cursor: 'pointer' }}
                    />
                  </td>
                  <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                    <input
                      type="checkbox"
                      checked={notifSettings.pwdResetMail}
                      onChange={e => handleToggleNotif('pwdResetMail', e.target.checked)}
                      style={{ width: 18, height: 18, accentColor: '#6366F1', cursor: 'pointer' }}
                    />
                  </td>
                </tr>

                {/* 3. EOD Digest */}
                <tr style={{ borderBottom: '1px solid var(--border-color)' }}>
                  <td style={{ padding: '14px 16px' }}>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>EOD Financial Digest & Report</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                      Periodic net worth, category spend summary & attached PDF
                    </div>
                  </td>
                  <td style={{ padding: '14px 16px', textAlign: 'center', color: 'var(--text-secondary)', fontSize: 12 }}>
                    <span style={{ padding: '3px 8px', borderRadius: 4, background: 'rgba(100, 116, 139, 0.15)' }}>
                      Email Only
                    </span>
                  </td>
                  <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                    <input
                      type="checkbox"
                      checked={notifSettings.eodMail}
                      onChange={e => handleToggleNotif('eodMail', e.target.checked)}
                      style={{ width: 18, height: 18, accentColor: '#6366F1', cursor: 'pointer' }}
                    />
                  </td>
                </tr>

                {/* 4. Access Request Status */}
                <tr style={{ borderBottom: '1px solid var(--border-color)' }}>
                  <td style={{ padding: '14px 16px' }}>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>Access Request Approval / Updates</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Notifies when admin reviews your limit or unlock request</div>
                  </td>
                  <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                    <input
                      type="checkbox"
                      checked={notifSettings.accessSoftware}
                      onChange={e => handleToggleNotif('accessSoftware', e.target.checked)}
                      style={{ width: 18, height: 18, accentColor: '#6366F1', cursor: 'pointer' }}
                    />
                  </td>
                  <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                    <input
                      type="checkbox"
                      checked={notifSettings.accessMail}
                      onChange={e => handleToggleNotif('accessMail', e.target.checked)}
                      style={{ width: 18, height: 18, accentColor: '#6366F1', cursor: 'pointer' }}
                    />
                  </td>
                </tr>

                {/* 5. Login Security Alerts */}
                <tr style={{ borderBottom: '1px solid var(--border-color)' }}>
                  <td style={{ padding: '14px 16px' }}>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>New Sign-In Alert</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Email with IP and timestamp when you log in</div>
                  </td>
                  <td style={{ padding: '14px 16px', textAlign: 'center', color: 'var(--text-secondary)', fontSize: 12 }}>
                    <span style={{ padding: '3px 8px', borderRadius: 4, background: 'rgba(100, 116, 139, 0.15)' }}>
                      Email Only
                    </span>
                  </td>
                  <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                    <input
                      type="checkbox"
                      checked={notifSettings.loginMail}
                      onChange={e => handleToggleNotif('loginMail', e.target.checked)}
                      style={{ width: 18, height: 18, accentColor: '#6366F1', cursor: 'pointer' }}
                    />
                  </td>
                </tr>

                {/* 6. Maintenance Notices */}
                <tr style={{ borderBottom: '1px solid var(--border-color)' }}>
                  <td style={{ padding: '14px 16px' }}>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>Scheduled Maintenance Alerts</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Advance notices when admin schedules downtime</div>
                  </td>
                  <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                    <input
                      type="checkbox"
                      checked={notifSettings.maintenanceSoftware}
                      onChange={e => handleToggleNotif('maintenanceSoftware', e.target.checked)}
                      style={{ width: 18, height: 18, accentColor: '#6366F1', cursor: 'pointer' }}
                    />
                  </td>
                  <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                    <input
                      type="checkbox"
                      checked={notifSettings.maintenanceMail}
                      onChange={e => handleToggleNotif('maintenanceMail', e.target.checked)}
                      style={{ width: 18, height: 18, accentColor: '#6366F1', cursor: 'pointer' }}
                    />
                  </td>
                </tr>

                {/* 7. Credit Card Bill Due Alerts */}
                <tr style={{ borderBottom: '1px solid var(--border-color)' }}>
                  <td style={{ padding: '14px 16px' }}>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>Credit Card Bill Due Date Alerts</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Advance alert before your credit card payment due date arrives</div>
                  </td>
                  <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                    <input
                      type="checkbox"
                      checked={notifSettings.ccBillAlertSoftware !== false}
                      onChange={e => handleToggleNotif('ccBillAlertSoftware', e.target.checked)}
                      style={{ width: 18, height: 18, accentColor: '#6366F1', cursor: 'pointer' }}
                    />
                  </td>
                  <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                    <input
                      type="checkbox"
                      checked={notifSettings.ccBillAlertMail !== false}
                      onChange={e => handleToggleNotif('ccBillAlertMail', e.target.checked)}
                      style={{ width: 18, height: 18, accentColor: '#6366F1', cursor: 'pointer' }}
                    />
                  </td>
                </tr>

                {/* 8. Loan & EMI Payment Alerts */}
                <tr>
                  <td style={{ padding: '14px 16px' }}>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>Loan & EMI Payment Alerts</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Advance alert before monthly home/car/personal loan EMI debit date</div>
                  </td>
                  <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                    <input
                      type="checkbox"
                      checked={notifSettings.emiAlertSoftware !== false}
                      onChange={e => handleToggleNotif('emiAlertSoftware', e.target.checked)}
                      style={{ width: 18, height: 18, accentColor: '#6366F1', cursor: 'pointer' }}
                    />
                  </td>
                  <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                    <input
                      type="checkbox"
                      checked={notifSettings.emiAlertMail !== false}
                      onChange={e => handleToggleNotif('emiAlertMail', e.target.checked)}
                      style={{ width: 18, height: 18, accentColor: '#6366F1', cursor: 'pointer' }}
                    />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* EOD Digest Schedule Frequency */}
          <div
            style={{
              padding: 16,
              borderRadius: 10,
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-color)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 12
            }}
          >
            <div>
              <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: 14 }}>
                EOD Digest Delivery Frequency & Time
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Customize when Fintrack compiles and emails your financial statement
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <select
                className="modal-input"
                style={{ width: 130, padding: '8px 10px' }}
                value={notifSettings.eodFrequency || 'DAILY'}
                onChange={e => handleToggleNotif('eodFrequency', e.target.value)}
              >
                <option value="DAILY">Every Day</option>
                <option value="WEEKLY">Weekly</option>
                <option value="MONTHLY">Monthly</option>
              </select>

              <input
                type="time"
                className="modal-input"
                style={{ width: 110, padding: '8px 10px' }}
                value={notifSettings.eodTime || '20:00'}
                onChange={e => handleToggleNotif('eodTime', e.target.value)}
              />
            </div>
          </div>

          {/* Bill & EMI Due Alert Schedule Preferences */}
          <div
            style={{
              padding: 16,
              borderRadius: 10,
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-color)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 12,
              marginTop: 14
            }}
          >
            <div>
              <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: 14 }}>
                Credit Card Bill & Loan EMI Reminder Schedule
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Select how many days in advance to receive payment due alerts & notifications
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <select
                className="modal-input"
                style={{ width: 150, padding: '8px 10px' }}
                value={notifSettings.ccBillAlertDays || '3'}
                onChange={e => handleToggleNotif('ccBillAlertDays', e.target.value)}
              >
                <option value="0">Same Day Alert</option>
                <option value="1">1 Day Before</option>
                <option value="2">2 Days Before</option>
                <option value="3">3 Days Before</option>
                <option value="5">5 Days Before</option>
              </select>

              <input
                type="time"
                className="modal-input"
                style={{ width: 110, padding: '8px 10px' }}
                value={notifSettings.ccBillAlertTime || '09:00'}
                onChange={e => handleToggleNotif('ccBillAlertTime', e.target.value)}
              />
            </div>
          </div>

          </div>
        </div>

        {/* 6. Software Notification Audio Chimes Card */}
        <div className="summary-card" style={{ padding: isMobile ? '16px 14px' : 28 }}>
          {renderSectionHeader('audio_chimes', <Volume2 size={22} />, 'Software Notification Audio Chimes', 'Synthesized audio feedback, tone selection & test chimes', 'rgba(99, 102, 241, 0.15)', '#818CF8')}
          <div style={{ display: (!isMobile || expandedSections.has('audio_chimes')) ? 'block' : 'none' }}>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 16
              }}
            >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 12
              }}
            >
              <div>
                <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Volume2 size={16} style={{ color: '#6366F1' }} />
                  <span>Software Notification Audio Chimes</span>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                  Synthesized audio feedback on transactions, card entries, saves, and alert banners
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <button
                  type="button"
                  onClick={() => playNotificationChime(soundTone, true)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '6px 12px',
                    borderRadius: 6,
                    background: 'rgba(99, 102, 241, 0.15)',
                    color: '#818CF8',
                    border: '1px solid rgba(99, 102, 241, 0.3)',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  <Volume2 size={13} />
                  Test Selected Sound
                </button>

                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, color: 'var(--text-primary)', fontWeight: 600 }}>
                  <input
                    type="checkbox"
                    checked={soundEffects}
                    onChange={e => {
                      const checked = e.target.checked;
                      setSoundEffects(checked);
                      localStorage.setItem('fintrack_notif_sound', checked ? 'true' : 'false');
                      if (checked) playNotificationChime(soundTone, true);
                    }}
                    style={{ width: 18, height: 18, accentColor: '#6366F1', cursor: 'pointer' }}
                  />
                  <span>Enable Sound</span>
                </label>
              </div>
            </div>

            {/* Multiple Sound Tones Selector */}
            <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: 14 }}>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 10, letterSpacing: '0.03em' }}>
                CHOOSE NOTIFICATION TONE ({NOTIFICATION_SOUNDS.length} SYNTHESIZED SOUNDS):
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                {NOTIFICATION_SOUNDS.map(s => {
                  const isSelected = soundTone === s.id;
                  return (
                    <div
                      key={s.id}
                      onClick={() => {
                        setSoundTone(s.id);
                        setActiveSoundTone(s.id);
                        playNotificationChime(s.id, true);
                      }}
                      style={{
                        padding: '10px 14px',
                        borderRadius: 10,
                        background: isSelected ? 'rgba(99, 102, 241, 0.12)' : 'var(--bg-card)',
                        border: isSelected ? '2px solid #6366F1' : '1px solid var(--border-color)',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        transition: 'all 0.15s ease',
                        boxShadow: isSelected ? '0 4px 12px rgba(99, 102, 241, 0.2)' : 'none'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                        <span style={{ fontSize: 13, fontWeight: isSelected ? 700 : 600, color: isSelected ? '#818CF8' : 'var(--text-primary)' }}>
                          {s.name}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSoundTone(s.id);
                            setActiveSoundTone(s.id);
                            playNotificationChime(s.id, true);
                          }}
                          style={{
                            background: isSelected ? '#6366F1' : 'rgba(99, 102, 241, 0.15)',
                            border: 'none',
                            borderRadius: '50%',
                            width: 24,
                            height: 24,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: isSelected ? '#FFF' : '#818CF8',
                            cursor: 'pointer'
                          }}
                          title={`Preview ${s.name}`}
                        >
                          <Volume2 size={12} />
                        </button>
                      </div>
                      <span style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.3 }}>
                        {s.description}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          </div>
        </div>

        {/* 7. Data Management & Export Card */}
        <div className="summary-card" style={{ padding: isMobile ? '16px 14px' : 28 }}>
          {renderSectionHeader('export', <Download size={22} />, 'Data Management & Export', 'Download ledgers in active currency, backup data or reset local preferences', 'rgba(139, 92, 246, 0.15)', '#8B5CF6')}
          <div style={{ display: (!isMobile || expandedSections.has('export')) ? 'block' : 'none' }}>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* Unified Export Format Selector (CSV / JSON checkboxes + Download / Send Mail) */}
            <div style={{
              padding: '16px',
              background: 'var(--bg-secondary)',
              borderRadius: 12,
              border: '1px solid var(--border-color)',
              display: 'flex',
              flexDirection: 'column',
              gap: 14
            }}>
              <div>
                <div style={{ color: 'var(--text-primary)', fontWeight: 700, fontSize: 14 }}>
                  Export Data &amp; Backup
                </div>
                <div style={{ color: 'var(--text-secondary)', fontSize: 12, marginTop: 2 }}>
                  Choose the format(s) you want, then download directly or email them to the Admin account.
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                <label
                  style={{
                    flex: '1 1 200px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '11px 14px',
                    borderRadius: 10,
                    cursor: 'pointer',
                    background: exportIncludeCsv ? 'rgba(99, 102, 241, 0.12)' : 'var(--bg-card)',
                    border: exportIncludeCsv ? '1.5px solid #6366F1' : '1px solid var(--border-color)',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <input
                    type="checkbox"
                    checked={exportIncludeCsv}
                    onChange={e => setExportIncludeCsv(e.target.checked)}
                    style={{ width: 16, height: 16, accentColor: '#6366F1', cursor: 'pointer' }}
                  />
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>CSV File</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Transactions ({currencyCode} &amp; INR)</div>
                  </div>
                </label>

                <label
                  style={{
                    flex: '1 1 200px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '11px 14px',
                    borderRadius: 10,
                    cursor: 'pointer',
                    background: exportIncludeJson ? 'rgba(139, 92, 246, 0.12)' : 'var(--bg-card)',
                    border: exportIncludeJson ? '1.5px solid #8B5CF6' : '1px solid var(--border-color)',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <input
                    type="checkbox"
                    checked={exportIncludeJson}
                    onChange={e => setExportIncludeJson(e.target.checked)}
                    style={{ width: 16, height: 16, accentColor: '#8B5CF6', cursor: 'pointer' }}
                  />
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>JSON Backup</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Full workspace snapshot</div>
                  </div>
                </label>
              </div>

              {(exportIncludeCsv || exportIncludeJson) && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, paddingTop: 2 }}>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={handleDownloadSelectedExports}
                    disabled={exporting || sendingBackupMail}
                    style={{ padding: '9px 18px', fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 7 }}
                  >
                    <Download size={15} />
                    <span>{exporting ? 'Downloading...' : 'Download'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSendSelectedExportsMail}
                    disabled={exporting || sendingBackupMail}
                    style={{
                      padding: '9px 18px',
                      fontSize: 13,
                      fontWeight: 700,
                      borderRadius: 8,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 7,
                      cursor: (exporting || sendingBackupMail) ? 'not-allowed' : 'pointer',
                      background: 'rgba(16, 185, 129, 0.15)',
                      border: '1.5px solid rgba(16, 185, 129, 0.45)',
                      color: '#10B981',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <Mail size={15} />
                    <span>{sendingBackupMail ? 'Sending...' : 'Send Mail'}</span>
                  </button>
                </div>
              )}
            </div>

            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '14px 16px',
              background: 'var(--bg-secondary)',
              borderRadius: 10,
              border: '1px solid var(--border-color)'
            }}>
              <div>
                <div style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: 14 }}>
                  Import Full Workspace (JSON)
                </div>
                <div style={{ color: 'var(--text-secondary)', fontSize: 12, marginTop: 2 }}>
                  Upload a JSON backup from Live to immediately restore all your Cards, Loans, Accounts & Budgets locally
                </div>
              </div>
              <label
                style={{
                  padding: '8px 14px',
                  fontSize: 13,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  cursor: 'pointer',
                  borderRadius: 8,
                  background: 'rgba(59, 130, 246, 0.15)',
                  border: '1px solid #3B82F6',
                  color: '#60A5FA',
                  fontWeight: 700
                }}
              >
                <Upload size={15} />
                <span>Import JSON</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  style={{ display: 'none' }}
                  onChange={handleImportJSON}
                />
              </label>
            </div>


            {exportMessage && (
              <div
                style={{
                  marginTop: 6,
                  padding: '10px 14px',
                  borderRadius: 8,
                  background: 'rgba(16, 185, 129, 0.12)',
                  color: '#10B981',
                  fontSize: 13,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8
                }}
              >
                <CheckCircle size={16} />
                {exportMessage}
              </div>
            )}
          </div>
          </div>
        </div>

        {/* 8. Security & Password Update Card */}
        <div className="summary-card" style={{ padding: isMobile ? '16px 14px' : 28 }}>
          {renderSectionHeader('security', <Lock size={22} />, 'Security & Two-Step Verification', 'Google/Microsoft Authenticator 2FA, Backup Codes, Sessions & Password', 'rgba(245, 158, 11, 0.15)', '#F59E0B')}
          <div style={{ display: (!isMobile || expandedSections.has('security')) ? 'block' : 'none' }}>

          {securityMsg && (
            <div style={{
              padding: '10px 14px',
              borderRadius: 10,
              marginBottom: 14,
              fontSize: 12.5,
              fontWeight: 600,
              background: securityMsg.type === 'success' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
              border: `1px solid ${securityMsg.type === 'success' ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)'}`,
              color: securityMsg.type === 'success' ? '#10B981' : '#EF4444'
            }}>
              {securityMsg.text}
            </div>
          )}

          {/* Security Checkup Strip */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(4, 1fr)',
            gap: 10,
            marginBottom: 18
          }}>
            {[
              { label: 'Email Verified', ok: Boolean(securityStatus.isVerified ?? user?.isVerified) },
              { label: '2-Step Auth (2FA)', ok: securityStatus.twoFactorEnabled },
              { label: 'Backup Codes', ok: securityStatus.backupCodesRemaining > 0 },
              { label: 'Brute-Force Guard', ok: true }
            ].map(chk => (
              <div key={chk.label} style={{
                padding: '10px 12px',
                borderRadius: 10,
                border: `1px solid ${chk.ok ? 'rgba(16, 185, 129, 0.3)' : 'rgba(245, 158, 11, 0.3)'}`,
                background: chk.ok ? 'rgba(16, 185, 129, 0.08)' : 'rgba(245, 158, 11, 0.08)',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 12,
                fontWeight: 700,
                color: chk.ok ? '#10B981' : '#F59E0B'
              }}>
                {chk.ok ? <CheckCircle size={15} /> : <AlertCircle size={15} />}
                <span>{chk.label}</span>
              </div>
            ))}
          </div>

          {/* Google / Microsoft Two-Step Authentication Card */}
          <div style={{
            padding: 18,
            borderRadius: 14,
            border: '1px solid var(--border-color)',
            background: 'var(--bg-secondary)',
            marginBottom: 20
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Shield size={20} color={securityStatus.twoFactorEnabled ? '#10B981' : '#6366F1'} />
                <div>
                  <div style={{ fontSize: 14.5, fontWeight: 800, color: 'var(--text-primary)' }}>
                    Two-Step Authentication (Google / Microsoft Authenticator)
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {securityStatus.twoFactorEnabled
                      ? `Active • ${securityStatus.backupCodesRemaining} single-use backup codes remaining`
                      : 'Protect your login & password recovery with a 6-digit Authenticator code'}
                  </div>
                </div>
              </div>
              <span style={{
                fontSize: 11,
                fontWeight: 800,
                padding: '4px 10px',
                borderRadius: 999,
                background: securityStatus.twoFactorEnabled ? 'rgba(16, 185, 129, 0.16)' : 'rgba(100, 116, 139, 0.16)',
                color: securityStatus.twoFactorEnabled ? '#10B981' : 'var(--text-secondary)'
              }}>
                {securityStatus.twoFactorEnabled ? 'ENABLED' : 'NOT ENABLED'}
              </span>
            </div>

            {!securityStatus.twoFactorEnabled && !twoFaSetupData && (
              <button
                type="button"
                disabled={twoFaLoading}
                onClick={() => void handleStart2faSetup()}
                className="btn-primary"
                style={{ padding: '9px 16px', borderRadius: 10, fontSize: 13, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 8 }}
              >
                <Smartphone size={15} />
                {twoFaLoading ? 'Preparing QR...' : 'Enable Two-Step Authentication'}
              </button>
            )}

            {twoFaSetupData && (
              <div style={{
                marginTop: 12,
                padding: 16,
                borderRadius: 12,
                border: '1px solid rgba(99, 102, 241, 0.35)',
                background: 'rgba(99, 102, 241, 0.06)',
                display: 'grid',
                gridTemplateColumns: isMobile ? '1fr' : '200px 1fr',
                gap: 18,
                alignItems: 'center'
              }}>
                <div style={{ textAlign: 'center', background: '#FFFFFF', padding: 10, borderRadius: 12, justifySelf: 'center' }}>
                  <img src={twoFaSetupData.qrDataUrl} alt="2FA QR Code" style={{ width: 180, height: 180, display: 'block' }} />
                </div>
                <form onSubmit={handleVerifyAndEnable2fa} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                    1. Scan QR code in Google Authenticator or Microsoft Authenticator
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                    Or enter this setup key manually:
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <code style={{
                      padding: '6px 10px',
                      borderRadius: 8,
                      background: 'var(--bg-primary)',
                      border: '1px solid var(--border-color)',
                      fontSize: 12,
                      fontWeight: 700,
                      letterSpacing: '0.08em',
                      wordBreak: 'break-all'
                    }}>
                      {twoFaSetupData.secret}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(twoFaSetupData.secret);
                        setSecurityMsg({ type: 'success', text: 'Setup key copied!' });
                      }}
                      style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-primary)', color: 'var(--text-primary)', fontSize: 11.5, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                    >
                      <Copy size={13} /> Copy
                    </button>
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', marginTop: 4 }}>
                    2. Enter the 6-digit code from your app to activate
                  </div>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      className="modal-input"
                      placeholder="123456"
                      value={twoFaVerifyCode}
                      onChange={e => setTwoFaVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      required
                      style={{ width: 150, letterSpacing: '0.25em', textAlign: 'center', fontWeight: 700, fontSize: 16 }}
                    />
                    <button
                      type="submit"
                      disabled={twoFaLoading || twoFaVerifyCode.length !== 6}
                      className="btn-primary"
                      style={{ padding: '9px 16px', borderRadius: 10, fontSize: 13, fontWeight: 700 }}
                    >
                      {twoFaLoading ? 'Activating...' : 'Verify & Activate'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setTwoFaSetupData(null)}
                      style={{ padding: '9px 12px', borderRadius: 10, border: '1px solid var(--border-color)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 12.5, cursor: 'pointer' }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              </div>
            )}

            {securityStatus.twoFactorEnabled && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 6 }}>
                <button
                  type="button"
                  onClick={() => { setShowRegenCodesBox(!showRegenCodesBox); setShowDisable2faBox(false); }}
                  style={{ padding: '8px 14px', borderRadius: 10, border: '1px solid rgba(99, 102, 241, 0.4)', background: 'rgba(99, 102, 241, 0.12)', color: '#818CF8', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  <Key size={14} /> Regenerate Backup Codes
                </button>
                <button
                  type="button"
                  onClick={() => { setShowDisable2faBox(!showDisable2faBox); setShowRegenCodesBox(false); }}
                  style={{ padding: '8px 14px', borderRadius: 10, border: '1px solid rgba(239, 68, 68, 0.35)', background: 'rgba(239, 68, 68, 0.1)', color: '#EF4444', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}
                >
                  Disable 2FA
                </button>
              </div>
            )}

            {showRegenCodesBox && (
              <form onSubmit={handleRegenerateBackupCodes} style={{ marginTop: 12, padding: 12, borderRadius: 10, border: '1px solid var(--border-color)', display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                <input
                  type="password"
                  className="modal-input"
                  placeholder="Confirm account password"
                  value={regenCodesPassword}
                  onChange={e => setRegenCodesPassword(e.target.value)}
                  required
                  style={{ flex: 1, minWidth: 200 }}
                />
                <button type="submit" disabled={twoFaLoading} className="btn-primary" style={{ padding: '8px 14px', borderRadius: 8, fontSize: 12.5, fontWeight: 700 }}>
                  {twoFaLoading ? 'Generating...' : 'Generate 8 New Codes'}
                </button>
              </form>
            )}

            {showDisable2faBox && (
              <form onSubmit={handleDisable2fa} style={{ marginTop: 12, padding: 12, borderRadius: 10, border: '1px solid rgba(239, 68, 68, 0.35)', display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr auto', gap: 10, alignItems: 'center' }}>
                <input
                  type="password"
                  className="modal-input"
                  placeholder="Account password"
                  value={disable2faPassword}
                  onChange={e => setDisable2faPassword(e.target.value)}
                  required
                />
                <input
                  type="text"
                  className="modal-input"
                  placeholder="6-digit code or Backup code"
                  value={disable2faCode}
                  onChange={e => setDisable2faCode(e.target.value)}
                  required
                />
                <button type="submit" disabled={twoFaLoading} style={{ padding: '9px 14px', borderRadius: 8, border: 'none', background: '#EF4444', color: '#FFF', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
                  {twoFaLoading ? 'Disabling...' : 'Confirm Disable'}
                </button>
              </form>
            )}

            {generatedBackupCodes && generatedBackupCodes.length > 0 && (
              <div style={{
                marginTop: 14,
                padding: 16,
                borderRadius: 12,
                border: '1px solid rgba(16, 185, 129, 0.4)',
                background: 'rgba(16, 185, 129, 0.08)'
              }}>
                <div style={{ fontSize: 13.5, fontWeight: 800, color: '#10B981', marginBottom: 4 }}>
                  Save Your Backup Recovery Codes (Shown Once!)
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 12 }}>
                  Each code works once to sign in if you lose your phone, or to reset your password if you forget it.
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: 8, marginBottom: 12 }}>
                  {generatedBackupCodes.map(c => (
                    <div key={c} style={{
                      padding: '8px 10px',
                      borderRadius: 8,
                      background: 'var(--bg-primary)',
                      border: '1px solid var(--border-color)',
                      fontFamily: 'monospace',
                      fontSize: 13,
                      fontWeight: 800,
                      textAlign: 'center',
                      letterSpacing: '0.08em'
                    }}>
                      {c}
                    </div>
                  ))}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(generatedBackupCodes.join('\n'));
                      setCopiedBackupCodes(true);
                      setTimeout(() => setCopiedBackupCodes(false), 2000);
                    }}
                    style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-primary)', color: 'var(--text-primary)', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                  >
                    {copiedBackupCodes ? <Check size={14} color="#10B981" /> : <Copy size={14} />}
                    {copiedBackupCodes ? 'Copied!' : 'Copy All Codes'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadBackupCodes(generatedBackupCodes)}
                    style={{ padding: '7px 12px', borderRadius: 8, border: 'none', background: '#10B981', color: '#FFF', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                  >
                    <Download size={14} /> Download .txt
                  </button>
                </div>
              </div>
            )}
          </div>

          <form onSubmit={handleChangePassword} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                CURRENT PASSWORD
              </label>
              <input
                type="password"
                className="modal-input"
                value={currentPassword}
                onChange={e => setCurrentPassword(e.target.value)}
                placeholder="••••••••"
                required
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  NEW PASSWORD
                </label>
                <input
                  type="password"
                  className="modal-input"
                  value={newPassword}
                  onChange={e => setNewPassword(e.target.value)}
                  placeholder="Min 8 chars (Aa1@)"
                  required
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  CONFIRM NEW PASSWORD
                </label>
                <input
                  type="password"
                  className="modal-input"
                  value={confirmPassword}
                  onChange={e => setConfirmPassword(e.target.value)}
                  placeholder="Re-type new password"
                  required
                />
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginTop: 6 }}>
              <button
                type="submit"
                className="btn-primary"
                disabled={passChanging}
                style={{ display: 'flex', alignItems: 'center', gap: 8 }}
              >
                <Lock size={16} />
                {passChanging ? 'Updating...' : 'Update Password'}
              </button>

              {passMessage && (
                <span
                  style={{
                    fontSize: 13,
                    color: passMessage.type === 'success' ? '#10B981' : '#EF4444',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6
                  }}
                >
                  {passMessage.type === 'success' ? <CheckCircle size={16} /> : <AlertCircle size={16} />}
                  {passMessage.text}
                </span>
              )}
            </div>
          </form>

          {/* Active Sessions & Recent Security Activity */}
          <div style={{ marginTop: 22, paddingTop: 18, borderTop: '1px solid var(--border-color)' }}>
            {/* Android Biometric App Lock */}
            <div style={{ marginBottom: 14, padding: 14, borderRadius: 12, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--text-primary)' }}>
                  Android Fingerprint &amp; Face App Lock
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  {biometricLockService.isNativeAndroid()
                    ? (biometricAvailable ? 'Require Fingerprint or Face Unlock whenever you open the FinTrack Android app' : 'Biometric lock not configured on this Android device')
                    : 'Available when signed in inside the FinTrack Android App'}
                </div>
              </div>
              {biometricLockService.isNativeAndroid() && biometricAvailable && (
                <button
                  type="button"
                  onClick={() => void handleToggleBiometricLock()}
                  style={{
                    padding: '8px 14px',
                    borderRadius: 10,
                    border: 'none',
                    background: biometricEnabled ? '#10B981' : '#6366F1',
                    color: '#FFF',
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  {biometricEnabled ? 'Enabled (Tap to Disable)' : 'Enable Fingerprint / Face Lock'}
                </button>
              )}
            </div>

            {/* FIDO2 Passkeys & Hardware Security Keys */}
            <div style={{ marginBottom: 18, padding: 14, borderRadius: 12, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)' }}>
              <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 4 }}>
                FIDO2 Passkeys &amp; Hardware Security Keys
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginBottom: 10 }}>
                Sign in passwordlessly using fingerprint, Face ID, Windows Hello, or a YubiKey ({webAuthnService.isSupported() ? 'Supported on this browser' : 'Not supported on this browser'})
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: passkeys.length > 0 ? 10 : 0 }}>
                <input
                  type="text"
                  className="modal-input"
                  placeholder="Device label (e.g., Pixel Fingerprint / YubiKey)"
                  value={newPasskeyName}
                  onChange={e => setNewPasskeyName(e.target.value)}
                  style={{ flex: 1, minWidth: 200 }}
                />
                <button
                  type="button"
                  disabled={twoFaLoading || !webAuthnService.isSupported()}
                  onClick={() => void handleRegisterPasskey()}
                  className="btn-primary"
                  style={{ padding: '8px 14px', borderRadius: 10, fontSize: 12.5, fontWeight: 700 }}
                >
                  Register Passkey / Key
                </button>
              </div>
              {passkeys.map(pk => (
                <div key={pk.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-primary)', marginTop: 6, fontSize: 12 }}>
                  <div>
                    <strong>{pk.deviceName}</strong>
                    <span style={{ color: 'var(--text-secondary)', marginLeft: 8 }}>
                      Added {new Date(pk.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeletePasskey(pk.id)}
                    style={{ background: 'transparent', border: 'none', color: '#EF4444', cursor: 'pointer', fontSize: 12, fontWeight: 700 }}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>

            {activeSessions.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: 8 }}>
                  Active Device Sessions ({activeSessions.length})
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {activeSessions.map(s => (
                    <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', borderRadius: 10, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', fontSize: 12 }}>
                      <div>
                        <strong>{s.deviceName}</strong>
                        <span style={{ color: 'var(--text-secondary)', marginLeft: 8 }}>{s.ipAddress || ''}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRevokeSingleSession(s.id)}
                        style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid rgba(239,68,68,0.35)', background: 'rgba(239,68,68,0.08)', color: '#EF4444', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}
                      >
                        Log Out Device
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--text-primary)' }}>
                  Active Sessions &amp; Recent Security Activity
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  Instantly invalidate all other browser/mobile sessions if you suspect unauthorized access
                </div>
              </div>
              <button
                type="button"
                disabled={revokingSessions}
                onClick={() => void handleRevokeAllSessions()}
                style={{
                  padding: '8px 14px',
                  borderRadius: 10,
                  border: '1px solid rgba(239, 68, 68, 0.35)',
                  background: 'rgba(239, 68, 68, 0.1)',
                  color: '#EF4444',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6
                }}
              >
                <LogOut size={14} />
                {revokingSessions ? 'Signing out...' : 'Sign Out All Other Devices'}
              </button>
            </div>

            {securityStatus.recentActivity.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
                {securityStatus.recentActivity.map(act => {
                  const isAlert = act.action.includes('FAILED') || act.action.includes('COOLDOWN');
                  return (
                    <div key={act.id} style={{
                      padding: '8px 12px',
                      borderRadius: 10,
                      border: '1px solid var(--border-color)',
                      background: 'var(--bg-secondary)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                      fontSize: 11.5
                    }}>
                      <div>
                        <span style={{ fontWeight: 800, color: isAlert ? '#EF4444' : 'var(--text-primary)' }}>{act.action}</span>
                        <span style={{ color: 'var(--text-secondary)', marginLeft: 8 }}>{act.details}</span>
                      </div>
                      <div style={{ color: 'var(--text-secondary)', fontSize: 11, whiteSpace: 'nowrap' }}>
                        {act.ipAddress ? `${act.ipAddress} • ` : ''}
                        {act.createdAt ? new Date(act.createdAt).toLocaleString() : ''}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          </div>
        </div>

        {/* 8. Granular Section Resets Card */}
        <div className="summary-card" style={{ padding: isMobile ? '16px 14px' : 28 }}>
          {renderSectionHeader('reset', <RotateCcw size={22} />, 'Granular Section Resets', 'Reset specific functional modules or wipe your account back to clean initial state', 'rgba(239, 68, 68, 0.15)', '#EF4444')}
          <div style={{ display: (!isMobile || expandedSections.has('reset')) ? 'block' : 'none' }}>

          {resetMsg && (
            <div
              style={{
                marginBottom: 16,
                padding: '10px 14px',
                borderRadius: 8,
                background: resetMsg.type === 'success' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                color: resetMsg.type === 'success' ? '#10B981' : '#EF4444',
                fontSize: 13,
                display: 'flex',
                alignItems: 'center',
                gap: 8
              }}
            >
              {resetMsg.type === 'success' ? <CheckCircle size={16} /> : <AlertCircle size={16} />}
              {resetMsg.text}
            </div>
          )}

          <div className="settings-reset-grid" style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
            {/* 1. Reset Expected Budgets */}
            <div
              style={{
                padding: 16,
                borderRadius: 12,
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between'
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: 'var(--text-primary)', fontSize: 14 }}>
                  <Calendar size={16} style={{ color: '#3B82F6' }} />
                  Expected Budget Targets
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 6, lineHeight: 1.5 }}>
                  Resets all planned monthly income, expense & savings allocations across all years back to blank state.
                </div>
              </div>
              <button
                type="button"
                disabled={resetSectionLoading === 'expected'}
                onClick={() => handleResetSectionData('expected')}
                style={{
                  marginTop: 14,
                  padding: '8px 14px',
                  borderRadius: 8,
                  background: 'rgba(59, 130, 246, 0.12)',
                  color: '#60A5FA',
                  border: '1px solid rgba(59, 130, 246, 0.3)',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6
                }}
              >
                <RotateCcw size={13} />
                {resetSectionLoading === 'expected' ? 'Resetting...' : 'Reset Expected Budgets'}
              </button>
            </div>

            {/* 2. Reset Actual Transactions */}
            <div
              style={{
                padding: 16,
                borderRadius: 12,
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between'
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: 'var(--text-primary)', fontSize: 14 }}>
                  <ArrowRightLeft size={16} style={{ color: '#F59E0B' }} />
                  Actual Transactions Ledger
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 6, lineHeight: 1.5 }}>
                  Wipes all recorded actual income, expense & ledger transactions from your personal FinTrack account.
                </div>
              </div>
              <button
                type="button"
                disabled={resetSectionLoading === 'actual'}
                onClick={() => handleResetSectionData('actual')}
                style={{
                  marginTop: 14,
                  padding: '8px 14px',
                  borderRadius: 8,
                  background: 'rgba(245, 158, 11, 0.12)',
                  color: '#FBBF24',
                  border: '1px solid rgba(245, 158, 11, 0.3)',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6
                }}
              >
                <RotateCcw size={13} />
                {resetSectionLoading === 'actual' ? 'Resetting...' : 'Reset Actual Transactions'}
              </button>
            </div>

            {/* 3. Reset Credit Cards */}
            <div
              style={{
                padding: 16,
                borderRadius: 12,
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between'
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: 'var(--text-primary)', fontSize: 14 }}>
                  <CreditCard size={16} style={{ color: '#A855F7' }} />
                  Credit Cards & Spends
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 6, lineHeight: 1.5 }}>
                  Removes saved credit cards, card statements, credit limits, and credit card spends.
                </div>
              </div>
              <button
                type="button"
                disabled={resetSectionLoading === 'cards'}
                onClick={() => handleResetSectionData('cards')}
                style={{
                  marginTop: 14,
                  padding: '8px 14px',
                  borderRadius: 8,
                  background: 'rgba(168, 85, 247, 0.12)',
                  color: '#C084FC',
                  border: '1px solid rgba(168, 85, 247, 0.3)',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6
                }}
              >
                <RotateCcw size={13} />
                {resetSectionLoading === 'cards' ? 'Resetting...' : 'Reset Credit Cards'}
              </button>
            </div>

            {/* 4. Reset Loans & EMI */}
            <div
              style={{
                padding: 16,
                borderRadius: 12,
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between'
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: 'var(--text-primary)', fontSize: 14 }}>
                  <Clock size={16} style={{ color: '#06B6D4' }} />
                  Loans & EMI Repayments
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 6, lineHeight: 1.5 }}>
                  Deletes all active loans, liability accounts, tenure calculations, and EMI repayment schedules.
                </div>
              </div>
              <button
                type="button"
                disabled={resetSectionLoading === 'loans'}
                onClick={() => handleResetSectionData('loans')}
                style={{
                  marginTop: 14,
                  padding: '8px 14px',
                  borderRadius: 8,
                  background: 'rgba(6, 182, 212, 0.12)',
                  color: '#22D3EE',
                  border: '1px solid rgba(6, 182, 212, 0.3)',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6
                }}
              >
                <RotateCcw size={13} />
                {resetSectionLoading === 'loans' ? 'Resetting...' : 'Reset Loans & EMI'}
              </button>
            </div>

            {/* 5. Reset Categories */}
            <div
              style={{
                padding: 16,
                borderRadius: 12,
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between'
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: 'var(--text-primary)', fontSize: 14 }}>
                  <Sliders size={16} style={{ color: '#F43F5E' }} />
                  Categories & Subcategories
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 6, lineHeight: 1.5 }}>
                  Restores default system categories (Food, Housing, Utilities, etc.) and removes custom categories.
                </div>
              </div>
              <button
                type="button"
                disabled={resetSectionLoading === 'categories'}
                onClick={() => handleResetSectionData('categories')}
                style={{
                  marginTop: 14,
                  padding: '8px 14px',
                  borderRadius: 8,
                  background: 'rgba(244, 63, 94, 0.12)',
                  color: '#FB7185',
                  border: '1px solid rgba(244, 63, 94, 0.3)',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6
                }}
              >
                <RotateCcw size={13} />
                {resetSectionLoading === 'categories' ? 'Resetting...' : 'Reset Categories'}
              </button>
            </div>

            {/* 6. Reset Entire Application (Account Wipe) */}
            <div
              style={{
                padding: 16,
                borderRadius: 12,
                background: 'rgba(239, 68, 68, 0.08)',
                border: '1.5px solid rgba(239, 68, 68, 0.35)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between'
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, color: '#EF4444', fontSize: 14 }}>
                  <Trash2 size={16} />
                  Wipe Entire FinTrack (All Reset)
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 6, lineHeight: 1.5 }}>
                  Full account wipe: deletes all budgets, transactions, cards, loans, custom categories for your account ONLY.
                </div>
              </div>
              <button
                type="button"
                disabled={resetSectionLoading === 'entire_app'}
                onClick={() => handleResetSectionData('entire_app')}
                style={{
                  marginTop: 14,
                  padding: '8px 14px',
                  borderRadius: 8,
                  background: '#DC2626',
                  color: '#FFF',
                  border: 'none',
                  fontSize: 12,
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6
                }}
              >
                <Trash2 size={13} />
                {resetSectionLoading === 'entire_app' ? 'Wiping Account...' : 'Wipe & Reset Entire App'}
              </button>
            </div>
          </div>
          </div>
        </div>
      </div>

      {/* 8.5 SMS Auto-Track (iOS / Android Webhook) */}
      <div className="summary-card" style={{ marginTop: isMobile ? 22 : 26, padding: isMobile ? '16px 14px' : 28, width: '100%', boxSizing: 'border-box' }}>
        {renderSectionHeader(
          'sms_sync',
          <Smartphone size={22} />,
          'SMS Auto-Track (Automatic Transactions)',
          'Automatically log bank/UPI/card SMS into your real transactions with actual date & debit/credit type',
          'rgba(16, 185, 129, 0.15)',
          '#10B981'
        )}
        <div style={{ display: (!isMobile || expandedSections.has('sms_sync')) ? 'block' : 'none' }}>
          <div style={{
            padding: 14,
            borderRadius: 12,
            background: 'rgba(99, 102, 241, 0.08)',
            border: '1px solid rgba(99, 102, 241, 0.25)',
            fontSize: 13,
            lineHeight: 1.55,
            color: 'var(--text-primary)',
            marginBottom: 18
          }}>
            <strong>How FinTrack knows it&apos;s your account without browser login:</strong> Because websites cannot read phone SMS directly, you generate a <strong>personal secret token</strong> below while logged in. Your phone&apos;s automation (iOS Shortcuts or Android SMS Forwarder / MacroDroid) sends incoming payment SMS to your personal Webhook URL with this token — FinTrack matches the token to your user account, extracts the <strong>actual date</strong>, <strong>Debit/Credit</strong> type, <strong>amount</strong>, and <strong>payment mode</strong>, and saves the real transaction automatically.
          </div>

          {smsMsg && (
            <div style={{
              marginBottom: 14,
              padding: '10px 14px',
              borderRadius: 10,
              fontSize: 13,
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              background: smsMsg.type === 'success' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
              border: `1px solid ${smsMsg.type === 'success' ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)'}`,
              color: smsMsg.type === 'success' ? '#10B981' : '#EF4444'
            }}>
              {smsMsg.type === 'success' ? <CheckCircle size={16} /> : <AlertCircle size={16} />}
              <span>{smsMsg.text}</span>
            </div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>Status:</span>
              <span style={{
                fontSize: 12,
                fontWeight: 800,
                padding: '4px 12px',
                borderRadius: 999,
                background: smsEnabled ? 'rgba(16, 185, 129, 0.15)' : 'rgba(100, 116, 139, 0.15)',
                color: smsEnabled ? '#10B981' : 'var(--text-secondary)',
                border: `1px solid ${smsEnabled ? 'rgba(16, 185, 129, 0.35)' : 'var(--border-color)'}`
              }}>
                {smsEnabled ? 'ACTIVE' : 'PAUSED'}
              </span>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <button
                type="button"
                disabled={smsLoading}
                onClick={handleToggleSmsSync}
                style={{
                  padding: '8px 14px',
                  borderRadius: 10,
                  border: '1px solid var(--border-color)',
                  background: 'var(--bg-secondary)',
                  color: 'var(--text-primary)',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                {smsEnabled ? 'Pause Auto-Track' : 'Enable Auto-Track'}
              </button>
              <button
                type="button"
                disabled={smsLoading}
                onClick={handleGenerateSmsToken}
                className="btn-primary"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '8px 14px',
                  borderRadius: 10,
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                <Key size={14} />
                <span>{smsToken ? 'Regenerate Personal Token' : 'Generate Personal Token'}</span>
              </button>
            </div>
          </div>

          {smsToken && (
            <div style={{ display: 'grid', gap: 12, marginBottom: 20 }}>
              <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 10, padding: 12 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6 }}>PERSONAL WEBHOOK URL (POST)</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <code style={{ flex: 1, fontSize: 12, wordBreak: 'break-all', color: 'var(--text-primary)' }}>{smsWebhookUrl}</code>
                  <button
                    type="button"
                    onClick={() => handleCopySmsValue('url', smsWebhookUrl)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 4, padding: '6px 10px', borderRadius: 8,
                      border: '1px solid var(--border-color)', background: 'var(--bg-primary)', color: 'var(--text-primary)',
                      fontSize: 11, fontWeight: 700, cursor: 'pointer', flexShrink: 0
                    }}
                  >
                    {smsCopiedField === 'url' ? <Check size={13} color="#10B981" /> : <Copy size={13} />}
                    <span>{smsCopiedField === 'url' ? 'Copied' : 'Copy URL'}</span>
                  </button>
                </div>
              </div>

              <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 10, padding: 12 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6 }}>YOUR SECRET SMS TOKEN (Header: X-SMS-Token)</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <code style={{ flex: 1, fontSize: 12, wordBreak: 'break-all', color: '#10B981' }}>{smsToken}</code>
                  <button
                    type="button"
                    onClick={() => handleCopySmsValue('token', smsToken)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 4, padding: '6px 10px', borderRadius: 8,
                      border: '1px solid var(--border-color)', background: 'var(--bg-primary)', color: 'var(--text-primary)',
                      fontSize: 11, fontWeight: 700, cursor: 'pointer', flexShrink: 0
                    }}
                  >
                    {smsCopiedField === 'token' ? <Check size={13} color="#10B981" /> : <Copy size={13} />}
                    <span>{smsCopiedField === 'token' ? 'Copied' : 'Copy Token'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Setup Guide Tabs */}
          <div style={{ border: '1px solid var(--border-color)', borderRadius: 12, padding: 14, marginBottom: 18 }}>
            <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
              <button
                type="button"
                onClick={() => setSmsPlatformTab('ios')}
                style={{
                  padding: '6px 14px', borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: 'pointer',
                  border: smsPlatformTab === 'ios' ? '1px solid #6366F1' : '1px solid var(--border-color)',
                  background: smsPlatformTab === 'ios' ? 'rgba(99, 102, 241, 0.15)' : 'var(--bg-secondary)',
                  color: smsPlatformTab === 'ios' ? '#818CF8' : 'var(--text-secondary)'
                }}
              >
                iPhone (iOS Shortcuts)
              </button>
              <button
                type="button"
                onClick={() => setSmsPlatformTab('android')}
                style={{
                  padding: '6px 14px', borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: 'pointer',
                  border: smsPlatformTab === 'android' ? '1px solid #10B981' : '1px solid var(--border-color)',
                  background: smsPlatformTab === 'android' ? 'rgba(16, 185, 129, 0.15)' : 'var(--bg-secondary)',
                  color: smsPlatformTab === 'android' ? '#10B981' : 'var(--text-secondary)'
                }}
              >
                Android (SMS Forwarder / MacroDroid)
              </button>
            </div>

            {smsPlatformTab === 'ios' ? (
              <ol style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, lineHeight: 1.7, color: 'var(--text-secondary)' }}>
                <li>Open the built-in <strong>Shortcuts</strong> app on your iPhone → <strong>Automation</strong> → <strong>+</strong> → <strong>Message</strong>.</li>
                <li>Choose <strong>Message Contains</strong> (e.g., <code>debited</code> or <code>credited</code>, or leave sender filter for your bank) and select <strong>Run Immediately</strong>.</li>
                <li>Add action <strong>Get Contents of URL</strong> → paste your <strong>Personal Webhook URL</strong> above.</li>
                <li>Set Method to <strong>POST</strong>, Request Body to <strong>JSON</strong>, and add key <code>message</code> = <strong>Shortcut Input (Message Content)</strong>.</li>
              </ol>
            ) : (
              <ol style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, lineHeight: 1.7, color: 'var(--text-secondary)' }}>
                <li>Install <strong>SMS Forwarder</strong> or <strong>MacroDroid</strong> on Android.</li>
                <li>Create a rule triggered on <strong>Incoming SMS</strong> containing keywords like <code>debited</code>, <code>credited</code>, <code>UPI</code>, or <code>spent</code>.</li>
                <li>Action: <strong>HTTP POST Request</strong> to your <strong>Personal Webhook URL</strong> above with <code>Content-Type: application/json</code>.</li>
                <li>JSON Body: <code>{`{"message": "{sms_body}", "sender": "{sms_sender}"}`}</code>.</li>
              </ol>
            )}
          </div>

          {/* Live SMS Parser Tester */}
          <div style={{ border: '1px solid var(--border-color)', borderRadius: 12, padding: 14 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 8 }}>
              Test SMS Parser (Preview or Save Real Transaction)
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
              <button
                type="button"
                onClick={() => setSmsSampleText('Rs. 450.00 debited from A/c **1234 on 08-12-2026 via UPI to Swiggy. Ref 634219801.')}
                style={{ fontSize: 11, padding: '4px 10px', borderRadius: 6, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-secondary)', cursor: 'pointer' }}
              >
                Sample UPI Debit
              </button>
              <button
                type="button"
                onClick={() => setSmsSampleText('INR 2,500.00 spent on Credit Card xx4321 at Amazon on 07-Dec-2026.')}
                style={{ fontSize: 11, padding: '4px 10px', borderRadius: 6, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-secondary)', cursor: 'pointer' }}
              >
                Sample Credit Card
              </button>
              <button
                type="button"
                onClick={() => setSmsSampleText('Your A/c XX1234 is credited with Rs. 15,000.00 on 05-12-2026 by Salary Payroll.')}
                style={{ fontSize: 11, padding: '4px 10px', borderRadius: 6, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-secondary)', cursor: 'pointer' }}
              >
                Sample Credit (Income)
              </button>
            </div>
            <textarea
              rows={3}
              value={smsSampleText}
              onChange={(e) => setSmsSampleText(e.target.value)}
              placeholder="Paste any bank, UPI, or credit card SMS here..."
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: 10,
                borderRadius: 8,
                border: '1px solid var(--border-color)',
                background: 'var(--bg-secondary)',
                color: 'var(--text-primary)',
                fontSize: 12.5,
                marginBottom: 10
              }}
            />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <button
                type="button"
                disabled={smsTestLoading}
                onClick={() => handleTestSmsParse(false)}
                style={{
                  padding: '8px 14px', borderRadius: 8, border: '1px solid var(--border-color)',
                  background: 'var(--bg-secondary)', color: 'var(--text-primary)', fontSize: 12, fontWeight: 700, cursor: 'pointer'
                }}
              >
                {smsTestLoading ? 'Parsing...' : 'Preview Parse'}
              </button>
              <button
                type="button"
                disabled={smsTestLoading}
                onClick={() => handleTestSmsParse(true)}
                className="btn-primary"
                style={{
                  padding: '8px 14px', borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: 'pointer'
                }}
              >
                {smsTestLoading ? 'Saving...' : 'Test & Save to Real Transactions'}
              </button>
            </div>

            {smsTestResult?.parsed && (
              <div style={{
                marginTop: 12,
                padding: 12,
                borderRadius: 10,
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                fontSize: 12
              }}>
                {smsTestResult.parsed.validTransaction ? (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
                    <div><span style={{ color: 'var(--text-secondary)' }}>SMS Type:</span> <strong>{smsTestResult.parsed.smsType}</strong></div>
                    <div><span style={{ color: 'var(--text-secondary)' }}>Tx Type:</span> <strong style={{ color: smsTestResult.parsed.type === 'income' ? '#10B981' : '#EF4444' }}>{smsTestResult.parsed.type?.toUpperCase()}</strong></div>
                    <div><span style={{ color: 'var(--text-secondary)' }}>Amount:</span> <strong>{currencyService.format(smsTestResult.parsed.amount)}</strong></div>
                    <div><span style={{ color: 'var(--text-secondary)' }}>Actual Date:</span> <strong>{smsTestResult.parsed.date}</strong></div>
                    <div><span style={{ color: 'var(--text-secondary)' }}>Mode:</span> <strong>{smsTestResult.parsed.paymentMode}</strong></div>
                    <div><span style={{ color: 'var(--text-secondary)' }}>Category:</span> <strong>{smsTestResult.parsed.category}</strong></div>
                    {smsTestResult.parsed.card && (
                      <div><span style={{ color: 'var(--text-secondary)' }}>Card:</span> <strong>{smsTestResult.parsed.card}</strong></div>
                    )}
                    <div style={{ gridColumn: '1 / -1' }}><span style={{ color: 'var(--text-secondary)' }}>Description:</span> <strong>{smsTestResult.parsed.description}</strong></div>
                  </div>
                ) : (
                  <div style={{ color: '#F59E0B', fontWeight: 600 }}>
                    Ignored: {smsTestResult.parsed.ignoreReason}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 9. Subscription & Upgrade Packages */}
      <div className="summary-card" style={{ marginTop: isMobile ? 22 : 26, padding: isMobile ? '16px 14px' : 28, width: '100%', boxSizing: 'border-box' }}>
        {renderSectionHeader('subscription', <Shield size={22} />, 'Subscription & Upgrade Packages', 'View available plans & feature entitlements', 'rgba(99, 102, 241, 0.15)', '#6366F1')}
        <div style={{ display: (!isMobile || expandedSections.has('subscription')) ? 'block' : 'none' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 16, marginBottom: 20 }}>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Current Active Tier:</span>
              <span style={{ fontSize: 12, fontWeight: 800, padding: '4px 12px', borderRadius: 999, background: 'rgba(16, 185, 129, 0.15)', color: '#10B981', border: '1px solid rgba(16, 185, 129, 0.3)' }}>
                {(user?.subscriptionTier || 'FREE').toUpperCase()}
              </span>
            </div>
          </div>

          {reqMsg && (
            <div
              style={{
                marginBottom: 20,
                padding: '12px 16px',
                borderRadius: 10,
                background: reqMsg.type === 'success' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                color: reqMsg.type === 'success' ? '#10B981' : '#EF4444',
                fontSize: 13,
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                border: reqMsg.type === 'success' ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid rgba(239, 68, 68, 0.3)'
              }}
            >
              {reqMsg.type === 'success' ? <CheckCircle size={18} /> : <AlertCircle size={18} />}
              {reqMsg.text}
            </div>
          )}

          {/* Dynamic Plans Grid */}
          <div className="subscription-plans-grid">
            {plansLoading && plans.length === 0 && (
              <div style={{ gridColumn: '1 / -1', padding: '12px 0', color: 'var(--text-secondary)', fontSize: 13 }}>
                Syncing latest subscription packages from server...
              </div>
            )}
            {(() => {
              const displayPlans = plans.length > 0 ? plans : [
                {
                  id: 1,
                  planCode: 'FREE',
                  planName: 'Free Starter',
                  price: 0,
                  currency: 'INR',
                  billingPeriod: 'MONTHLY',
                  maxCreditCards: 1,
                  canAccessDashboard: true,
                  canAccessReports: false,
                  canAccessLoans: false,
                  canAccessBudget: true,
                  canExportData: false,
                  canUseEodDigest: false,
                  description: 'Basic personal finance tracking with up to 1 credit card.',
                  isActive: true
                },
                {
                  id: 2,
                  planCode: 'PRO',
                  planName: 'Pro Tier',
                  price: 89,
                  currency: 'INR',
                  billingPeriod: 'MONTHLY',
                  maxCreditCards: 7,
                  canAccessDashboard: true,
                  canAccessReports: false,
                  canAccessLoans: true,
                  canAccessBudget: true,
                  canExportData: true,
                  canUseEodDigest: false,
                  description: 'Full financial intelligence with 7 cards, loans tracker, budget planner & exports.',
                  isActive: true
                },
                {
                  id: 3,
                  planCode: 'ENTERPRISE',
                  planName: 'Enterprise / Family',
                  price: 99,
                  currency: 'INR',
                  billingPeriod: 'MONTHLY',
                  maxCreditCards: 99,
                  canAccessDashboard: true,
                  canAccessReports: true,
                  canAccessLoans: true,
                  canAccessBudget: true,
                  canExportData: true,
                  canUseEodDigest: true,
                  description: 'Unlimited credit cards, complete reporting, exports & priority controls.',
                  isActive: true
                }
              ];

              const currentTier = (user?.subscriptionTier || 'FREE').toUpperCase();
              const tierRankMap: Record<string, number> = { FREE: 1, PRO: 2, ENTERPRISE: 3 };
              const currentRank = tierRankMap[currentTier] || 1;

              return displayPlans.map(p => {
                const planCode = p.planCode.toUpperCase();
                const planRank = tierRankMap[planCode] || (p.price > 0 ? (p.price > 100 ? 3 : 2) : 1);
                const isCurrentPlan = currentTier === planCode;
                const isUpgrade = planRank > currentRank;
                const isDowngrade = planRank < currentRank;

                const isPendingThisPlan = myPendingRequests.some(r =>
                  r.includes(planCode) ||
                  (planCode === 'PRO' && r.includes('PRO')) ||
                  (planCode === 'ENTERPRISE' && r.includes('ENTERPRISE')) ||
                  r.includes('PLAN_UPGRADE') ||
                  r.includes('SUBSCRIPTION')
                );

                const isEnterprise = planCode === 'ENTERPRISE';
                const isPro = planCode === 'PRO';

                return (
                  <div
                    key={p.id}
                    style={{
                      background: 'var(--bg-secondary)',
                      border: isCurrentPlan
                        ? '2px solid #10B981'
                        : isEnterprise
                        ? '1px solid rgba(139, 92, 246, 0.45)'
                        : isPro
                        ? '1px solid rgba(99, 102, 241, 0.4)'
                        : '1px solid var(--border-color)',
                      borderRadius: 18,
                      padding: 24,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      boxShadow: isCurrentPlan ? '0 0 16px rgba(16, 185, 129, 0.15)' : 'none',
                      position: 'relative'
                    }}
                  >
                    <div>
                      {/* Card Header */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14 }}>
                        <div>
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 800,
                              letterSpacing: '0.05em',
                              padding: '4px 10px',
                              borderRadius: 6,
                              background: isEnterprise ? 'rgba(139, 92, 246, 0.18)' : isPro ? 'rgba(99, 102, 241, 0.18)' : 'rgba(100, 116, 139, 0.15)',
                              color: isEnterprise ? '#A78BFA' : isPro ? '#818CF8' : 'var(--text-secondary)',
                              border: `1px solid ${isEnterprise ? 'rgba(139, 92, 246, 0.35)' : isPro ? 'rgba(99, 102, 241, 0.35)' : 'var(--border-color)'}`
                            }}
                          >
                            {p.planCode}
                          </span>
                          <h3 style={{ fontSize: 18, fontWeight: 800, color: 'var(--text-primary)', margin: '10px 0 2px' }}>
                            {p.planName}
                          </h3>
                        </div>

                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontSize: 20, fontWeight: 900, color: 'var(--text-primary)' }}>
                            {p.price > 0 ? `₹ ${p.price}` : 'Free'}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                            {p.price > 0 ? `/${p.billingPeriod.toLowerCase()}` : 'Forever'}
                          </div>
                        </div>
                      </div>

                      <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 16, minHeight: 34, lineHeight: 1.45 }}>
                        {p.description || 'Pre-configured subscription tier.'}
                      </p>

                      {/* Quota Highlights */}
                      <div
                        style={{
                          background: 'rgba(255,255,255,0.03)',
                          border: '1px solid var(--border-color)',
                          borderRadius: 10,
                          padding: '10px 12px',
                          marginBottom: 16,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between'
                        }}
                      >
                        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>Credit Card Allowance:</span>
                        <span style={{ fontSize: 12, fontWeight: 800, color: '#38BDF8' }}>
                          {p.maxCreditCards >= 90 ? 'Unlimited Cards' : `Up to ${p.maxCreditCards} Cards`}
                        </span>
                      </div>

                      {/* Dynamic Benefits Checklist from Database */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 20, fontSize: 12 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: p.canAccessDashboard ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                          <span style={{ color: p.canAccessDashboard ? '#10B981' : '#EF4444', fontWeight: 800 }}>{p.canAccessDashboard ? '✓' : '✕'}</span>
                          <span>Complete Financial Dashboard Access</span>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: p.canAccessReports ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                          <span style={{ color: p.canAccessReports ? '#10B981' : '#EF4444', fontWeight: 800 }}>{p.canAccessReports ? '✓' : '✕'}</span>
                          <span>Financial Reports & Statement Exports</span>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: p.canAccessLoans ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                          <span style={{ color: p.canAccessLoans ? '#10B981' : '#EF4444', fontWeight: 800 }}>{p.canAccessLoans ? '✓' : '✕'}</span>
                          <span>Loans & EMI Debt Amortization Tracker</span>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: p.canAccessBudget ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                          <span style={{ color: p.canAccessBudget ? '#10B981' : '#EF4444', fontWeight: 800 }}>{p.canAccessBudget ? '✓' : '✕'}</span>
                          <span>Annual Budget & Expense Planning</span>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: p.canExportData ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                          <span style={{ color: p.canExportData ? '#10B981' : '#EF4444', fontWeight: 800 }}>{p.canExportData ? '✓' : '✕'}</span>
                          <span>CSV & Excel Financial Data Exports</span>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: p.canUseEodDigest ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                          <span style={{ color: p.canUseEodDigest ? '#10B981' : '#EF4444', fontWeight: 800 }}>{p.canUseEodDigest ? '✓' : '✕'}</span>
                          <span>Automated EOD Digest & Statement Emails</span>
                        </div>
                      </div>
                    </div>

                    {/* Action / Status Button */}
                    <div style={{ marginTop: 8 }}>
                      {isCurrentPlan ? (
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 6,
                            padding: '12px 16px',
                            borderRadius: 10,
                            background: 'rgba(16, 185, 129, 0.15)',
                            border: '1px solid rgba(16, 185, 129, 0.35)',
                            color: '#10B981',
                            fontWeight: 700,
                            fontSize: 13
                          }}
                        >
                          <CheckCircle size={16} /> Current Active Plan
                        </div>
                      ) : isDowngrade ? (
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            padding: '12px 16px',
                            borderRadius: 10,
                            background: 'rgba(100, 116, 139, 0.08)',
                            border: '1px solid var(--border-color)',
                            color: 'var(--text-secondary)',
                            fontWeight: 600,
                            fontSize: 12
                          }}
                        >
                          Included in Current Plan
                        </div>
                      ) : isUpgrade ? (
                        isPendingThisPlan ? (
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: 6,
                              padding: '12px 16px',
                              borderRadius: 10,
                              background: 'rgba(245, 158, 11, 0.12)',
                              border: '1px solid rgba(245, 158, 11, 0.35)',
                              color: '#F59E0B',
                              fontWeight: 700,
                              fontSize: 13,
                              textAlign: 'center'
                            }}
                          >
                            <Clock size={16} /> Upgrade request has been sent, approval is pending
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={requestingPlanCode === p.planCode}
                            onClick={() => handleRequestPlanUpgrade(p)}
                            className="btn-primary"
                            style={{
                              width: '100%',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: 8,
                              padding: '12px 16px',
                              borderRadius: 10,
                              fontWeight: 700,
                              fontSize: 13,
                              background: isEnterprise
                                ? 'linear-gradient(135deg, #8B5CF6 0%, #6366F1 100%)'
                                : 'linear-gradient(135deg, #6366F1 0%, #3B82F6 100%)',
                              border: 'none',
                              cursor: requestingPlanCode === p.planCode ? 'not-allowed' : 'pointer',
                              boxShadow: '0 4px 14px rgba(99, 102, 241, 0.3)'
                            }}
                          >
                            <Send size={15} />
                            {requestingPlanCode === p.planCode ? 'Submitting Request...' : `Request Upgrade to ${p.planName}`}
                          </button>
                        )
                      ) : null}
                    </div>
                  </div>
                );
              });
            })()}
          </div>
        </div>
        </div>

        {/* AI Voice & Custom Voice Cloning Card */}
        <div className="summary-card" style={{ padding: 28, marginTop: 28 }}>
          {renderSectionHeader('ai_voice', <Mic size={22} />, 'FinTrack AI Voice & Cloning', 'Choose fluent Gemini voices or record & clone your own voice', 'rgba(99, 102, 241, 0.15)', '#6366F1')}
          <div style={{ display: (!isMobile || expandedSections.has('ai_voice')) ? 'block' : 'none', marginTop: 18 }}>
            {voiceStatusMsg && (
              <div style={{
                padding: '10px 14px',
                borderRadius: 10,
                marginBottom: 14,
                fontSize: 12.5,
                fontWeight: 600,
                background: voiceStatusMsg.type === 'success' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                border: `1px solid ${voiceStatusMsg.type === 'success' ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)'}`,
                color: voiceStatusMsg.type === 'success' ? '#10B981' : '#EF4444'
              }}>
                {voiceStatusMsg.text}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                Select Active FinTrack AI Voice
              </div>
              <button
                type="button"
                disabled={previewingVoice}
                onClick={() => {
                  setPreviewingVoice(true);
                  void aiVoiceService.speak(VOICE_PREVIEW_TEXT, {
                    voice: selectedAiVoice,
                    email: user?.email,
                    onEnd: () => setPreviewingVoice(false)
                  });
                }}
                style={{
                  padding: '6px 12px',
                  borderRadius: 8,
                  border: '1px solid rgba(99, 102, 241, 0.4)',
                  background: 'rgba(99, 102, 241, 0.14)',
                  color: '#6366F1',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6
                }}
              >
                <Volume2 size={14} />
                {previewingVoice ? 'Playing...' : 'Preview Selected Voice'}
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 10, marginBottom: 20 }}>
              {GEMINI_PRESET_VOICES.map(v => {
                const active = selectedAiVoice === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onMouseEnter={() => aiVoiceService.preloadPreview(v.id)}
                    onClick={() => {
                      setSelectedAiVoice(v.id);
                      aiVoiceService.setSelectedVoice(v.id, user?.email);
                      aiVoiceService.preloadPreview(v.id);
                    }}
                    style={{
                      textAlign: 'left',
                      padding: '10px 12px',
                      borderRadius: 12,
                      border: active ? '1.5px solid #6366F1' : '1px solid var(--border-color)',
                      background: active ? 'rgba(99, 102, 241, 0.12)' : 'var(--bg-secondary)',
                      cursor: 'pointer'
                    }}
                  >
                    <div style={{ fontSize: 13, fontWeight: 700, color: active ? '#6366F1' : 'var(--text-primary)' }}>{v.label}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>{v.description}</div>
                  </button>
                );
              })}

              {customAiVoices.map(cv => {
                const active = cv.geminiVoiceId && selectedAiVoice === cv.geminiVoiceId;
                return (
                  <div
                    key={cv.id}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 12,
                      border: active ? '1.5px solid #10B981' : '1px solid var(--border-color)',
                      background: active ? 'rgba(16, 185, 129, 0.12)' : 'var(--bg-secondary)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (cv.geminiVoiceId) {
                          setSelectedAiVoice(cv.geminiVoiceId);
                          aiVoiceService.setSelectedVoice(cv.geminiVoiceId, user?.email);
                        }
                      }}
                      style={{ background: 'transparent', border: 'none', textAlign: 'left', cursor: 'pointer', padding: 0, flex: 1 }}
                    >
                      <div style={{ fontSize: 13, fontWeight: 700, color: active ? '#10B981' : 'var(--text-primary)' }}>
                        {cv.displayName} (Cloned)
                      </div>
                      <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                        {new Date(cv.createdAt).toLocaleDateString()}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void aiVoiceService.deleteCustomVoice(cv.id, user?.email).then(() => {
                          setCustomAiVoices(aiVoiceService.getCustomVoices(user?.email));
                          setSelectedAiVoice(aiVoiceService.getSelectedVoice(user?.email));
                        });
                      }}
                      style={{ background: 'transparent', border: 'none', color: '#EF4444', cursor: 'pointer', padding: 4 }}
                      title="Delete voice"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Record & Clone New Custom Voice */}
            <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 14, padding: 16 }}>
              <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 6 }}>
                Record &amp; Clone Your Own Voice (Multiple Voices Supported)
              </div>
              <p style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '0 0 12px', lineHeight: 1.5 }}>
                Record a 10–30 second natural speech sample and the required consent sentence below. Requires a Paid Tier Gemini API key.
              </p>

              <div style={{ marginBottom: 12 }}>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 4 }}>
                  Voice Name
                </label>
                <input
                  type="text"
                  value={voiceDisplayName}
                  onChange={e => setVoiceDisplayName(e.target.value)}
                  placeholder="e.g. My Tamil Voice"
                  style={{ width: '100%', maxWidth: 320, padding: '8px 12px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)', fontSize: 13 }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 12, marginBottom: 14 }}>
                <div style={{ padding: 12, borderRadius: 10, border: '1px solid var(--border-color)', background: 'var(--bg-card)' }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>
                    1. Speech Sample (10–30s)
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', fontStyle: 'italic', marginBottom: 8 }}>
                    Read naturally: &ldquo;Hello FinTrack, today I am reviewing my monthly budget, credit card bills, and upcoming savings goals.&rdquo;
                  </div>
                  <button
                    type="button"
                    onClick={() => recordingTarget === 'sample' ? stopVoiceRecording() : void startVoiceRecording('sample')}
                    style={{
                      padding: '7px 12px',
                      borderRadius: 8,
                      border: 'none',
                      background: recordingTarget === 'sample' ? '#EF4444' : '#6366F1',
                      color: '#FFF',
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6
                    }}
                  >
                    {recordingTarget === 'sample' ? <><Square size={12} fill="currentColor" /> Stop Recording</> : <><Mic size={13} /> {sampleBlob ? 'Re-record Sample ✓' : 'Record Sample'}</>}
                  </button>
                </div>

                <div style={{ padding: 12, borderRadius: 10, border: '1px solid var(--border-color)', background: 'var(--bg-card)' }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>
                    2. Consent Statement
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', fontStyle: 'italic', marginBottom: 8 }}>
                    Read aloud: &ldquo;I am the owner of this voice and I consent to Google using this voice to create a synthetic voice model.&rdquo;
                  </div>
                  <button
                    type="button"
                    onClick={() => recordingTarget === 'consent' ? stopVoiceRecording() : void startVoiceRecording('consent')}
                    style={{
                      padding: '7px 12px',
                      borderRadius: 8,
                      border: 'none',
                      background: recordingTarget === 'consent' ? '#EF4444' : '#6366F1',
                      color: '#FFF',
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6
                    }}
                  >
                    {recordingTarget === 'consent' ? <><Square size={12} fill="currentColor" /> Stop Recording</> : <><Mic size={13} /> {consentBlob ? 'Re-record Consent ✓' : 'Record Consent'}</>}
                  </button>
                </div>
              </div>

              <button
                type="button"
                disabled={cloningVoice || !sampleBlob || !consentBlob}
                onClick={() => void handleSaveClonedVoice()}
                className="btn-primary"
                style={{
                  padding: '9px 18px',
                  borderRadius: 10,
                  fontSize: 13,
                  fontWeight: 700,
                  opacity: (!sampleBlob || !consentBlob) ? 0.55 : 1,
                  cursor: (!sampleBlob || !consentBlob || cloningVoice) ? 'not-allowed' : 'pointer'
                }}
              >
                {cloningVoice ? 'Creating Cloned Voice...' : 'Save & Clone Voice'}
              </button>
            </div>
          </div>
        </div>

        {/* Email Auto-Sync Card (External IMAP Reader) */}
        <div className="summary-card" style={{ padding: 28, marginTop: 28 }}>
          {renderSectionHeader('email_sync', <Mail size={22} />, 'Email Auto-Sync (Credit Card Alerts)', 'Automatically read Axis, OneCard & IDFC spend emails from your mailbox folders', 'rgba(6, 182, 212, 0.15)', '#06B6D4')}
          <div style={{ display: (!isMobile || expandedSections.has('email_sync')) ? 'block' : 'none', marginTop: 18 }}>
            {emailSyncMsg && (
              <div style={{
                padding: '10px 14px',
                borderRadius: 10,
                marginBottom: 14,
                fontSize: 12.5,
                fontWeight: 600,
                background: emailSyncMsg.type === 'success' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                border: `1px solid ${emailSyncMsg.type === 'success' ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)'}`,
                color: emailSyncMsg.type === 'success' ? '#10B981' : '#EF4444'
              }}>
                {emailSyncMsg.text}
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, padding: '12px 14px', borderRadius: 12, background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>Enable Background Auto-Sync (Every 5 mins)</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  {emailSyncCfg.lastSyncStatus ? `Last status: ${emailSyncCfg.lastSyncStatus}` : 'Records card alerts under Expense → Loan & Emi → Card Subcategory (Auto Read)'}
                </div>
              </div>
              <input
                type="checkbox"
                checked={emailSyncCfg.enabled}
                onChange={e => setEmailSyncCfg(prev => ({ ...prev, enabled: e.target.checked }))}
                style={{ width: 18, height: 18, cursor: 'pointer' }}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, marginBottom: 14 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 4 }}>
                  External Email ID
                </label>
                <input
                  type="email"
                  value={emailSyncCfg.emailAddress}
                  onChange={e => setEmailSyncCfg(prev => ({ ...prev, emailAddress: e.target.value }))}
                  placeholder="your-alerts@gmail.com"
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)', fontSize: 13 }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 4 }}>
                  IMAP App Password {emailSyncCfg.hasPassword ? '(Saved ✓ — leave blank to keep)' : ''}
                </label>
                <input
                  type="password"
                  value={emailAppPassword}
                  onChange={e => setEmailAppPassword(e.target.value)}
                  placeholder={emailSyncCfg.hasPassword ? '••••••••••••' : '16-character App Password'}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)', fontSize: 13 }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 4 }}>
                  IMAP Host
                </label>
                <input
                  type="text"
                  value={emailSyncCfg.imapHost}
                  onChange={e => setEmailSyncCfg(prev => ({ ...prev, imapHost: e.target.value }))}
                  placeholder="imap.gmail.com"
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)', fontSize: 13 }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 4 }}>
                  Folders to Scan (comma-separated)
                </label>
                <input
                  type="text"
                  value={emailSyncCfg.foldersCsv}
                  onChange={e => setEmailSyncCfg(prev => ({ ...prev, foldersCsv: e.target.value }))}
                  placeholder="INBOX, Axis, OneCard, IDFC"
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)', fontSize: 13 }}
                />
              </div>
            </div>

            {availableMailFolders.length > 0 && (
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  Click folders to add/remove:
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {availableMailFolders.map(folder => {
                    const currentList = emailSyncCfg.foldersCsv.split(',').map(s => s.trim()).filter(Boolean);
                    const selected = currentList.includes(folder);
                    return (
                      <button
                        key={folder}
                        type="button"
                        onClick={() => {
                          const next = selected ? currentList.filter(f => f !== folder) : [...currentList, folder];
                          setEmailSyncCfg(prev => ({ ...prev, foldersCsv: next.join(', ') || 'INBOX' }));
                        }}
                        style={{
                          padding: '4px 9px',
                          borderRadius: 999,
                          fontSize: 11,
                          fontWeight: 700,
                          border: `1px solid ${selected ? '#06B6D4' : 'var(--border-color)'}`,
                          background: selected ? 'rgba(6, 182, 212, 0.16)' : 'var(--bg-secondary)',
                          color: selected ? '#06B6D4' : 'var(--text-secondary)',
                          cursor: 'pointer'
                        }}
                      >
                        {folder}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <button
                type="button"
                disabled={savingEmailSync}
                onClick={() => void handleSaveEmailSyncConfig()}
                className="btn-primary"
                style={{ padding: '9px 16px', borderRadius: 10, fontSize: 13, fontWeight: 700 }}
              >
                {savingEmailSync ? 'Saving...' : 'Save Mail Settings'}
              </button>
              <button
                type="button"
                disabled={loadingFolders}
                onClick={() => void handleFetchMailFolders()}
                style={{ padding: '9px 14px', borderRadius: 10, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-primary)', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}
              >
                {loadingFolders ? 'Loading Folders...' : 'Fetch Mailbox Folders'}
              </button>
              <button
                type="button"
                disabled={syncingEmailNow}
                onClick={() => void handleSyncEmailNow()}
                style={{ padding: '9px 16px', borderRadius: 10, border: 'none', background: '#06B6D4', color: '#FFF', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}
              >
                {syncingEmailNow ? 'Syncing...' : 'Sync Emails Now'}
              </button>
            </div>
          </div>
        </div>

        {/* FinTrack Android App Download Card */}
        <div className="summary-card" style={{ padding: 28, marginTop: 28 }}>
          {renderSectionHeader('mobile_app', <Smartphone size={22} />, 'FinTrack Android Application', 'Download and install the official FinTrack Android app directly on your phone', 'rgba(16, 185, 129, 0.15)', '#10B981')}
          <div style={{ display: (!isMobile || expandedSections.has('mobile_app')) ? 'block' : 'none', marginTop: 18 }}>
            <div style={{
              padding: 18,
              borderRadius: 14,
              border: '1px solid rgba(16, 185, 129, 0.35)',
              background: 'rgba(16, 185, 129, 0.08)',
              display: 'flex',
              flexDirection: 'column',
              gap: 14
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--text-primary)' }}>
                    FinTrack Mobile (Android APK)
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 3 }}>
                    Package: <code>com.fintrack.personalfinance</code> • Size: ~6.6 MB • HTTPS-Only &amp; 2FA Secured
                  </div>
                </div>
                <a
                  href="https://github.com/Badhri29/Fintrack/releases/latest/download/FinTrack.apk"
                  target="_blank"
                  rel="noopener noreferrer"
                  download="FinTrack.apk"
                  className="btn-primary"
                  style={{
                    padding: '11px 18px',
                    borderRadius: 12,
                    fontSize: 13.5,
                    fontWeight: 800,
                    textDecoration: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    background: 'linear-gradient(135deg, #10B981 0%, #059669 100%)',
                    color: '#FFFFFF',
                    boxShadow: '0 4px 14px rgba(16, 185, 129, 0.35)'
                  }}
                >
                  <Download size={16} />
                  Download Android App (.apk)
                </a>
              </div>

              <div style={{
                padding: 12,
                borderRadius: 10,
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                fontSize: 12,
                color: 'var(--text-secondary)',
                lineHeight: 1.6
              }}>
                <strong style={{ color: 'var(--text-primary)' }}>How to install on Android:</strong><br />
                1. Open this website on your Android phone and tap <strong>Download Android App (.apk)</strong>.<br />
                2. Open the downloaded <strong>FinTrack.apk</strong> file and allow <em>Install unknown apps</em> if prompted.<br />
                3. Sign in with your existing FinTrack account — all your cards, loans, 2FA, and data sync automatically!
              </div>
            </div>
          </div>
        </div>

        {/* Legal, Privacy Policy & Terms Card */}
        <div className="summary-card" style={{ padding: 28, marginTop: 28 }}>
          {renderSectionHeader('legal', <Shield size={22} />, 'Privacy Policy, Terms & Compliance', 'India DPDP Act 2023, IT Act / CERT-In & Google Play Data Safety', 'rgba(100, 116, 139, 0.16)', '#94A3B8')}
          <div style={{ display: (!isMobile || expandedSections.has('legal')) ? 'block' : 'none', marginTop: 18 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
              <button
                type="button"
                onClick={() => setLegalModal({ open: true, tab: 'privacy' })}
                className="btn-primary"
                style={{ padding: '9px 16px', borderRadius: 10, fontSize: 13, fontWeight: 700 }}
              >
                Read Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => setLegalModal({ open: true, tab: 'terms' })}
                style={{ padding: '9px 16px', borderRadius: 10, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-primary)', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}
              >
                Read Terms &amp; Conditions
              </button>
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              • <strong>Public URLs for Play Console:</strong> <code>/privacy-policy.html</code> &amp; <code>/terms.html</code><br />
              • <strong>Grievance &amp; Privacy Contact:</strong> <code>fintracktool@gmail.com</code><br />
              • <strong>Regulatory Notice:</strong> FinTrack is a personal expense &amp; net-worth tracking tool (not an RBI-licensed bank/NBFC or SEBI investment adviser).
            </div>
          </div>
        </div>
      </div>
      </div>
      <LegalModal
        isOpen={legalModal.open}
        initialTab={legalModal.tab}
        onClose={() => setLegalModal(prev => ({ ...prev, open: false }))}
      />
    </main>
  );
};
