import { db, ensureDatabaseOpen } from '@/database/MotherDatabase';
import type { CommunityMessageDbRecord } from '@/database/schema';
import {
  AuthorizationError,
  type AccessActor,
} from '@/repositories/accessControl';

export const SHARED_ASHA_COMMUNITY_CONVERSATION_ID = 'ASHA-COMMUNITY-MAIN';

function assertAshaOrSupervisorActor(actor: AccessActor | null | undefined): void {
  if (!actor || !actor.actorId) {
    throw new AuthorizationError(
      'Authentication required to access ASHA Community.',
      'UNAUTHORIZED'
    );
  }
  if (
    actor.role !== 'ASHA_WORKER' &&
    actor.role !== 'SUPERVISOR' &&
    actor.role !== 'ADMIN'
  ) {
    throw new AuthorizationError(
      'Access denied: ASHA Community is restricted to authenticated ASHA workers and authorized supervisors.',
      'FORBIDDEN'
    );
  }
}

export const communityRepository = {
  async getCommunityMessages(
    conversationId: string = SHARED_ASHA_COMMUNITY_CONVERSATION_ID,
    actor: AccessActor
  ): Promise<CommunityMessageDbRecord[]> {
    assertAshaOrSupervisorActor(actor);
    await ensureDatabaseOpen();

    const list = await db.communityMessages
      .where('conversationId')
      .equals(conversationId)
      .toArray();

    return list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  },

  async sendCommunityMessage(
    input: {
      messageText: string;
      senderName: string;
      conversationId?: string;
      simulateFailure?: boolean;
    },
    actor: AccessActor
  ): Promise<CommunityMessageDbRecord> {
    assertAshaOrSupervisorActor(actor);
    await ensureDatabaseOpen();

    const trimmedText = input.messageText.trim();
    if (!trimmedText) {
      throw new Error('Cannot send an empty community message.');
    }

    const conversationId =
      input.conversationId ?? SHARED_ASHA_COMMUNITY_CONVERSATION_ID;
    const nowIso = new Date().toISOString();

    return db.transaction('rw', db.communityMessages, async () => {
      const existingCount = await db.communityMessages.count();
      let seq = existingCount + 1;
      let messageId = `MSG-${new Date().getFullYear()}-${String(seq).padStart(4, '0')}`;
      while (
        (await db.communityMessages
          .where('messageId')
          .equals(messageId)
          .count()) > 0
      ) {
        seq += 1;
        messageId = `MSG-${new Date().getFullYear()}-${String(seq).padStart(4, '0')}`;
      }

      // Sender identity is ALWAYS derived from authenticated AccessActor, never client-spoofed.
      const record: CommunityMessageDbRecord = {
        messageId,
        conversationId,
        senderAshaWorkerId: actor.actorId,
        senderName: input.senderName.trim() || actor.actorId,
        messageText: trimmedText,
        createdAt: nowIso,
        deliveryStatus: input.simulateFailure ? 'failed' : 'sent-local',
        isSynthetic: false,
      };

      const id = await db.communityMessages.add(record);
      return { ...record, id };
    });
  },

  async retryFailedMessage(
    messageId: string,
    actor: AccessActor
  ): Promise<CommunityMessageDbRecord> {
    assertAshaOrSupervisorActor(actor);
    await ensureDatabaseOpen();

    return db.transaction('rw', db.communityMessages, async () => {
      const existing = await db.communityMessages
        .where('messageId')
        .equals(messageId)
        .first();
      if (!existing) {
        throw new Error('Community message not found.');
      }
      if (existing.senderAshaWorkerId !== actor.actorId) {
        throw new AuthorizationError(
          'Only the original sender can retry this message.',
          'FORBIDDEN'
        );
      }

      const updated: CommunityMessageDbRecord = {
        ...existing,
        deliveryStatus: 'sent-local',
      };
      await db.communityMessages.put(updated);
      return updated;
    });
  },

  async upsertMirroredMessage(
    record: CommunityMessageDbRecord,
    actor: AccessActor
  ): Promise<void> {
    assertAshaOrSupervisorActor(actor);
    await ensureDatabaseOpen();

    await db.transaction('rw', db.communityMessages, async () => {
      const existing = await db.communityMessages
        .where('messageId')
        .equals(record.messageId)
        .first();
      if (existing) {
        await db.communityMessages.put({
          ...existing,
          ...record,
          id: existing.id,
        });
      } else {
        await db.communityMessages.add(record);
      }
    });
  },
};
