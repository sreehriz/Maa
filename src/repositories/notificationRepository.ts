import { db, ensureDatabaseOpen } from '@/database/MotherDatabase';
import type { NotificationDbRecord } from '@/database/schema';

export const notificationRepository = {
  async listByUser(
    userId: string,
    userRole: NotificationDbRecord['userRole']
  ): Promise<NotificationDbRecord[]> {
    await ensureDatabaseOpen();
    const list = await db.notifications
      .where('userId')
      .equals(userId)
      .toArray();
    return list
      .filter((item) => item.userRole === userRole)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async createNotification(
    input: Omit<NotificationDbRecord, 'id' | 'createdAt'>
  ): Promise<NotificationDbRecord> {
    await ensureDatabaseOpen();
    const record: NotificationDbRecord = {
      ...input,
      createdAt: new Date().toISOString(),
    };
    const id = await db.notifications.add(record);
    return { ...record, id };
  },

  async markAsRead(id: number, userId: string): Promise<void> {
    await ensureDatabaseOpen();
    await db.transaction('rw', db.notifications, async () => {
      const existing = await db.notifications.get(id);
      if (!existing || existing.userId !== userId) return;
      await db.notifications.put({ ...existing, isRead: true });
    });
  },
};
