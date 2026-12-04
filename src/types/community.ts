export type CommunitySenderRole = 'ASHA Worker' | 'Supervisor' | 'Admin';

export type CommunityDeliveryStatus =
  | 'sending'
  | 'sent'
  | 'sent-local'
  | 'failed';

export type CommunitySyncBackend =
  | 'supabase-realtime'
  | 'local-broadcast-fallback';

export type CommunityConnectionState =
  | 'connected'
  | 'connecting'
  | 'local-fallback'
  | 'offline'
  | 'error';

export interface CommunityMessage {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  senderRole: CommunitySenderRole;
  content: string;
  createdAt: string;
  deliveryStatus: CommunityDeliveryStatus;
  backendOrigin: CommunitySyncBackend;
}
