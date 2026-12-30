import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { CardModel } from './cardService';
import type { LoanModel } from './loanService';

const DUE_REMINDER_DATE_KEY = 'fintrack_last_due_notif_date';

let nextNotifId = 1000;

export const mobileNotificationService = {
  isNative(): boolean {
    return Capacitor.isNativePlatform();
  },

  async ensurePermission(): Promise<boolean> {
    if (this.isNative()) {
      try {
        const perm = await LocalNotifications.checkPermissions();
        if (perm.display === 'granted') return true;
        const req = await LocalNotifications.requestPermissions();
        return req.display === 'granted';
      } catch {
        return false;
      }
    }
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'granted') return true;
      if (Notification.permission !== 'denied') {
        const res = await Notification.requestPermission().catch(() => 'denied');
        return res === 'granted';
      }
    }
    return false;
  },

  async sendNow(title: string, body: string): Promise<void> {
    const allowed = await this.ensurePermission();
    if (!allowed) return;

    if (this.isNative()) {
      try {
        nextNotifId = (nextNotifId % 900000) + 1001;
        await LocalNotifications.schedule({
          notifications: [
            {
              id: nextNotifId,
              title,
              body,
              schedule: { at: new Date(Date.now() + 250) },
              smallIcon: 'ic_launcher'
            }
          ]
        });
      } catch {}
      return;
    }

    try {
      new Notification(title, { body, icon: '/favicon.svg' });
    } catch {}
  },

  async notifyTransactionAdded(details?: { type?: string; amount?: number; description?: string; category?: string }): Promise<void> {
    const kind = details?.type ? details.type.charAt(0).toUpperCase() + details.type.slice(1) : 'Transaction';
    const amtText = typeof details?.amount === 'number' && details.amount > 0
      ? `₹${details.amount.toLocaleString('en-IN')}`
      : '';
    const desc = details?.description || details?.category || 'Ledger updated';
    const body = amtText ? `${kind} of ${amtText} recorded (${desc}).` : `${kind} recorded (${desc}).`;
    await this.sendNow(`FinTrack • ${kind} Added`, body);
  },

  async checkAndNotifyUpcomingDues(cards: CardModel[], loans: LoanModel[]): Promise<void> {
    const today = new Date();
    const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    try {
      if (localStorage.getItem(DUE_REMINDER_DATE_KEY) === todayKey) {
        return; // Already notified today
      }
    } catch {}

    const todayDay = today.getDate();
    const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
    const dueReminders: string[] = [];

    const daysUntil = (targetDay: number) => {
      if (targetDay >= todayDay) return targetDay - todayDay;
      return (daysInMonth - todayDay) + targetDay;
    };

    cards.forEach(card => {
      const dueDay = Number(card.dueDay);
      if (!dueDay) return;
      const diff = daysUntil(dueDay);
      if (diff >= 0 && diff <= 3) {
        const when = diff === 0 ? 'TODAY' : diff === 1 ? 'tomorrow' : `in ${diff} days`;
        dueReminders.push(`${card.name} bill due ${when}`);
      }
    });

    loans.forEach(loan => {
      if (loan.status === 'closed') return;
      const dueDay = Number(loan.dueDay);
      if (!dueDay) return;
      const diff = daysUntil(dueDay);
      if (diff >= 0 && diff <= 3) {
        const when = diff === 0 ? 'TODAY' : diff === 1 ? 'tomorrow' : `in ${diff} days`;
        dueReminders.push(`${loan.name} EMI due ${when}`);
      }
    });

    if (dueReminders.length > 0) {
      try {
        localStorage.setItem(DUE_REMINDER_DATE_KEY, todayKey);
      } catch {}
      const preview = dueReminders.slice(0, 3).join(' • ');
      const extra = dueReminders.length > 3 ? ` (+${dueReminders.length - 3} more)` : '';
      await this.sendNow('FinTrack • Upcoming Due Reminder', `${preview}${extra}`);
    }
  }
};
