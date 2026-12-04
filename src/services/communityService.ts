import type { CommunityMessageDbRecord } from '@/database/schema';
import { getSupabaseClient, isSupabaseConfigured } from '@/lib/supabaseClient';
import { AuthorizationError, type AccessActor } from '@/repositories/accessControl';
import {
  communityRepository,
  SHARED_ASHA_COMMUNITY_CONVERSATION_ID,
} from '@/repositories/communityRepository';
import type {
  CommunityConnectionState,
  CommunityMessage,
  CommunitySenderRole,
  CommunitySyncBackend,
} from '@/types/community';

const COMMUNITY_STORAGE_KEY = 'mother:ashaCommunityMessages:v1';
const COMMUNITY_BROADCAST_CHANNEL = 'mother-asha-community-sync';

interface SupabaseCommunityRow {
  id: string;
  conversationId?: string;
  senderId: string;
  senderName: string;
  senderRole?: string;
  content: string;
  createdAt: string;
}

export interface CommunitySubscriptionCallbacks {
  onMessageReceived: (message: CommunityMessage) => void;
  onRefreshRequested: () => void;
  onConnectionChange?: (state: CommunityConnectionState) => void;
}

function assertAuthorizedCommunityActor(
  actor: AccessActor | null | undefined
): void {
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

function mapActorToSenderRole(role: AccessActor['role']): CommunitySenderRole {
  if (role === 'SUPERVISOR') return 'Supervisor';
  if (role === 'ADMIN') return 'Admin';
  return 'ASHA Worker';
}

function normalizeSenderRole(rawRole: unknown): CommunitySenderRole {
  if (rawRole === 'Supervisor' || rawRole === 'Admin') return rawRole;
  return 'ASHA Worker';
}

function fromSupabaseRow(
  row: SupabaseCommunityRow,
  fallbackConversationId: string
): CommunityMessage {
  return {
    id: String(row.id),
    conversationId: row.conversationId || fallbackConversationId,
    senderId: String(row.senderId),
    senderName: String(row.senderName),
    senderRole: normalizeSenderRole(row.senderRole),
    content: String(row.content),
    createdAt: String(row.createdAt),
    deliveryStatus: 'sent',
    backendOrigin: 'supabase-realtime',
  };
}

function fromDexieRecord(rec: CommunityMessageDbRecord): CommunityMessage {
  return {
    id: rec.messageId,
    conversationId: rec.conversationId,
    senderId: rec.senderAshaWorkerId,
    senderName: rec.senderName,
    senderRole: 'ASHA Worker',
    content: rec.messageText,
    createdAt: rec.createdAt,
    deliveryStatus: rec.deliveryStatus,
    backendOrigin: 'local-broadcast-fallback',
  };
}

function toDexieRecord(msg: CommunityMessage): CommunityMessageDbRecord {
  return {
    messageId: msg.id,
    conversationId: msg.conversationId,
    senderAshaWorkerId: msg.senderId,
    senderName: msg.senderName,
    messageText: msg.content,
    createdAt: msg.createdAt,
    deliveryStatus:
      msg.deliveryStatus === 'sent' ? 'sent-local' : msg.deliveryStatus,
    isSynthetic: false,
  };
}

function readLocalFallbackStorage(conversationId: string): CommunityMessage[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(COMMUNITY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CommunityMessage =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.content === 'string' &&
        (item.conversationId || SHARED_ASHA_COMMUNITY_CONVERSATION_ID) ===
          conversationId
    );
  } catch {
    return [];
  }
}

function writeLocalFallbackStorage(messages: CommunityMessage[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(COMMUNITY_STORAGE_KEY, JSON.stringify(messages));
  } catch {
    // Ignore storage quota issues cleanly
  }
}

function mergeAndSortMessages(lists: CommunityMessage[][]): CommunityMessage[] {
  const byId = new Map<string, CommunityMessage>();
  for (const list of lists) {
    for (const msg of list) {
      const existing = byId.get(msg.id);
      if (!existing || msg.deliveryStatus !== 'failed') {
        byId.set(msg.id, msg);
      }
    }
  }
  return Array.from(byId.values()).sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt)
  );
}

