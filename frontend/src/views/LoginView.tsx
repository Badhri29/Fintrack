import React, { useState, useEffect } from 'react';
import {
  Wallet,
  Mail,
  Lock,
  User as UserIcon,
  ShieldCheck,
  AlertCircle,
  Clock,
  Sparkles,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Sun,
  Moon
} from 'lucide-react';
import { useAuth, type User, type LockInfo } from '../context/AuthContext';
import { webAuthnService } from '../services/webAuthnService';
import { LegalModal } from '../components/LegalModal';
import { useTheme } from '../context/ThemeContext';
import { AccountLockedScreen } from '../components/AccountLockedScreen';

interface LoginViewProps {
  onLoginSuccess: () => void;
}

type AuthMode = 'signin' | 'register';
type TabType = 'user' | 'admin';

export const LoginView: React.FC<LoginViewProps> = ({ onLoginSuccess }) => {
  const { effectiveTheme, setTheme } = useTheme();
  const isLight = effectiveTheme === 'light';
  const {
    login,
    completeExternalLogin,
    verifyTwoFactorLogin,
    resetPasswordWithBackup,
    logout,
    sendRegistrationOtp,
    verifyRegistrationOtp,
    verifyExistingAccount,
    resendOtp,
    loginDemo,
    maintenanceInfo
  } = useAuth();

  // Active tab: 'user' or 'admin'
  const [activeTab, setActiveTab] = useState<TabType>('user');

  // Mode states (for user login: signin or register)
  const [authMode, setAuthMode] = useState<AuthMode>('signin');

  // Input states (empty by default, clear watermark placeholders)
  const [name, setName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [adminEmail, setAdminEmail] = useState<string>('');
  const [adminPassword, setAdminPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [otp, setOtp] = useState<string>('');

  // Step states for registration OTP, 2FA challenge, and backup-code password reset
  const [step, setStep] = useState<'form' | 'otp_register' | 'otp_existing' | '2fa_challenge' | 'forgot_backup'>('form');
  const [twoFactorToken, setTwoFactorToken] = useState<string>('');
  const [twoFactorEmail, setTwoFactorEmail] = useState<string>('');
  const [twoFactorMode, setTwoFactorMode] = useState<'totp' | 'backup'>('totp');
  const [totpCode, setTotpCode] = useState<string>('');
  const [backupCodeInput, setBackupCodeInput] = useState<string>('');
  const [resetEmail, setResetEmail] = useState<string>('');
  const [resetBackupCode, setResetBackupCode] = useState<string>('');
  const [resetNewPass, setResetNewPass] = useState<string>('');
  const [resetConfirmPass, setResetConfirmPass] = useState<string>('');
  const [captchaRequired, setCaptchaRequired] = useState<boolean>(false);
  const [captchaQuestion, setCaptchaQuestion] = useState<string>('');
  const [captchaToken, setCaptchaToken] = useState<string>('');
  const [captchaAnswer, setCaptchaAnswer] = useState<string>('');
  const [legalModal, setLegalModal] = useState<{ open: boolean; tab: 'privacy' | 'terms' }>({ open: false, tab: 'privacy' });

  // Feedback states
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [devOtp, setDevOtp] = useState<string | null>(null);

  // Lock & Maintenance modals
  const [lockModal, setLockModal] = useState<{
    isOpen: boolean;
    lockType?: string;
    lockUntil?: string;
    lockReason?: string;
    message?: string;
  }>({ isOpen: false });

  const [lockedAccountWarning, setLockedAccountWarning] = useState<{
    isLocked: boolean;
    lockType?: string;
    lockUntil?: string;
    lockReason?: string;
    identifier?: string;
  } | null>(null);

  const [fullLockedScreenData, setFullLockedScreenData] = useState<{ user: User; lockInfo: LockInfo } | null>(null);

  const [maintenanceModal, setMaintenanceModal] = useState<{
    isOpen: boolean;
    message?: string;
    endTime?: string;
  }>({ isOpen: false });

  const [demoExpiredAlert, setDemoExpiredAlert] = useState<boolean>(false);

  // Timers
  const [timer, setTimer] = useState<number>(300);
  const [resendCooldown, setResendCooldown] = useState<number>(0);

  useEffect(() => {
    const handleDemoExpired = () => {
      setDemoExpiredAlert(true);
    };
    window.addEventListener('fintrack-demo-expired', handleDemoExpired);
    return () => window.removeEventListener('fintrack-demo-expired', handleDemoExpired);
  }, []);

  useEffect(() => {
    let interval: any = null;
    if (step !== 'form' && timer > 0) {
      interval = setInterval(() => setTimer(prev => prev - 1), 1000);
    }
    return () => clearInterval(interval);
  }, [step, timer]);

  useEffect(() => {
    let interval: any = null;
    if (resendCooldown > 0) {
      interval = setInterval(() => setResendCooldown(prev => prev - 1), 1000);
    }
    return () => clearInterval(interval);
  }, [resendCooldown]);

  const handleTabChange = (tab: TabType) => {
    setActiveTab(tab);
    setEmail('');
    setPassword('');
    setAdminEmail('');
    setAdminPassword('');
    setError(null);
    setInfoMessage(null);
    setStep('form');
  };

  const formatTimer = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // Submit Handler
  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setDevOtp(null);

    const isUser = activeTab === 'user';
    const rawIdentifier = isUser ? email.trim() : adminEmail.trim();
    const effectivePass = isUser ? password : adminPassword;

    if (!rawIdentifier || !effectivePass) {
      setError('Please provide email/Member ID and password.');
      return;
    }

    const isMemberId = isUser && (
      rawIdentifier.toUpperCase().startsWith('MEM-') ||
      !rawIdentifier.includes('@')
    );

    // If it's registration, must be a valid email
    if (isUser && authMode === 'register') {
      if (!rawIdentifier.includes('@') || !rawIdentifier.includes('.')) {
        setError('Please enter a valid email address for registration.');
        return;
      }
    } else {
      // Login mode: if not a Member ID, must have @ and .
      if (!isMemberId && (!rawIdentifier.includes('@') || !rawIdentifier.includes('.'))) {
        setError('Please enter a valid email address or Member ID.');
        return;
      }
    }

    const effectiveEmail = isMemberId ? rawIdentifier.toUpperCase() : rawIdentifier.toLowerCase();

    setLoading(true);

    try {
      // 1. New user registration step
      if (isUser && authMode === 'register') {
        if (effectivePass.length < 6) {
          setError('Password must be at least 6 characters long.');
          setLoading(false);
          return;
        }
        const res = await sendRegistrationOtp(effectiveEmail);
        setDevOtp(res.devOtp || null);
        setInfoMessage(res.message || `Verification code sent to ${effectiveEmail}`);
        setStep('otp_register');
        setTimer(300);
        setResendCooldown(30);
        setLoading(false);
        return;
      }

      // 2. Sign In (User or Admin) with strict portal separation
      const result = await login(
        effectiveEmail,
        effectivePass,
        isUser ? 'USER' : 'ADMIN',
        captchaRequired && captchaToken ? { answer: captchaAnswer, token: captchaToken } : undefined
      );

      // Enforce strict portal separation: Admin can only log in from admin tab, user from user tab
      if (result.success && result.role) {
        const r = result.role.toUpperCase();
        if (isUser && (r === 'ADMIN' || r === 'SUPER_ADMIN')) {
          logout();
          setError('Administrator accounts must sign in using the Admin Login portal. Please switch to the Admin tab.');
          setLoading(false);
          return;
        }
        if (!isUser && r !== 'ADMIN' && r !== 'SUPER_ADMIN') {
          logout();
          setError('Access denied: This portal is strictly for Administrators. Regular users please sign in via the User Login tab.');
          setLoading(false);
          return;
        }
      }

      // Unregistered Account Auto-Redirect
      if (result.unregistered) {
        if (!isMemberId) {
          setAuthMode('register');
          setInfoMessage('No account found with this email. We have transferred you to Sign Up to create your account!');
        } else {
          setError('Member ID not found. Please verify your Member ID or contact your workspace owner.');
        }
        setLoading(false);
        return;
      }

      // Scheduled Maintenance check
      if (result.isMaintenance) {
        setMaintenanceModal({
          isOpen: true,
          message: result.maintenanceMessage || 'System maintenance in progress.',
          endTime: result.maintenanceEnd
        });
        setLoading(false);
        return;
      }

      // Locked account check (Warning message directly on display & modal)
      if (result.isLocked) {
        const lockDescription = result.lockReason || 'Account restricted by administrator.';
        const lockInfo: LockInfo = {
          isLocked: true,
          lockType: result.lockType || 'FULL',
          lockUntil: result.lockUntil,
          lockReason: lockDescription
        };
        setFullLockedScreenData({
          user: {
            id: 0,
            email: effectiveEmail,
            name: isMemberId ? effectiveEmail : (effectiveEmail.split('@')[0]),
            role: isUser ? 'USER' : 'ADMIN',
            status: 'LOCKED',
            lockType: lockInfo.lockType,
            lockUntil: lockInfo.lockUntil,
            lockReason: lockInfo.lockReason
          },
          lockInfo
        });
        setLockedAccountWarning({
          isLocked: true,
          lockType: result.lockType || 'FULL',
          lockUntil: result.lockUntil,
          lockReason: lockDescription,
          identifier: effectiveEmail
        });
        setLockModal({
          isOpen: true,
          lockType: result.lockType,
          lockUntil: result.lockUntil,
          lockReason: lockDescription,
          message: result.message || `Your account access has been restricted: ${lockDescription}`
        });
        setError(`⚠️ ACCOUNT ACCESS RESTRICTED: ${lockDescription}`);
        setLoading(false);
        return;
      }

      // Two-Step Authentication (2FA) challenge check
      if (result.requiresTwoFactor && result.twoFactorToken) {
        setTwoFactorToken(result.twoFactorToken);
        setTwoFactorEmail(result.identifier || effectiveEmail);
        setTwoFactorMode('totp');
        setTotpCode('');
        setBackupCodeInput('');
        setInfoMessage('');
        setStep('2fa_challenge');
        setTimer(300);
        setLoading(false);
        return;
      }

      // Verification required check
      if (result.requiresVerification) {
        setDevOtp(result.devOtp || null);
        setInfoMessage(result.message || 'Verification required. Code sent to your email.');
        setStep('otp_existing');
        setTimer(300);
        setResendCooldown(30);
        setLoading(false);
        return;
      }

      if (result.requiresCaptcha && result.captchaQuestion && result.captchaToken) {
        setCaptchaRequired(true);
        setCaptchaQuestion(result.captchaQuestion);
        setCaptchaToken(result.captchaToken);
        setCaptchaAnswer('');
      }

      if (result.success) {
        setCaptchaRequired(false);
        setCaptchaAnswer('');
        onLoginSuccess();
      } else {
        setError(result.message || 'Invalid email or password.');
      }
    } catch (err: any) {
      const status = err?.response?.status;
      if (status === 502 || status === 503 || status === 504 || !err?.response) {
        setError('Server is starting up. Please wait a moment and try again.');
      } else {
        setError(err.message || 'Authentication error. Please check your credentials.');
      }
    } finally {
      setLoading(false);
    }
  };

  // Demo Login Handler with Account Lock & Description Support
  const handleDemoLogin = async () => {
    setError(null);
    setInfoMessage(null);
    setLoading(true);
    try {
      const result = await loginDemo();
      if (result && result.isLocked) {
        const lockDescription = result.lockReason || 'Account restricted by administrator.';
        const lockInfo: LockInfo = {
          isLocked: true,
          lockType: result.lockType || 'FULL',
          lockUntil: result.lockUntil,
          lockReason: lockDescription
        };
        setFullLockedScreenData({
          user: {
            id: 0,
            email: 'demo@fintrack.io',
            name: 'Demo Account',
            role: 'USER',
            status: 'LOCKED',
            lockType: lockInfo.lockType,
            lockUntil: lockInfo.lockUntil,
            lockReason: lockInfo.lockReason
          },
          lockInfo
        });
        setLockedAccountWarning({
          isLocked: true,
          lockType: result.lockType || 'FULL',
          lockUntil: result.lockUntil,
          lockReason: lockDescription,
          identifier: 'demo@fintrack.io'
        });
        setLockModal({
          isOpen: true,
          lockType: result.lockType,
          lockUntil: result.lockUntil,
          lockReason: lockDescription,
          message: result.message || `Demo account access restricted: ${lockDescription}`
        });
        setError(`⚠️ DEMO ACCOUNT LOCKED: ${lockDescription}`);
        return;
      }
      if (result && !result.success && result.message) {
        setError(result.message);
        return;
      }
      if (result?.success) {
        onLoginSuccess();
      }
    } catch (err: any) {
      const status = err?.response?.status;
      if (status === 502 || status === 503 || status === 504 || !err?.response) {
        setError('Server is starting up. Please wait a moment and try again.');
      } else {
        setError(err?.message || 'Failed to initialize demo account.');
      }
    } finally {
      setLoading(false);
    }
  };

  // OTP Verification Submit
  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!otp || otp.trim().length < 4) {
      setError('Please enter the 6-digit verification code.');
      return;
    }

    setLoading(true);

    try {
      if (step === 'otp_register') {
        await verifyRegistrationOtp({
          email: email.trim().toLowerCase(),
          otp: otp.trim(),
          password,
          name: name.trim() || undefined
        });
        sessionStorage.setItem('fintrack_is_new_registration', 'true');
      } else {
        await verifyExistingAccount(email.trim().toLowerCase(), otp.trim());
      }
      onLoginSuccess();
    } catch (err: any) {
      setError(err.message || 'Verification failed. Please check the code.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0) return;
    setError(null);
    setLoading(true);

    try {
      const purpose = step === 'otp_existing' ? 'Account Verification' : 'Account Registration';
      const res = await resendOtp(email.trim().toLowerCase(), purpose);
      setDevOtp(res.devOtp || null);
      setInfoMessage(res.message || 'A new verification code has been sent!');
      setTimer(300);
      setResendCooldown(30);
    } catch (err: any) {
      setError(err.message || 'Failed to resend verification code.');
    } finally {
      setLoading(false);
    }
  };

  if (fullLockedScreenData) {
    return (
      <AccountLockedScreen
        user={fullLockedScreenData.user}
        lockInfo={fullLockedScreenData.lockInfo}
        onRefresh={async () => {
          try {
            const isDemo = fullLockedScreenData.user.email === 'demo@fintrack.io';
            if (isDemo) {
              const res = await loginDemo();
              if (res.success) {
                setFullLockedScreenData(null);
                onLoginSuccess();
              }
            } else {
              const res = await login(fullLockedScreenData.user.email, password || 'password123');
              if (res.success) {
                setFullLockedScreenData(null);
                onLoginSuccess();
              }
            }
          } catch {}
        }}
        onLogout={async () => {
          setFullLockedScreenData(null);
        }}
      />
    );
  }

  return (
    <div
      className="auth-page ft-auth-root"
      style={{
        minHeight: '100vh',
        width: '100%',
        maxWidth: '100vw',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: isLight
          ? 'linear-gradient(135deg, #F8FAFC 0%, #EEF2FF 50%, #F0F9FF 100%)'
          : 'linear-gradient(135deg, #060913 0%, #0B1020 50%, #070B16 100%)',
        padding: typeof window !== 'undefined' && window.innerWidth <= 768 ? '10px' : '24px',
        position: 'relative',
        overflow: 'hidden',
        boxSizing: 'border-box'
      }}
    >
      <style>{`
        @keyframes ftFloatOrb1 {
          0%, 100% { transform: translate(0px, 0px) scale(1); }
          50% { transform: translate(45px, -35px) scale(1.08); }
        }
        @keyframes ftFloatOrb2 {
          0%, 100% { transform: translate(0px, 0px) scale(1); }
          50% { transform: translate(-40px, 40px) scale(1.1); }
        }
        @keyframes ftFloatOrb3 {
          0%, 100% { transform: translate(0px, 0px) scale(1); }
          50% { transform: translate(30px, 28px) scale(0.95); }
        }
        @keyframes ftCardEnter {
          from { opacity: 0; transform: translateY(22px) scale(0.98); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes ftFloatCard {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-7px); }
        }
        @keyframes ftPulseDot {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.45; transform: scale(1.35); }
        }
        @keyframes ftShimmer {
          0% { transform: translateX(-120%); }
          100% { transform: translateX(220%); }
        }
        @keyframes ftFadeIn {
          from { opacity: 0; transform: translateY(6px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes ftLogoGlow {
          0%, 100% { box-shadow: 0 8px 24px rgba(79, 70, 229, 0.35); }
          50% { box-shadow: 0 12px 32px rgba(59, 130, 246, 0.55); }
        }
        @keyframes ftBarRise {
          0%, 100% { transform: scaleY(0.85); }
          50% { transform: scaleY(1); }
        }
        .ft-auth-shell {
          animation: ftCardEnter 0.55s cubic-bezier(0.22, 1, 0.36, 1) both;
          display: grid;
          grid-template-columns: 1.05fr 0.95fr;
        }
        .ft-hero-panel {
          display: flex;
        }
        .ft-primary-btn {
          position: relative;
          overflow: hidden;
          transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.18s ease !important;
        }
        .ft-primary-btn::after {
          content: '';
          position: absolute;
          top: 0;
          left: 0;
          width: 45%;
          height: 100%;
          background: linear-gradient(90deg, transparent, rgba(255,255,255,0.28), transparent);
          transform: translateX(-120%);
          pointer-events: none;
        }
        .ft-primary-btn:hover:not(:disabled) {
          transform: translateY(-2px);
        }
        .ft-primary-btn:hover:not(:disabled)::after {
          animation: ftShimmer 0.9s ease;
        }
        .ft-primary-btn:active:not(:disabled) {
          transform: translateY(0px) scale(0.99);
        }
        .ft-auth-root .auth-input {
          transition: border-color 0.2s ease, box-shadow 0.2s ease, background-color 0.2s ease !important;
        }
        .ft-auth-root .auth-input:focus {
          border-color: #6366F1 !important;
          box-shadow: 0 0 0 3.5px rgba(99, 102, 241, 0.18) !important;
        }
        .ft-theme-btn:hover {
          transform: rotate(18deg) scale(1.06);
        }
        .ft-link-btn {
          position: relative;
          transition: color 0.18s ease;
        }
        .ft-link-btn:hover {
          text-decoration: underline;
        }
        @media (max-width: 860px) {
          .ft-auth-shell {
            grid-template-columns: 1fr !important;
            max-width: 460px !important;
          }
          .ft-hero-panel {
            display: none !important;
          }
        }
      `}</style>

      {/* Animated Ambient Gradient Orbs */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: '-12%',
          left: '-8%',
          width: 460,
          height: 460,
          borderRadius: '50%',
          background: isLight
            ? 'radial-gradient(circle, rgba(99, 102, 241, 0.28) 0%, transparent 70%)'
            : 'radial-gradient(circle, rgba(99, 102, 241, 0.30) 0%, transparent 70%)',
          filter: 'blur(48px)',
          animation: 'ftFloatOrb1 14s ease-in-out infinite',
          pointerEvents: 'none'
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          bottom: '-14%',
          right: '-8%',
          width: 500,
          height: 500,
          borderRadius: '50%',
          background: isLight
            ? 'radial-gradient(circle, rgba(139, 92, 246, 0.24) 0%, transparent 70%)'
            : 'radial-gradient(circle, rgba(139, 92, 246, 0.28) 0%, transparent 70%)',
          filter: 'blur(52px)',
          animation: 'ftFloatOrb2 16s ease-in-out infinite',
          pointerEvents: 'none'
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: '38%',
          right: '22%',
          width: 280,
          height: 280,
          borderRadius: '50%',
          background: isLight
            ? 'radial-gradient(circle, rgba(6, 182, 212, 0.18) 0%, transparent 70%)'
            : 'radial-gradient(circle, rgba(6, 182, 212, 0.16) 0%, transparent 70%)',
          filter: 'blur(42px)',
          animation: 'ftFloatOrb3 12s ease-in-out infinite',
          pointerEvents: 'none'
        }}
      />
      {/* Subtle architectural dot grid */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage: isLight
            ? 'radial-gradient(rgba(99, 102, 241, 0.14) 1px, transparent 1px)'
            : 'radial-gradient(rgba(148, 163, 184, 0.11) 1px, transparent 1px)',
          backgroundSize: '26px 26px',
          pointerEvents: 'none',
          maskImage: 'radial-gradient(ellipse at center, black 40%, transparent 85%)',
          WebkitMaskImage: 'radial-gradient(ellipse at center, black 40%, transparent 85%)'
        }}
      />

      {/* Maintenance Notification Banner if active */}
      {maintenanceInfo?.active && (
        <div
          style={{
            position: 'absolute',
            top: 16,
            left: 20,
            right: 20,
            maxWidth: 1080,
            margin: '0 auto',
            background: 'rgba(245, 158, 11, 0.15)',
            border: '1px solid rgba(245, 158, 11, 0.4)',
            color: '#FCD34D',
            padding: '12px 20px',
            borderRadius: 12,
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            fontSize: 13,
            zIndex: 50,
            boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
            backdropFilter: 'blur(10px)'
          }}
        >
          <AlertTriangle size={18} style={{ color: '#F59E0B', flexShrink: 0 }} />
          <div style={{ flex: 1 }}>
            <strong>System Notice:</strong> {maintenanceInfo.message}
            {maintenanceInfo.endTime && <span> • Expected completion: <strong>{maintenanceInfo.endTime}</strong></span>}
          </div>
        </div>
      )}

      {/* Modern Two-Column Glassmorphic Auth Shell */}
      <style>{`
        @media (max-width: 768px) {
          .ft-auth-shell {
            width: 100% !important;
            max-width: 100% !important;
            min-width: 0 !important;
            box-sizing: border-box !important;
            border-radius: 20px !important;
          }
          .ft-auth-shell > div {
            width: 100% !important;
            max-width: 100% !important;
            min-width: 0 !important;
            box-sizing: border-box !important;
            padding: 20px 14px !important;
          }
        }
      `}</style>
      <div
        className="ft-auth-shell"
        style={{
          width: '100%',
          maxWidth: '940px',
          minWidth: 0,
          boxSizing: 'border-box',
          background: isLight ? 'rgba(255, 255, 255, 0.86)' : 'rgba(13, 18, 30, 0.82)',
          backdropFilter: 'blur(22px)',
          WebkitBackdropFilter: 'blur(22px)',
          border: isLight ? '1px solid rgba(255, 255, 255, 0.9)' : '1px solid rgba(148, 163, 184, 0.14)',
          borderRadius: 28,
          boxShadow: isLight
            ? '0 30px 70px -18px rgba(79, 70, 229, 0.18), 0 0 0 1px rgba(226, 232, 240, 0.7)'
            : '0 32px 80px -20px rgba(0, 0, 0, 0.75), 0 0 0 1px rgba(99, 102, 241, 0.14)',
          overflow: 'hidden',
          position: 'relative',
          zIndex: 10
        }}
      >
        {/* LEFT HERO SHOWCASE PANEL (animated floating fintech preview) */}
        <div
          className="ft-hero-panel"
          style={{
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: '40px 36px',
            position: 'relative',
            overflow: 'hidden',
            background: activeTab === 'admin'
              ? 'linear-gradient(155deg, #2E1065 0%, #4C1D95 52%, #1E1B4B 100%)'
              : 'linear-gradient(155deg, #0F172A 0%, #1E1B4B 48%, #1D4ED8 100%)',
            color: '#FFFFFF',
            transition: 'background 0.45s ease'
          }}
        >
          {/* Decorative soft glow inside hero */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: -70,
              right: -60,
              width: 240,
              height: 240,
              borderRadius: '50%',
              background: 'radial-gradient(circle, rgba(56, 189, 248, 0.35), transparent 70%)',
              filter: 'blur(24px)',
              pointerEvents: 'none'
            }}
          />

          {/* Top Brand + Headline */}
          <div style={{ position: 'relative', zIndex: 2 }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, marginBottom: 24 }}>
              <div
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 11,
                  background: 'rgba(255, 255, 255, 0.16)',
                  border: '1px solid rgba(255, 255, 255, 0.28)',
                  backdropFilter: 'blur(8px)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                <Wallet size={20} color="#FFFFFF" />
              </div>
              <span style={{ fontSize: 19, fontWeight: 800, letterSpacing: '-0.02em' }}>FinTrack</span>
            </div>

            <h2 style={{ fontSize: 28, fontWeight: 800, lineHeight: 1.2, margin: '0 0 10px', letterSpacing: '-0.02em' }}>
              {activeTab === 'admin'
                ? 'Command center for platform control.'
                : 'Smart clarity for every rupee you own.'}
            </h2>
            <p style={{ fontSize: 13.5, lineHeight: 1.55, color: 'rgba(226, 232, 240, 0.82)', margin: 0, maxWidth: 340 }}>
              {activeTab === 'admin'
                ? 'Monitor users, subscriptions, quotas, and real-time security logs with precision.'
                : 'Track credit card cycles, loan EMIs, daily budgets, and AI insights in one unified workspace.'}
            </p>
          </div>

          {/* Center Floating Animated Mini Preview Cards */}
          <div style={{ position: 'relative', zIndex: 2, display: 'flex', flexDirection: 'column', gap: 12, margin: '26px 0' }}>
            {/* Card 1: Animated Bar Trend */}
            <div
              style={{
                background: 'rgba(255, 255, 255, 0.10)',
                border: '1px solid rgba(255, 255, 255, 0.18)',
                backdropFilter: 'blur(12px)',
                borderRadius: 16,
                padding: '14px 16px',
                animation: 'ftFloatCard 5.5s ease-in-out infinite'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'rgba(226, 232, 240, 0.82)' }}>Live Portfolio Sync</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 10, fontWeight: 700, color: '#6EE7B7' }}>
                  <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#34D399', animation: 'ftPulseDot 1.8s ease-in-out infinite' }} />
                  Active
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 34 }}>
                {[38, 56, 46, 70, 62, 84, 76, 95].map((h, i) => (
                  <div
                    key={i}
                    style={{
                      flex: 1,
                      height: `${h}%`,
                      borderRadius: 4,
                      background: i >= 6
                        ? 'linear-gradient(180deg, #6EE7B7 0%, #10B981 100%)'
                        : 'rgba(255, 255, 255, 0.28)',
                      transformOrigin: 'bottom',
                      animation: `ftBarRise ${2.4 + i * 0.18}s ease-in-out infinite`
                    }}
                  />
                ))}
              </div>
            </div>

            {/* Card 2: Credit Cycles & AI chips */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div
                style={{
                  background: 'rgba(255, 255, 255, 0.09)',
                  border: '1px solid rgba(255, 255, 255, 0.16)',
                  backdropFilter: 'blur(12px)',
                  borderRadius: 14,
                  padding: '11px 12px',
                  animation: 'ftFloatCard 6.2s ease-in-out 0.6s infinite'
                }}
              >
                <div style={{ fontSize: 10, color: 'rgba(226,232,240,0.75)', fontWeight: 600 }}>Card Billing Cycles</div>
                <div style={{ fontSize: 13, fontWeight: 800, marginTop: 3, color: '#FDE68A' }}>Auto-Synced</div>
              </div>
              <div
                style={{
                  background: 'rgba(255, 255, 255, 0.09)',
                  border: '1px solid rgba(255, 255, 255, 0.16)',
                  backdropFilter: 'blur(12px)',
                  borderRadius: 14,
                  padding: '11px 12px',
                  animation: 'ftFloatCard 5.8s ease-in-out 1.1s infinite'
                }}
              >
                <div style={{ fontSize: 10, color: 'rgba(226,232,240,0.75)', fontWeight: 600 }}>FinTrack AI Voice</div>
                <div style={{ fontSize: 13, fontWeight: 800, marginTop: 3, color: '#7DD3FC' }}>EN &amp; தமிழ்</div>
              </div>
            </div>
          </div>

          {/* Bottom Trust Pills */}
          <div style={{ position: 'relative', zIndex: 2, display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 11, fontWeight: 600, color: 'rgba(226, 232, 240, 0.85)' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 999, background: 'rgba(255,255,255,0.10)', border: '1px solid rgba(255,255,255,0.14)' }}>
              <ShieldCheck size={12} color="#6EE7B7" /> Encrypted
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 999, background: 'rgba(255,255,255,0.10)', border: '1px solid rgba(255,255,255,0.14)' }}>
              <Sparkles size={12} color="#FDE68A" /> Multi-Device Sync
            </span>
          </div>
        </div>

        {/* RIGHT AUTH FORM PANEL */}
        <div
          className="auth-card"
          style={{
            background: isLight ? 'rgba(255, 255, 255, 0.94)' : 'rgba(15, 20, 32, 0.9)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            position: 'relative',
            padding: '38px 34px'
          }}
        >
        {/* Theme Toggle Button (Dark / Light) */}
        <button
          className="ft-theme-btn"
          type="button"
          onClick={() => setTheme(isLight ? 'dark' : 'light')}
          title={isLight ? 'Switch to Dark Theme' : 'Switch to Light Theme'}
          aria-label={isLight ? 'Switch to Dark Theme' : 'Switch to Light Theme'}
          style={{
            position: 'absolute',
            top: 16,
            right: 16,
            width: 34,
            height: 34,
            borderRadius: 10,
            border: isLight ? '1px solid #E2E8F0' : '1px solid #1E2638',
            background: isLight ? '#F8FAFC' : '#090C13',
            color: isLight ? '#475569' : '#94A3B8',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            transition: 'all 0.2s ease'
          }}
        >
          {isLight ? <Moon size={16} /> : <Sun size={16} />}
        </button>

        {/* FinTrack Brand Logo Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, marginBottom: 24 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 13,
              background: activeTab === 'admin'
                ? 'linear-gradient(135deg, #7C3AED 0%, #9333EA 100%)'
                : 'linear-gradient(135deg, #3B82F6 0%, #6366F1 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#fff',
              animation: 'ftLogoGlow 3.2s ease-in-out infinite',
              transition: 'background 0.3s ease'
            }}
          >
            <Wallet size={23} />
          </div>
          <div>
            <div style={{ fontSize: 22, fontWeight: 800, color: isLight ? '#0F172A' : '#F8FAFC', letterSpacing: '-0.02em', lineHeight: 1.1 }}>FinTrack</div>
            <div style={{ fontSize: 11, color: isLight ? '#64748B' : '#94A3B8', fontWeight: 600, letterSpacing: '0.04em' }}>Secure personal finance</div>
          </div>
        </div>

        {/* Top Switcher Tabs: User login vs Admin login */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            background: isLight ? '#F1F5F9' : '#090C13',
            borderRadius: 12,
            padding: 4,
            border: isLight ? '1px solid #E2E8F0' : '1px solid #1A2234',
            marginBottom: 28
          }}
        >
            <button
              type="button"
              onClick={() => handleTabChange('user')}
              style={{
                background: activeTab === 'user' ? (isLight ? '#FFFFFF' : '#1E2638') : 'transparent',
                color: activeTab === 'user' ? (isLight ? '#0F172A' : '#FFFFFF') : (isLight ? '#64748B' : '#94A3B8'),
                boxShadow: activeTab === 'user' && isLight ? '0 1px 3px rgba(15, 23, 42, 0.08)' : 'none',
                border: 'none',
                borderRadius: 8,
                padding: '10px 16px',
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                transition: 'all 0.2s ease'
              }}
            >
              <UserIcon size={15} />
              <span>User login</span>
            </button>

            <button
              type="button"
              onClick={() => handleTabChange('admin')}
              style={{
                background: activeTab === 'admin' ? 'linear-gradient(135deg, #7C3AED 0%, #9333EA 100%)' : 'transparent',
                color: activeTab === 'admin' ? '#FFFFFF' : '#94A3B8',
                border: 'none',
                borderRadius: 8,
                padding: '10px 16px',
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                transition: 'all 0.2s ease',
                boxShadow: activeTab === 'admin' ? '0 2px 12px rgba(124, 58, 237, 0.4)' : 'none'
              }}
            >
              <ShieldCheck size={15} />
              <span>Admin login</span>
            </button>
          </div>

          {/* Heading */}
          <div style={{ marginBottom: 24 }}>
            <h2 style={{ fontSize: 24, fontWeight: 800, color: '#FFFFFF', margin: '0 0 6px', letterSpacing: '-0.01em' }}>
              {activeTab === 'user'
                ? authMode === 'register'
                  ? 'Create an account'
                  : 'Welcome back'
                : 'Super admin access'}
            </h2>
            <p style={{ fontSize: 13, color: '#94A3B8', margin: 0 }}>
              {activeTab === 'user'
                ? authMode === 'register'
                  ? 'Register securely to monitor your net worth and accounts'
                  : 'Sign in to your personal or shared account'
                : 'Restricted to the application administrator'}
            </p>
          </div>

          {/* Locked Account Warning Banner directly on display */}
          {lockedAccountWarning && (
            <div
              style={{
                background: 'linear-gradient(135deg, rgba(239, 68, 68, 0.2) 0%, rgba(185, 28, 28, 0.25) 100%)',
                border: '2px solid #EF4444',
                boxShadow: '0 0 25px rgba(239, 68, 68, 0.35)',
                borderRadius: 12,
                padding: '16px 18px',
                marginBottom: 20,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                animation: 'shake 0.4s ease-in-out'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={{ width: 32, height: 32, borderRadius: 8, background: '#EF4444', color: '#FFF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Lock size={18} />
                  </div>
                  <div>
                    <h4 style={{ margin: 0, fontSize: 14, fontWeight: 800, color: '#FFF', letterSpacing: '0.04em' }}>
                      ACCOUNT ACCESS BLOCKED / LOCKED
                    </h4>
                    <span style={{ fontSize: 11, color: '#FCA5A5', fontWeight: 600 }}>
                      {lockedAccountWarning.lockType === 'TEMP' ? 'Temporary Suspension' : 'Administrative Lock Active'} • {lockedAccountWarning.identifier}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setLockedAccountWarning(null)}
                  style={{ background: 'transparent', border: 'none', color: '#FCA5A5', cursor: 'pointer', fontSize: 16 }}
                >
                  ✕
                </button>
              </div>

              <div style={{ background: 'rgba(0, 0, 0, 0.35)', padding: '8px 12px', borderRadius: 8, border: '1px solid rgba(239, 68, 68, 0.3)' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#F87171', textTransform: 'uppercase' }}>
                  ADMINISTRATIVE REASON:
                </div>
                <div style={{ fontSize: 13, fontWeight: 600, color: '#FFFFFF', marginTop: 2 }}>
                  "{lockedAccountWarning.lockReason}"
                </div>
              </div>

              {lockedAccountWarning.lockUntil && (
                <div style={{ fontSize: 11.5, color: '#FCD34D', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Clock size={13} />
                  <span>Auto-unlock scheduled for: <strong>{new Date(lockedAccountWarning.lockUntil).toLocaleString()}</strong></span>
                </div>
              )}

              <div style={{ fontSize: 11, color: '#CBD5E1', lineHeight: 1.4 }}>
                This account cannot be accessed. If you believe this is a mistake, please contact your workspace super administrator.
              </div>
            </div>
          )}

          {/* Error & Info Alerts */}
          {error && !lockedAccountWarning && (
            <div
              style={{
                background: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                color: '#F87171',
                padding: '10px 14px',
                borderRadius: 10,
                fontSize: 13,
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                marginBottom: 20
              }}
            >
              <AlertCircle size={16} style={{ flexShrink: 0 }} />
              <div>{error}</div>
            </div>
          )}

          {infoMessage && (
            <div
              style={{
                background: 'rgba(59, 130, 246, 0.1)',
                border: '1px solid rgba(59, 130, 246, 0.3)',
                color: '#60A5FA',
                padding: '10px 14px',
                borderRadius: 10,
                fontSize: 13,
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                marginBottom: 20
              }}
            >
              <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
              <div>{infoMessage}</div>
            </div>
          )}

          {/* STEP: OTP Verification */}
          {(step === 'otp_register' || step === 'otp_existing') ? (
            <form onSubmit={handleOtpSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div
                style={{
                  background: 'rgba(99, 102, 241, 0.08)',
                  border: '1px solid rgba(99, 102, 241, 0.2)',
                  borderRadius: 12,
                  padding: 16,
                  textAlign: 'center'
                }}
              >
                <div style={{ fontSize: 13, color: '#CBD5E1', marginBottom: 6 }}>
                  Enter the 6-digit code sent to:
                </div>
                <div style={{ fontSize: 14, fontWeight: 700, color: '#6366F1' }}>{email}</div>
                {devOtp && (
                  <div style={{ marginTop: 10, fontSize: 12, color: '#10B981', background: 'rgba(16, 185, 129, 0.1)', padding: '6px 10px', borderRadius: 6 }}>
                    Simulator OTP: <strong>{devOtp}</strong>
                  </div>
                )}
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: '#94A3B8', display: 'block', marginBottom: 8 }}>
                  Verification Code (OTP)
                </label>
                <input
                  className="auth-input"
                  type="text"
                  maxLength={6}
                  placeholder="• • • • • •"
                  value={otp}
                  onChange={e => setOtp(e.target.value.replace(/\D/g, ''))}
                  style={{
                    width: '100%',
                    padding: '12px',
                    borderRadius: 10,
                    border: '1px solid #2A364F',
                    background: '#090C13',
                    color: '#FFF',
                    fontSize: 22,
                    textAlign: 'center',
                    letterSpacing: '8px',
                    outline: 'none'
                  }}
                  autoFocus
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
                <span style={{ color: '#94A3B8' }}>Expires in: {formatTimer(timer)}</span>
                <button
                  type="button"
                  onClick={handleResendOtp}
                  disabled={resendCooldown > 0}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: resendCooldown > 0 ? '#64748B' : '#6366F1',
                    cursor: resendCooldown > 0 ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    fontWeight: 600
                  }}
                >
                  <RotateCcw size={12} />
                  <span>{resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend Code'}</span>
                </button>
              </div>

              <button
                type="submit"
                disabled={loading}
                style={{
                  width: '100%',
                  padding: '14px',
                  borderRadius: 10,
                  border: 'none',
                  background: 'linear-gradient(135deg, #3B82F6 0%, #2563EB 100%)',
                  color: '#FFFFFF',
                  fontWeight: 700,
                  fontSize: 14,
                  cursor: 'pointer',
                  boxShadow: '0 4px 14px rgba(37, 99, 235, 0.4)'
                }}
              >
                {loading ? 'Verifying...' : 'Complete & Sign In'}
              </button>

              <button
                type="button"
                onClick={() => setStep('form')}
                style={{ background: 'none', border: 'none', color: '#94A3B8', fontSize: 13, cursor: 'pointer' }}
              >
                Back to details
              </button>
            </form>
          ) : step === '2fa_challenge' ? (
            /* STEP: Google / Microsoft Authenticator 2FA Challenge */
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setError(null);
                setLoading(true);
                try {
                  const res = await verifyTwoFactorLogin({
                    twoFactorToken,
                    totpCode: twoFactorMode === 'totp' ? totpCode.trim() : undefined,
                    backupCode: twoFactorMode === 'backup' ? backupCodeInput.trim() : undefined
                  });
                  if (res.success) {
                    onLoginSuccess();
                  } else {
                    setError(res.message || 'Invalid verification code.');
                  }
                } finally {
                  setLoading(false);
                }
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
            >
              <div style={{
                padding: '12px 14px',
                borderRadius: 12,
                background: 'rgba(99, 102, 241, 0.12)',
                border: '1px solid rgba(99, 102, 241, 0.35)',
                color: '#A5B4FC',
                fontSize: 12.5,
                lineHeight: 1.5
              }}>
                <div style={{ fontWeight: 700, color: '#FFF', marginBottom: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ShieldCheck size={16} color="#818CF8" /> Two-Step Verification
                </div>
                Signing in as <strong>{twoFactorEmail}</strong>
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  onClick={() => { setTwoFactorMode('totp'); setError(null); }}
                  style={{
                    flex: 1,
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: twoFactorMode === 'totp' ? '1.5px solid #6366F1' : '1px solid #1E2638',
                    background: twoFactorMode === 'totp' ? 'rgba(99, 102, 241, 0.18)' : '#090C13',
                    color: '#FFF',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  Authenticator App
                </button>
                <button
                  type="button"
                  onClick={() => { setTwoFactorMode('backup'); setError(null); }}
                  style={{
                    flex: 1,
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: twoFactorMode === 'backup' ? '1.5px solid #6366F1' : '1px solid #1E2638',
                    background: twoFactorMode === 'backup' ? 'rgba(99, 102, 241, 0.18)' : '#090C13',
                    color: '#FFF',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  Backup Code
                </button>
              </div>

              {twoFactorMode === 'totp' ? (
                <div>
                  <label style={{ fontSize: 10.5, fontWeight: 600, color: '#94A3B8', display: 'block', marginBottom: 6, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    6-Digit Google / Microsoft Authenticator Code
                  </label>
                  <input
                    className="auth-input"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="000000"
                    value={totpCode}
                    onChange={e => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    required
                    autoFocus
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '14px',
                      borderRadius: 10,
                      border: '1px solid #1E2638',
                      background: '#090C13',
                      color: '#FFF',
                      fontSize: 22,
                      letterSpacing: '0.35em',
                      textAlign: 'center',
                      fontWeight: 700,
                      outline: 'none'
                    }}
                  />
                </div>
              ) : (
                <div>
                  <label style={{ fontSize: 12, fontWeight: 600, color: '#94A3B8', display: 'block', marginBottom: 6 }}>
                    Single-Use Backup Recovery Code
                  </label>
                  <input
                    className="auth-input"
                    type="text"
                    placeholder="XXXX-XXXX"
                    value={backupCodeInput}
                    onChange={e => setBackupCodeInput(e.target.value.toUpperCase())}
                    required
                    autoFocus
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '14px',
                      borderRadius: 10,
                      border: '1px solid #1E2638',
                      background: '#090C13',
                      color: '#FFF',
                      fontSize: 18,
                      letterSpacing: '0.18em',
                      textAlign: 'center',
                      fontWeight: 700,
                      outline: 'none'
                    }}
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                style={{
                  width: '100%',
                  padding: '14px',
                  borderRadius: 10,
                  border: 'none',
                  background: 'linear-gradient(135deg, #6366F1 0%, #3B82F6 100%)',
                  color: '#FFFFFF',
                  fontWeight: 700,
                  fontSize: 14,
                  cursor: 'pointer'
                }}
              >
                {loading ? 'Verifying...' : 'Verify & Sign In'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setStep('form');
                  setTwoFactorToken('');
                  setTotpCode('');
                  setBackupCodeInput('');
                  setLoading(false);
                  setError(null);
                  setInfoMessage(null);
                }}
                style={{ background: 'none', border: 'none', color: '#94A3B8', fontSize: 13, cursor: 'pointer' }}
              >
                Back to Sign In
              </button>
            </form>
          ) : step === 'forgot_backup' ? (
            /* STEP: Forgot Password Reset using Backup Code */
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setError(null);
                setInfoMessage(null);
                if (resetNewPass !== resetConfirmPass) {
                  setError('New passwords do not match.');
                  return;
                }
                setLoading(true);
                try {
                  const res = await resetPasswordWithBackup({
                    email: resetEmail,
                    backupCode: resetBackupCode,
                    newPassword: resetNewPass
                  });
                  setInfoMessage(res.message || 'Password reset successfully! Please sign in.');
                  setResetBackupCode('');
                  setResetNewPass('');
                  setResetConfirmPass('');
                  setStep('form');
                } catch (err: any) {
                  setError(err.message || 'Failed to reset password.');
                } finally {
                  setLoading(false);
                }
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
            >
              <div style={{
                padding: '10px 14px',
                borderRadius: 10,
                background: 'rgba(245, 158, 11, 0.12)',
                border: '1px solid rgba(245, 158, 11, 0.35)',
                color: '#FCD34D',
                fontSize: 12.5,
                lineHeight: 1.45
              }}>
                <strong>Recover Account with Backup Code</strong><br />
                Enter your registered email, one unused Backup Code, and a strong new password (8+ chars with upper, lower, number &amp; special char).
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: '#94A3B8', display: 'block', marginBottom: 6 }}>Email</label>
                <input
                  className="auth-input"
                  type="email"
                  required
                  placeholder="Enter your email"
                  value={resetEmail}
                  onChange={e => setResetEmail(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box', padding: '12px 14px', borderRadius: 10, border: '1px solid #1E2638', background: '#090C13', color: '#FFF', fontSize: 14, outline: 'none' }}
                />
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: '#94A3B8', display: 'block', marginBottom: 6 }}>Backup Recovery Code</label>
                <input
                  className="auth-input"
                  type="text"
                  required
                  placeholder="XXXX-XXXX"
                  value={resetBackupCode}
                  onChange={e => setResetBackupCode(e.target.value.toUpperCase())}
                  style={{ width: '100%', boxSizing: 'border-box', padding: '12px 14px', borderRadius: 10, border: '1px solid #1E2638', background: '#090C13', color: '#FFF', fontSize: 15, letterSpacing: '0.14em', fontWeight: 700, outline: 'none' }}
                />
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: '#94A3B8', display: 'block', marginBottom: 6 }}>New Strong Password</label>
                <input
                  className="auth-input"
                  type="password"
                  required
                  placeholder="Min 8 chars, Aa1@"
                  value={resetNewPass}
                  onChange={e => setResetNewPass(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box', padding: '12px 14px', borderRadius: 10, border: '1px solid #1E2638', background: '#090C13', color: '#FFF', fontSize: 14, outline: 'none' }}
                />
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: '#94A3B8', display: 'block', marginBottom: 6 }}>Confirm New Password</label>
                <input
                  className="auth-input"
                  type="password"
                  required
                  placeholder="Re-type new password"
                  value={resetConfirmPass}
                  onChange={e => setResetConfirmPass(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box', padding: '12px 14px', borderRadius: 10, border: '1px solid #1E2638', background: '#090C13', color: '#FFF', fontSize: 14, outline: 'none' }}
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                style={{
                  width: '100%',
                  padding: '13px',
                  borderRadius: 10,
                  border: 'none',
                  background: 'linear-gradient(135deg, #F59E0B 0%, #D97706 100%)',
                  color: '#FFFFFF',
                  fontWeight: 700,
                  fontSize: 14,
                  cursor: 'pointer'
                }}
              >
                {loading ? 'Resetting...' : 'Reset Password & Sign Out Old Sessions'}
              </button>

              <button
                type="button"
                onClick={() => { setStep('form'); setError(null); }}
                style={{ background: 'none', border: 'none', color: '#94A3B8', fontSize: 13, cursor: 'pointer' }}
              >
                Back to Sign In
              </button>
            </form>
          ) : (
            /* STEP: Form Details */
            <form onSubmit={handleFormSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              {/* Optional Name field if Registering */}
              {activeTab === 'user' && authMode === 'register' && (
                <div>
                  <label style={{ fontSize: 12, fontWeight: 600, color: '#94A3B8', display: 'block', marginBottom: 6 }}>
                    Full Name
                  </label>
                  <div style={{ position: 'relative' }}>
                    <UserIcon size={16} style={{ position: 'absolute', left: 14, top: 14, color: '#64748B' }} />
                    <input
                      className="auth-input"
                      type="text"
                      placeholder="Enter your name"
                      value={name}
                      onChange={e => setName(e.target.value)}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        padding: '12px 14px 12px 42px',
                        borderRadius: 10,
                        border: '1px solid #1E2638',
                        background: '#090C13',
                        color: '#FFF',
                        fontSize: 14,
                        outline: 'none'
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Email Address */}
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: '#94A3B8', display: 'block', marginBottom: 6 }}>
                  {activeTab === 'admin' ? 'Admin email' : 'Email or Member ID'}
                </label>
                <div style={{ position: 'relative' }}>
                  <Mail size={16} style={{ position: 'absolute', left: 14, top: 14, color: '#64748B' }} />
                  <input
                    className="auth-input"
                    type="text"
                    name={`ft_email_${activeTab}`}
                    id={activeTab === 'admin' ? 'admin-email-field' : 'user-email-field'}
                    placeholder={activeTab === 'admin' ? 'Enter admin email' : 'Email or Member ID'}
                    value={activeTab === 'user' ? email : adminEmail}
                    onChange={e => {
                      if (activeTab === 'user') setEmail(e.target.value);
                      else setAdminEmail(e.target.value);
                    }}
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    data-lpignore="true"
                    required
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '12px 14px 12px 42px',
                      borderRadius: 10,
                      border: '1px solid #1E2638',
                      background: '#090C13',
                      color: '#FFF',
                      fontSize: 14,
                      outline: 'none'
                    }}
                  />
                </div>
              </div>

              {/* Password */}
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: '#94A3B8', display: 'block', marginBottom: 6 }}>
                  Password
                </label>
                <div style={{ position: 'relative' }}>
                  <Lock size={16} style={{ position: 'absolute', left: 14, top: 14, color: '#64748B' }} />
                  <input
                    className="auth-input"
                    type={showPassword ? 'text' : 'password'}
                    name={`ft_pwd_${activeTab}`}
                    id={activeTab === 'admin' ? 'admin-password-field' : 'user-password-field'}
                    placeholder="Enter your password"
                    value={activeTab === 'user' ? password : adminPassword}
                    onChange={e => {
                      if (activeTab === 'user') setPassword(e.target.value);
                      else setAdminPassword(e.target.value);
                    }}
                    autoComplete="new-password"
                    data-lpignore="true"
                    required
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '12px 42px 12px 42px',
                      borderRadius: 10,
                      border: '1px solid #1E2638',
                      background: '#090C13',
                      color: '#FFF',
                      fontSize: 14,
                      outline: 'none'
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    style={{
                      position: 'absolute',
                      right: 12,
                      top: 12,
                      background: 'none',
                      border: 'none',
                      color: '#64748B',
                      cursor: 'pointer'
                    }}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {authMode === 'signin' && (
                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 6 }}>
                    <button
                      type="button"
                      onClick={() => {
                        setResetEmail(activeTab === 'user' ? email : adminEmail);
                        setError(null);
                        setInfoMessage(null);
                        setStep('forgot_backup');
                      }}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        color: '#818CF8',
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                    >
                      Forgot password? Reset with Backup Code
                    </button>
                  </div>
                )}
              </div>

              {/* Server-Verified CAPTCHA Challenge (triggered after failed attempts) */}
              {captchaRequired && authMode === 'signin' && (
                <div style={{
                  padding: '12px 14px',
                  borderRadius: 10,
                  border: '1px solid rgba(245, 158, 11, 0.45)',
                  background: 'rgba(245, 158, 11, 0.1)'
                }}>
                  <label style={{ fontSize: 12, fontWeight: 700, color: '#FCD34D', display: 'block', marginBottom: 6 }}>
                    Security Verification: {captchaQuestion}
                  </label>
                  <input
                    className="auth-input"
                    type="text"
                    inputMode="numeric"
                    placeholder="Enter answer"
                    value={captchaAnswer}
                    onChange={e => setCaptchaAnswer(e.target.value)}
                    required
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: '1px solid #1E2638',
                      background: '#090C13',
                      color: '#FFF',
                      fontSize: 14,
                      outline: 'none'
                    }}
                  />
                </div>
              )}

              {/* Primary Action Button */}
              <button
                className="ft-primary-btn"
                type="submit"
                disabled={loading}
                style={{
                  width: '100%',
                  padding: '14px',
                  borderRadius: 10,
                  border: 'none',
                  background:
                    activeTab === 'admin'
                      ? 'linear-gradient(135deg, #7C3AED 0%, #9333EA 100%)'
                      : 'linear-gradient(135deg, #3B82F6 0%, #2563EB 100%)',
                  color: '#FFFFFF',
                  fontWeight: 700,
                  fontSize: 14,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  marginTop: 6,
                  boxShadow:
                    activeTab === 'admin'
                      ? '0 4px 16px rgba(124, 58, 237, 0.4)'
                      : '0 4px 16px rgba(37, 99, 235, 0.4)',
                  transition: 'transform 0.1s ease'
                }}
              >
                <Lock size={16} />
                <span>
                  {loading
                    ? 'Processing...'
                    : activeTab === 'admin'
                    ? 'Enter admin portal'
                    : authMode === 'register'
                    ? 'Create account'
                    : 'Sign in securely'}
                </span>
              </button>

              {authMode === 'signin' && webAuthnService.isSupported() && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={async () => {
                    const targetEmail = (activeTab === 'user' ? email : adminEmail).trim() || localStorage.getItem('fintrack_passkey_email') || '';
                    if (!targetEmail) {
                      setError('Enter your email first to sign in with Passkey / Security Key.');
                      return;
                    }
                    setError(null);
                    setLoading(true);
                    try {
                      const data = await webAuthnService.loginWithPasskey(targetEmail);
                      localStorage.setItem('fintrack_passkey_email', targetEmail);
                      const res = await completeExternalLogin(data);
                      if (res.success) {
                        onLoginSuccess();
                      } else if (res.requiresTwoFactor && res.twoFactorToken) {
                        setTwoFactorToken(res.twoFactorToken);
                        setTwoFactorEmail(res.identifier || targetEmail);
                        setStep('2fa_challenge');
                      } else {
                        setError(res.message || 'Passkey sign-in failed.');
                      }
                    } catch (err: any) {
                      setError(err?.response?.data?.error || err?.message || 'Passkey sign-in failed.');
                    } finally {
                      setLoading(false);
                    }
                  }}
                  style={{
                    width: '100%',
                    padding: '11px',
                    borderRadius: 10,
                    border: '1px solid rgba(99, 102, 241, 0.35)',
                    background: 'rgba(99, 102, 241, 0.1)',
                    color: '#A5B4FC',
                    fontWeight: 700,
                    fontSize: 13,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8
                  }}
                >
                  <ShieldCheck size={16} />
                  <span>Sign in with Passkey / Hardware Key</span>
                </button>
              )}

              {/* Toggle User Mode (Sign In vs Register) */}
              {activeTab === 'user' && (
                <div style={{ textAlign: 'center', marginTop: 12 }}>
                  {authMode === 'signin' ? (
                    <button
                      className="ft-link-btn"
                      type="button"
                      onClick={() => {
                        setAuthMode('register');
                        setError(null);
                        setInfoMessage(null);
                      }}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: '#60A5FA',
                        fontSize: 13,
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                    >
                      New to FinTrack? Create an account
                    </button>
                  ) : (
                    <button
                      className="ft-link-btn"
                      type="button"
                      onClick={() => {
                        setAuthMode('signin');
                        setError(null);
                        setInfoMessage(null);
                      }}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: '#60A5FA',
                        fontSize: 13,
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                    >
                      Already have an account? Sign in
                    </button>
                  )}
                </div>
              )}

              {/* Legal & Government Compliance Footer */}
              <div style={{ textAlign: 'center', marginTop: 10, fontSize: 10, color: '#94A3B8', lineHeight: 1.5, maxWidth: '100%' }}>
                <div>By continuing, you agree to FinTrack&apos;s</div>
                <div>
                  <button
                    type="button"
                    onClick={() => setLegalModal({ open: true, tab: 'terms' })}
                    style={{ background: 'none', border: 'none', padding: 0, color: '#818CF8', fontSize: 10, fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}
                  >
                    Terms &amp; Conditions
                  </button>{' '}
                  and{' '}
                  <button
                    type="button"
                    onClick={() => setLegalModal({ open: true, tab: 'privacy' })}
                    style={{ background: 'none', border: 'none', padding: 0, color: '#818CF8', fontSize: 10, fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}
                  >
                    Privacy Policy (DPDP 2023)
                  </button>
                  .
                </div>
              </div>

              {/* Demo Account Access Tip (Hidden from UI, kept intact for future use) */}
              {false && activeTab === 'user' && (
                <div
                  style={{
                    marginTop: 20,
                    padding: '12px 16px',
                    background: 'rgba(255, 255, 255, 0.02)',
                    border: '1px solid #1A2234',
                    borderRadius: 10,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center'
                  }}
                >
                  <div style={{ fontSize: 12, color: '#94A3B8' }}>
                    <span>Explore instant demo account without registration</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleDemoLogin}
                    style={{
                      background: 'rgba(99, 102, 241, 0.15)',
                      border: '1px solid rgba(99, 102, 241, 0.3)',
                      color: '#818CF8',
                      padding: '6px 12px',
                      borderRadius: 6,
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 4
                    }}
                  >
                    <Sparkles size={12} />
                    <span>Try Demo</span>
                  </button>
                </div>
              )}
            </form>
          )}
      </div>
      </div>

      {/* MODAL: Account Locked Warning */}
      {lockModal.isOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.75)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
            zIndex: 1000
          }}
        >
          <div
            style={{
              background: '#131824',
              border: '1px solid #EF4444',
              borderRadius: 16,
              padding: 28,
              maxWidth: 460,
              width: '100%',
              boxShadow: '0 20px 50px rgba(0, 0, 0, 0.8)'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
              <div
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 12,
                  background: 'rgba(239, 68, 68, 0.15)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#EF4444'
                }}
              >
                <AlertCircle size={24} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#F8FAFC' }}>
                  Account Locked
                </h3>
                <span style={{ fontSize: 12, color: '#F87171', fontWeight: 600 }}>
                  {lockModal.lockType === 'TEMP'
                    ? 'Temporary Access Lock'
                    : lockModal.lockType === 'PERMANENT'
                    ? 'Permanent Administrative Lock'
                    : 'Account Restricted'}
                </span>
              </div>
            </div>

            <p style={{ fontSize: 13, color: '#CBD5E1', lineHeight: 1.6, marginBottom: 16 }}>
              {lockModal.message || 'Your account access has been restricted by the administrator.'}
            </p>

            {lockModal.lockReason && (
              <div
                style={{
                  background: 'rgba(239, 68, 68, 0.12)',
                  border: '1px solid rgba(239, 68, 68, 0.35)',
                  padding: '12px 14px',
                  borderRadius: 10,
                  fontSize: 13,
                  color: '#FCA5A5',
                  marginBottom: 16,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#EF4444' }}>
                  Lock Reason / Description:
                </div>
                <div style={{ fontSize: 13.5, fontWeight: 600, color: '#FFFFFF', wordBreak: 'break-word', lineHeight: 1.5 }}>
                  {lockModal.lockReason}
                </div>
              </div>
            )}

            {lockModal.lockUntil && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 12,
                  color: '#94A3B8',
                  marginBottom: 20
                }}
              >
                <Clock size={14} style={{ color: '#F59E0B' }} />
                <span>Automatic Unlock Scheduled: <strong>{new Date(lockModal.lockUntil).toLocaleString()}</strong></span>
              </div>
            )}

            <button
              type="button"
              onClick={() => setLockModal({ isOpen: false })}
              style={{
                width: '100%',
                padding: '12px',
                borderRadius: 8,
                border: 'none',
                background: '#1E2638',
                color: '#FFF',
                fontWeight: 700,
                fontSize: 13,
                cursor: 'pointer'
              }}
            >
              Understood
            </button>
          </div>
        </div>
      )}

      {/* MODAL: Maintenance Notice */}
      {maintenanceModal.isOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.75)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
            zIndex: 1000
          }}
        >
          <div
            style={{
              background: '#131824',
              border: '1px solid #F59E0B',
              borderRadius: 16,
              padding: 28,
              maxWidth: 460,
              width: '100%',
              boxShadow: '0 20px 50px rgba(0, 0, 0, 0.8)'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
              <div
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 12,
                  background: 'rgba(245, 158, 11, 0.15)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#F59E0B'
                }}
              >
                <AlertTriangle size={24} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#F8FAFC' }}>
                  Scheduled Maintenance Underway
                </h3>
                <span style={{ fontSize: 12, color: '#FCD34D', fontWeight: 600 }}>System Optimization Window</span>
              </div>
            </div>

            <p style={{ fontSize: 13, color: '#CBD5E1', lineHeight: 1.6, marginBottom: 16 }}>
              {maintenanceModal.message}
            </p>

            {maintenanceModal.endTime && (
              <div
                style={{
                  background: 'rgba(245, 158, 11, 0.1)',
                  border: '1px solid rgba(245, 158, 11, 0.3)',
                  padding: '10px 14px',
                  borderRadius: 8,
                  fontSize: 13,
                  color: '#FCD34D',
                  marginBottom: 20
                }}
              >
                Expected Completion: <strong>{maintenanceModal.endTime}</strong>
              </div>
            )}

            <button
              type="button"
              onClick={() => setMaintenanceModal({ isOpen: false })}
              style={{
                width: '100%',
                padding: '12px',
                borderRadius: 8,
                border: 'none',
                background: '#1E2638',
                color: '#FFF',
                fontWeight: 700,
                fontSize: 13,
                cursor: 'pointer'
              }}
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* ALERT: Demo Session Expired */}
      {demoExpiredAlert && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.8)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
            zIndex: 1000
          }}
        >
          <div
            style={{
              background: '#131824',
              border: '1px solid #3B82F6',
              borderRadius: 16,
              padding: 28,
              maxWidth: 440,
              width: '100%',
              textAlign: 'center'
            }}
          >
            <div
              style={{
                width: 52,
                height: 52,
                borderRadius: '50%',
                background: 'rgba(59, 130, 246, 0.15)',
                color: '#3B82F6',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto 16px'
              }}
            >
              <Clock size={28} />
            </div>

            <h3 style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 800, color: '#FFF' }}>
              Demo Session Expired
            </h3>
            <p style={{ fontSize: 13, color: '#94A3B8', lineHeight: 1.6, marginBottom: 24 }}>
              Your 5-minute demo preview session has concluded. You can log into the demo again or register for a free permanent account!
            </p>

            <div style={{ display: 'flex', gap: 12 }}>
              <button
                type="button"
                onClick={async () => {
                  setDemoExpiredAlert(false);
                  await handleDemoLogin();
                }}
                style={{
                  flex: 1,
                  padding: '12px',
                  borderRadius: 8,
                  border: '1px solid #2A364F',
                  background: '#1E2638',
                  color: '#FFF',
                  fontWeight: 600,
                  fontSize: 13,
                  cursor: 'pointer'
                }}
              >
                Restart Demo
              </button>

              <button
                type="button"
                onClick={() => {
                  setDemoExpiredAlert(false);
                  setActiveTab('user');
                  setAuthMode('register');
                }}
                style={{
                  flex: 1,
                  padding: '12px',
                  borderRadius: 8,
                  border: 'none',
                  background: '#3B82F6',
                  color: '#FFF',
                  fontWeight: 700,
                  fontSize: 13,
                  cursor: 'pointer'
                }}
              >
                Sign Up Free
              </button>
            </div>
          </div>
        </div>
      )}
      <LegalModal
        isOpen={legalModal.open}
        initialTab={legalModal.tab}
        onClose={() => setLegalModal(prev => ({ ...prev, open: false }))}
      />
    </div>
  );
};
