import React, { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import api from '../services/api';
import { seedDemoBudgetData } from '../services/demoBudgetSeed';
import { yearService } from '../services/yearService';

export interface User {
  id: number;
  email: string;
  name: string;
  phone?: string;
  photo?: string;
  age?: number;
  gender?: string;
  isVerified?: boolean;
  role?: string; // 'USER' | 'ADMIN' | 'SUPER_ADMIN'
  status?: string;
  lockType?: string;
  lockUntil?: string;
  lockReason?: string;
  isLocked?: boolean;
  subscriptionTier?: string; // 'FREE' | 'PRO' | 'ENTERPRISE'
  cardLimit?: number;
  canAccessDashboard?: boolean;
  canAccessReports?: boolean;
  canEditSettings?: boolean;
  isReadOnly?: boolean;
  lastLoginAt?: string;
  lastLogoutAt?: string;
  lastActivityAt?: string;
  isOnline?: boolean;
  loginCount?: number;
  mustChangePassword?: boolean;
  isTemporaryPassword?: boolean;
  temporaryPasswordExpiresAt?: string;
  parentUserId?: number;
  parentUserEmail?: string;
  memberPermission?: 'VIEW_ONLY' | 'CAN_EDIT';
  isMember?: boolean;
  twoFactorEnabled?: boolean;
}

export interface MaintenanceInfo {
  active: boolean;
  message: string;
  startTime?: string;
  endTime?: string;
}

export interface LoginResult {
  success: boolean;
  requiresVerification?: boolean;
  requiresTwoFactor?: boolean;
  twoFactorToken?: string;
  requiresCaptcha?: boolean;
  captchaQuestion?: string;
  captchaToken?: string;
  identifier?: string;
  devOtp?: string;
  message?: string;
  unregistered?: boolean;
  isLocked?: boolean;
  lockType?: string;
  lockUntil?: string;
  lockReason?: string;
  isMaintenance?: boolean;
  maintenanceMessage?: string;
  maintenanceEnd?: string;
  mustChangePassword?: boolean;
  isTemporaryPassword?: boolean;
  role?: string;
}

export interface LockInfo {
  isLocked: boolean;
  lockType?: string;
  lockUntil?: string;
  lockReason?: string;
}

export const checkIsUserLocked = (u: User | null): LockInfo => {
  if (!u) return { isLocked: false };
  if (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN') return { isLocked: false };

  const lType = (u.lockType || 'NONE').toUpperCase();
  const reason = u.lockReason || 'Account restricted by administrator.';

  if (lType === 'TEMP') {
    if (u.lockUntil) {
      const untilDate = new Date(u.lockUntil);
      if (!isNaN(untilDate.getTime())) {
        if (untilDate.getTime() > Date.now()) {
          return { isLocked: true, lockType: 'TEMP', lockUntil: u.lockUntil, lockReason: reason };
        } else {
          return { isLocked: false, lockType: 'NONE' };
        }
      }
    }
    return { isLocked: true, lockType: 'TEMP', lockReason: reason };
  }

  if (lType === 'FULL' || lType === 'PERMANENT' || u.status === 'LOCKED' || u.status === 'SUSPENDED' || u.isLocked) {
    return { isLocked: true, lockType: lType !== 'NONE' ? lType : 'FULL', lockReason: reason };
  }

  return { isLocked: false };
};

interface AuthContextType {
  user: User | null;
  loading: boolean;
  maintenanceInfo: MaintenanceInfo | null;
  demoTimeRemaining: number | null; // seconds remaining in demo session
  isAdmin: boolean;
  login: (email: string, pass: string, loginPortal?: "USER" | "ADMIN", captcha?: { answer: string; token: string }) => Promise<LoginResult>;
  completeExternalLogin: (data: any) => Promise<LoginResult>;
  verifyTwoFactorLogin: (params: { twoFactorToken: string; totpCode?: string; backupCode?: string }) => Promise<LoginResult>;
  resetPasswordWithBackup: (params: { email: string; backupCode: string; newPassword: string }) => Promise<{ success: boolean; message?: string; backupCodesRemaining?: number }>;
  sendRegistrationOtp: (email: string) => Promise<{ success: boolean; devOtp?: string; message?: string }>;
  verifyRegistrationOtp: (params: { email: string; otp: string; password: string; name?: string }) => Promise<void>;
  verifyExistingAccount: (email: string, otp: string) => Promise<void>;
  resendOtp: (email: string, purpose?: string) => Promise<{ devOtp?: string; message?: string }>;
  loginDemo: () => Promise<LoginResult>;
  logout: () => Promise<void>;
  updateUser: (data: Partial<User>) => void;
  refreshUserData: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [maintenanceInfo, setMaintenanceInfo] = useState<MaintenanceInfo | null>(null);
  const [demoTimeRemaining, setDemoTimeRemaining] = useState<number | null>(null);

  useEffect(() => {
    checkUser();
    checkMaintenance();
    const interval = setInterval(checkMaintenance, 30000); // Check maintenance every 30s
    return () => clearInterval(interval);
  }, []);

  // Demo auto-logout session timer (5 minutes = 300 seconds)
  useEffect(() => {
    if (user && user.email === 'demo@fintrack.io') {
      const storedStartTime = sessionStorage.getItem('fintrack_demo_start');
      let startTime = storedStartTime ? parseInt(storedStartTime, 10) : Date.now();
      if (!storedStartTime) {
        sessionStorage.setItem('fintrack_demo_start', String(startTime));
      }

      const DEMO_DURATION = 300; // 5 minutes in seconds

      const timer = setInterval(() => {
        const elapsed = Math.floor((Date.now() - startTime) / 1000);
        const remaining = DEMO_DURATION - elapsed;

        if (remaining <= 0) {
          clearInterval(timer);
          setDemoTimeRemaining(0);
          sessionStorage.removeItem('fintrack_demo_start');
          logout();
          window.dispatchEvent(new CustomEvent('fintrack-demo-expired'));
        } else {
          setDemoTimeRemaining(remaining);
        }
      }, 1000);

      return () => clearInterval(timer);
    } else {
      setDemoTimeRemaining(null);
      sessionStorage.removeItem('fintrack_demo_start');
    }
  }, [user?.email]);

  const checkMaintenance = async () => {
    try {
      const res = await api.get('/system/maintenance');
      if (res.data?.success && res.data.data) {
        setMaintenanceInfo(res.data.data);
      }
    } catch {}
  };

  const refreshUserData = async () => {
    try {
      const res = await api.get('/auth/me');
      if (res.data && res.data.user) {
        let currentUser: User = res.data.user;
        if (res.data.isLocked !== undefined) currentUser.isLocked = res.data.isLocked;
        if (res.data.lockType) currentUser.lockType = res.data.lockType;
        if (res.data.lockUntil !== undefined) currentUser.lockUntil = res.data.lockUntil;
        if (res.data.lockReason !== undefined) currentUser.lockReason = res.data.lockReason;
        const profRes = await api.get('/profile').catch(() => null);
        if (profRes?.data?.success && profRes.data.data) {
          if (profRes.data.data.name) currentUser.name = profRes.data.data.name;
          if (profRes.data.data.photo) currentUser.photo = profRes.data.data.photo;
        }
        setUser(currentUser);
      }
    } catch {}
  };

  const checkUser = async () => {
    const token = localStorage.getItem('token');
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }

    try {
      const res = await api.get('/auth/me');
      if (res.data && res.data.user) {
        let currentUser: User = res.data.user;
        if (res.data.isLocked !== undefined) currentUser.isLocked = res.data.isLocked;
        if (res.data.lockType) currentUser.lockType = res.data.lockType;
        if (res.data.lockUntil !== undefined) currentUser.lockUntil = res.data.lockUntil;
        if (res.data.lockReason !== undefined) currentUser.lockReason = res.data.lockReason;
        const profRes = await api.get('/profile').catch(() => null);
        if (profRes?.data?.success && profRes.data.data) {
          if (profRes.data.data.name) currentUser.name = profRes.data.data.name;
          if (profRes.data.data.photo) currentUser.photo = profRes.data.data.photo;
        }
        if (currentUser.email === 'demo@fintrack.io') {
          seedDemoBudgetData();
        }
        yearService.resetToCurrentYear();
        localStorage.setItem('fintrack_user_cache', JSON.stringify(currentUser));
        setUser(currentUser);
      } else {
        localStorage.removeItem('fintrack_user_cache');
        setUser(null);
      }
    } catch {
      localStorage.removeItem('fintrack_user_cache');
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  const loginDemo = async (): Promise<LoginResult> => {
    setLoading(true);
    try {
      let res: any = null;
      try {
        res = await api.post('/auth/login', { email: 'demo@fintrack.io', password: 'password123' });
      } catch (err: any) {
        const d = err.response?.data;
        if (d?.isLocked) {
          return {
            success: false,
            isLocked: true,
            lockType: d.lockType,
            lockUntil: d.lockUntil,
            lockReason: d.lockReason,
            message: d.error || d.message || (d.lockReason ? `Demo account is locked: ${d.lockReason}` : 'This demo account has been locked by the administrator.')
          };
        }
        if (d?.unregistered || err.response?.status === 404) {
          try {
            res = await api.post('/auth/register', { email: 'demo@fintrack.io', password: 'password123' });
          } catch (regErr: any) {
            const regD = regErr.response?.data;
            if (regD?.isLocked) {
              return {
                success: false,
                isLocked: true,
                lockType: regD.lockType,
                lockUntil: regD.lockUntil,
                lockReason: regD.lockReason,
                message: regD.error || regD.message || regD.lockReason
              };
            }
            return {
              success: false,
              message: regD?.error || regD?.message || 'Failed to create demo account'
            };
          }
        } else {
          return {
            success: false,
            message: d?.error || d?.message || 'Demo login failed'
          };
        }
      }

      if (res?.data?.success) {
        if (res.data.token) localStorage.setItem('token', res.data.token);
        let userData: User = res.data.user;
        const profRes = await api.get('/profile').catch(() => null);
        if (profRes?.data?.success && profRes.data.data) {
          if (profRes.data.data.name) userData.name = profRes.data.data.name;
          if (profRes.data.data.photo) userData.photo = profRes.data.data.photo;
        }
        sessionStorage.setItem('fintrack_demo_start', String(Date.now()));
        seedDemoBudgetData(true);
        yearService.resetToCurrentYear();
        localStorage.setItem('fintrack_user_cache', JSON.stringify(userData));
        setUser(userData);
        return { success: true, role: userData.role };
      }

      const d = res?.data;
      if (d?.isLocked) {
        return {
          success: false,
          isLocked: true,
          lockType: d.lockType,
          lockUntil: d.lockUntil,
          lockReason: d.lockReason,
          message: d.error || d.message || d.lockReason
        };
      }

      return {
        success: false,
        message: d?.error || d?.message || 'Demo login failed'
      };
    } finally {
      setLoading(false);
    }
  };

  const updateUser = (data: Partial<User>) => {
    setUser(prev => {
      if (!prev) return null;
      const updated = { ...prev, ...data };
      try {
        localStorage.setItem('fintrack_user_cache', JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  const login = async (
    email: string,
    pass: string,
    loginPortal?: "USER" | "ADMIN",
    captcha?: { answer: string; token: string }
  ): Promise<LoginResult> => {
    try {
      const res = await api.post('/auth/login', {
        email: email.trim().toLowerCase(),
        password: pass,
        loginPortal: loginPortal,
        ...(captcha ? { captchaAnswer: captcha.answer, captchaToken: captcha.token } : {})
      });

      if (res.data?.requiresVerification) {
        return {
          success: false,
          requiresVerification: true,
          identifier: res.data.identifier || email,
          devOtp: res.data.devOtp,
          message: res.data.message
        };
      }

      if (res.data?.requiresTwoFactor) {
        return {
          success: false,
          requiresTwoFactor: true,
          twoFactorToken: res.data.twoFactorToken,
          identifier: res.data.identifier || email,
          message: res.data.message
        };
      }

      if (res.data && res.data.success) {
        if (res.data.token) localStorage.setItem('token', res.data.token);
        let userData: User = res.data.user;
        if (res.data.mustChangePassword || res.data.isTemporaryPassword) {
          userData.mustChangePassword = true;
          userData.isTemporaryPassword = true;
        }
        yearService.resetToCurrentYear();
        localStorage.setItem('fintrack_user_cache', JSON.stringify(userData));
        setUser(userData);
        // Non-blocking profile sync in background
        api.get('/profile').then((profRes) => {
          if (profRes?.data?.success && profRes.data.data) {
            const p = profRes.data.data;
            setUser((prev) => {
              if (!prev) return prev;
              const merged = { ...prev, name: p.name || prev.name, photo: p.photo || prev.photo };
              localStorage.setItem('fintrack_user_cache', JSON.stringify(merged));
              return merged;
            });
          }
        }).catch(() => {});
        return { success: true };
      }

      return {
        success: false,
        message: res.data?.error || res.data?.message || 'Login failed'
      };
    } catch (err: any) {
      const d = err.response?.data;
      if (d) {
        return {
          success: false,
          unregistered: d.unregistered,
          isLocked: d.isLocked,
          lockType: d.lockType,
          lockUntil: d.lockUntil,
          lockReason: d.lockReason,
          isMaintenance: d.isMaintenance,
          maintenanceMessage: d.maintenanceMessage,
          maintenanceEnd: d.maintenanceEnd,
          requiresCaptcha: d.requiresCaptcha,
          captchaQuestion: d.captchaQuestion,
          captchaToken: d.captchaToken,
          message: d.error || d.message || err.message
        };
      }
      return {
        success: false,
        message: err.message || 'Login failed'
      };
    }
  };

  const completeExternalLogin = async (data: any): Promise<LoginResult> => {
    if (data?.requiresTwoFactor) {
      return {
        success: false,
        requiresTwoFactor: true,
        twoFactorToken: data.twoFactorToken,
        identifier: data.identifier,
        message: data.message
      };
    }
    if (data && data.success) {
      if (data.token) localStorage.setItem('token', data.token);
      const userData: User = data.user;
      yearService.resetToCurrentYear();
      localStorage.setItem('fintrack_user_cache', JSON.stringify(userData));
      setUser(userData);
      return { success: true };
    }
    return { success: false, message: data?.error || 'Authentication failed' };
  };

  const verifyTwoFactorLogin = async (params: {
    twoFactorToken: string;
    totpCode?: string;
    backupCode?: string;
  }): Promise<LoginResult> => {
    try {
      const res = await api.post('/auth/verify-2fa-login', params);
      if (res.data && res.data.success) {
        if (res.data.token) localStorage.setItem('token', res.data.token);
        const userData: User = res.data.user;
        if (res.data.mustChangePassword || res.data.isTemporaryPassword) {
          userData.mustChangePassword = true;
          userData.isTemporaryPassword = true;
        }
        yearService.resetToCurrentYear();
        localStorage.setItem('fintrack_user_cache', JSON.stringify(userData));
        setUser(userData);
        return { success: true };
      }
      return {
        success: false,
        message: res.data?.error || res.data?.message || '2FA verification failed'
      };
    } catch (err: any) {
      return {
        success: false,
        message: err.response?.data?.error || err.response?.data?.message || err.message || 'Invalid verification code'
      };
    }
  };

  const resetPasswordWithBackup = async (params: {
    email: string;
    backupCode: string;
    newPassword: string;
  }) => {
    try {
      const res = await api.post('/auth/reset-password-backup', {
        email: params.email.trim().toLowerCase(),
        backupCode: params.backupCode.trim(),
        newPassword: params.newPassword
      });
      return {
        success: Boolean(res.data?.success),
        message: res.data?.message,
        backupCodesRemaining: res.data?.backupCodesRemaining
      };
    } catch (err: any) {
      throw new Error(err.response?.data?.error || err.message || 'Password reset failed');
    }
  };

  const sendRegistrationOtp = async (email: string) => {
    const res = await api.post('/auth/send-registration-otp', {
      email: email.trim().toLowerCase()
    });
    if (res.data && res.data.success) {
      return {
        success: true,
        devOtp: res.data.devOtp,
        message: res.data.message
      };
    } else {
      throw new Error(res.data?.error || 'Failed to send verification code');
    }
  };

  const verifyRegistrationOtp = async (params: {
    email: string;
    otp: string;
    password: string;
    name?: string;
  }) => {
    const res = await api.post('/auth/verify-registration-otp', {
      email: params.email.trim().toLowerCase(),
      otp: params.otp.trim(),
      password: params.password,
      name: params.name?.trim()
    });

    if (res.data && res.data.success) {
      if (res.data.token) localStorage.setItem('token', res.data.token);
      let userData: User = res.data.user;
      if (params.name) {
        await api.put('/profile', { name: params.name }).catch(() => null);
        userData.name = params.name;
      }
      yearService.resetToCurrentYear();
      setUser(userData);
    } else {
      throw new Error(res.data?.error || 'Verification failed');
    }
  };

  const verifyExistingAccount = async (email: string, otp: string) => {
    const res = await api.post('/auth/verify-existing-account', {
      email: email.trim().toLowerCase(),
      otp: otp.trim()
    });

    if (res.data && res.data.success) {
      if (res.data.token) localStorage.setItem('token', res.data.token);
      let userData: User = res.data.user;
      setUser(userData);
    } else {
      throw new Error(res.data?.error || 'Failed to verify account');
    }
  };

  const resendOtp = async (email: string, purpose?: string) => {
    const res = await api.post('/auth/resend-otp', {
      email: email.trim().toLowerCase(),
      purpose
    });
    if (res.data && res.data.success) {
      return {
        devOtp: res.data.devOtp,
        message: res.data.message
      };
    } else {
      throw new Error(res.data?.error || 'Failed to resend verification code');
    }
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout').catch(() => null);
    } catch {}
    localStorage.removeItem('token');
    localStorage.removeItem('fintrack_user_cache');
    sessionStorage.removeItem('fintrack_demo_start');
    yearService.resetToCurrentYear();
    setUser(null);
  };

  const isAdmin = Boolean(
    user?.role && (user.role.toUpperCase() === 'ADMIN' || user.role.toUpperCase() === 'SUPER_ADMIN')
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        maintenanceInfo,
        demoTimeRemaining,
        isAdmin,
        login,
        completeExternalLogin,
        verifyTwoFactorLogin,
        resetPasswordWithBackup,
        sendRegistrationOtp,
        verifyRegistrationOtp,
        verifyExistingAccount,
        resendOtp,
        loginDemo,
        logout,
        updateUser,
        refreshUserData
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