function createLocalMessageId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `MSG-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}

function broadcastLocalEvent(message: CommunityMessage): void {
  if (typeof BroadcastChannel === 'undefined') return;
  try {
    const channel = new BroadcastChannel(COMMUNITY_BROADCAST_CHANNEL);
    channel.postMessage({ type: 'COMMUNITY_MESSAGE_UPSERT', payload: message });
    channel.close();
  } catch {
    // Fallback remains active via localStorage `storage` event
  }
}

export const communityService = {
  getSyncBackend(): CommunitySyncBackend {
    return isSupabaseConfigured()
      ? 'supabase-realtime'
      : 'local-broadcast-fallback';
  },

  async getMessages(
    actor: AccessActor,
    conversationId: string = SHARED_ASHA_COMMUNITY_CONVERSATION_ID
  ): Promise<CommunityMessage[]> {
    assertAuthorizedCommunityActor(actor);

    const supabase = getSupabaseClient();
    if (supabase) {
      const { data, error } = await supabase
        .from('asha_community_messages')
        .select('id, "conversationId", "senderId", "senderName", "senderRole", content, "createdAt"')
        .eq('conversationId', conversationId)
        .order('createdAt', { ascending: true });

      if (!error && Array.isArray(data)) {
        const mapped = (data as SupabaseCommunityRow[]).map((row) =>
          fromSupabaseRow(row, conversationId)
        );
        // Keep local Dexie read cache updated cleanly for offline fallback reads
        for (const msg of mapped) {
          await communityRepository.upsertMirroredMessage(
            toDexieRecord(msg),
            actor
          );
        }
        return mapped;
      }

      if (error && (typeof navigator === 'undefined' || navigator.onLine)) {
        throw new Error(
          `Unable to load Supabase community messages: ${error.message}`
        );
      }
    }

    // Local fallback (or offline cache fallback when Supabase is unreachable)
    const dexieRows = await communityRepository.getCommunityMessages(
      conversationId,
      actor
    );
    const localRows = readLocalFallbackStorage(conversationId);
    return mergeAndSortMessages([
      dexieRows.map(fromDexieRecord),
      localRows,
    ]);
  },

  async sendMessage(
    content: string,
    senderName: string,
    actor: AccessActor,
    options?: { conversationId?: string; simulateFailure?: boolean }
  ): Promise<CommunityMessage> {
    assertAuthorizedCommunityActor(actor);

    const trimmedContent = content.trim();
    if (!trimmedContent) {
      throw new Error('Cannot send an empty community message.');
    }

    const conversationId =
      options?.conversationId ?? SHARED_ASHA_COMMUNITY_CONVERSATION_ID;
    const senderRole = mapActorToSenderRole(actor.role);
    const cleanSenderName = senderName.trim() || actor.actorId;

    const supabase = getSupabaseClient();
    if (supabase && !options?.simulateFailure) {
      const { data, error } = await supabase
        .from('asha_community_messages')
        .insert({
          conversationId,
          senderId: actor.actorId,
          senderName: cleanSenderName,
          senderRole,
          content: trimmedContent,
        })
        .select('id, "conversationId", "senderId", "senderName", "senderRole", content, "createdAt"')
        .single();

      if (error || !data) {
        throw new Error(
          error?.message ?? 'Failed to publish message to Supabase Realtime.'
        );
      }

      const saved = fromSupabaseRow(
        data as SupabaseCommunityRow,
        conversationId
      );
      await communityRepository.upsertMirroredMessage(
        toDexieRecord(saved),
        actor
      );
      return saved;
    }

    // Local BroadcastChannel + localStorage + IndexedDB fallback
    const localMsg: CommunityMessage = {
      id: createLocalMessageId(),
      conversationId,
      senderId: actor.actorId,
      senderName: cleanSenderName,
      senderRole,
      content: trimmedContent,
      createdAt: new Date().toISOString(),
      deliveryStatus: options?.simulateFailure ? 'failed' : 'sent-local',
      backendOrigin: 'local-broadcast-fallback',
    };

    const existing = readLocalFallbackStorage(conversationId);
    const merged = mergeAndSortMessages([existing, [localMsg]]);
    writeLocalFallbackStorage(merged);
    await communityRepository.upsertMirroredMessage(
      toDexieRecord(localMsg),
      actor
    );

    if (!options?.simulateFailure) {
      broadcastLocalEvent(localMsg);
    }

    return localMsg;
  },

  async retryMessage(
    messageId: string,
    actor: AccessActor
  ): Promise<CommunityMessage> {
    assertAuthorizedCommunityActor(actor);

    const localList = readLocalFallbackStorage(
      SHARED_ASHA_COMMUNITY_CONVERSATION_ID
    );
    const localTarget = localList.find((m) => m.id === messageId);

    if (localTarget) {
      if (localTarget.senderId !== actor.actorId) {
        throw new AuthorizationError(
          'Only the original sender can retry this message.',
          'FORBIDDEN'
        );
      }

      const supabase = getSupabaseClient();
      if (supabase) {
        const sent = await this.sendMessage(
          localTarget.content,
          localTarget.senderName,
          actor,
          { conversationId: localTarget.conversationId }
        );
        const remaining = localList.filter((m) => m.id !== messageId);
        writeLocalFallbackStorage(remaining);
        return sent;
      }

      const updated: CommunityMessage = {
        ...localTarget,
        deliveryStatus: 'sent-local',
      };
      const nextList = mergeAndSortMessages([
        localList.filter((m) => m.id !== messageId),
        [updated],
      ]);
      writeLocalFallbackStorage(nextList);
      await communityRepository.upsertMirroredMessage(
        toDexieRecord(updated),
        actor
      );
      broadcastLocalEvent(updated);
      return updated;
    }

    const retried = await communityRepository.retryFailedMessage(
      messageId,
      actor
    );
    return fromDexieRecord(retried);
  },

  subscribeToMessages(
    actor: AccessActor,
    conversationId: string = SHARED_ASHA_COMMUNITY_CONVERSATION_ID,
    callbacks: CommunitySubscriptionCallbacks
  ): () => void {
    assertAuthorizedCommunityActor(actor);

    const supabase = getSupabaseClient();
    if (supabase) {
      callbacks.onConnectionChange?.('connecting');
      const channel = supabase
        .channel(`asha-community-${conversationId}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'asha_community_messages',
          },
          (payload) => {
            if (payload.eventType === 'INSERT' && payload.new) {
              const incoming = fromSupabaseRow(
                payload.new as SupabaseCommunityRow,
                conversationId
              );
              if (incoming.conversationId === conversationId) {
                callbacks.onMessageReceived(incoming);
              }
            } else {
              callbacks.onRefreshRequested();
            }
          }
        )
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            callbacks.onConnectionChange?.('connected');
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            callbacks.onConnectionChange?.('error');
          } else if (status === 'CLOSED') {
            callbacks.onConnectionChange?.('offline');
          }
        });

      return () => {
        void supabase.removeChannel(channel);
      };
    }

    // Immediate cross-tab BroadcastChannel + localStorage `storage` fallback
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    callbacks.onConnectionChange?.(offline ? 'offline' : 'local-fallback');

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(COMMUNITY_BROADCAST_CHANNEL);
      bc.onmessage = (event: MessageEvent) => {
        const data = event.data as
          | { type?: string; payload?: CommunityMessage }
          | undefined;
        if (
          data?.type === 'COMMUNITY_MESSAGE_UPSERT' &&
          data.payload &&
          data.payload.conversationId === conversationId
        ) {
          callbacks.onMessageReceived(data.payload);
        }
      };
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key === COMMUNITY_STORAGE_KEY) {
        callbacks.onRefreshRequested();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', onStorage);
    }

    return () => {
      if (bc) {
        bc.close();
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', onStorage);
      }
    };
  },
};
