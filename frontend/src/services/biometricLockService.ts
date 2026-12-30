import { registerPlugin, Capacitor } from '@capacitor/core';
import { getActiveUserEmail } from './cardService';

interface BiometricLockPluginInterface {
  isAvailable(): Promise<{ available: boolean; status: number }>;
  authenticate(options?: { title?: string; subtitle?: string }): Promise<{ authenticated: boolean }>;
}

const BiometricLock = registerPlugin<BiometricLockPluginInterface>('BiometricLock');

const getKey = (email?: string) => `fintrack_biometric_lock_${getActiveUserEmail(email)}`;

export const biometricLockService = {
  isNativeAndroid(): boolean {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  },

  isEnabled(email?: string): boolean {
    try {
      return localStorage.getItem(getKey(email)) === 'true';
    } catch {
      return false;
    }
  },

  setEnabled(enabled: boolean, email?: string): void {
    try {
      if (enabled) {
        localStorage.setItem(getKey(email), 'true');
      } else {
        localStorage.removeItem(getKey(email));
      }
    } catch {}
  },

  async isHardwareAvailable(): Promise<boolean> {
    if (!this.isNativeAndroid()) return false;
    try {
      const res = await BiometricLock.isAvailable();
      return Boolean(res?.available);
    } catch {
      return false;
    }
  },

  async authenticate(subtitle = 'Verify with Fingerprint, Face Unlock, or Device PIN'): Promise<boolean> {
    if (!this.isNativeAndroid()) return true;
    try {
      const res = await BiometricLock.authenticate({
        title: 'Unlock FinTrack',
        subtitle
      });
      return Boolean(res?.authenticated);
    } catch {
      return false;
    }
  }
};
