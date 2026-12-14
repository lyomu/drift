// Connects this product to the Growth Hub Support Desk (tickets and live chat).
// The product's server holds the secrets; browsers only ever talk to this product's own API.
//
//   GROWTH_HUB_URL               Growth Hub API base, e.g. https://api.example.com/api/v1
//   GROWTH_HUB_INGESTION_KEY     this product's ingestion key (Growth Hub > Settings)
//   GROWTH_HUB_IDENTITY_SECRET   this product's chat identity secret (Support > Settings > Chat Widget)
//   GROWTH_HUB_WIDGET_KEY        this product's chat widget public key (wk_...)
//   GROWTH_HUB_CHAT_URL          the chat service, e.g. https://chat.example.com
//   GROWTH_HUB_WIDGET_URL        where support-widget.js is served from (the Growth Hub web app)
//
// Tickets need only the first two. Chat needs the rest. Nothing here runs unless GROWTH_HUB_URL is set.
import { createHmac } from 'node:crypto';

export type SupportUser = { id: string; email: string; name?: string | null };
export const TICKET_CATEGORIES = ['general', 'billing', 'technical', 'account', 'feature', 'other'] as const;

export class GrowthHubSupportError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'GrowthHubSupportError';
  }
}

export type SupportEnv = Record<string, string | undefined>;

export class GrowthHubSupport {
  private readonly synced = new Map<string, number>();
  private available = true;
  private availableUntil = 0;
  constructor(private readonly env: SupportEnv = process.env) {}

  private get base() {
    return (this.env.GROWTH_HUB_URL ?? '').replace(/\/$/, '');
  }
  get ticketsEnabled() {
    return !!this.base && (this.env.GROWTH_HUB_INGESTION_KEY ?? '').length > 0;
  }

  /** Whether Support currently accepts tickets for this product (a manager can switch them off). Fails open: the server still enforces it. */
  async ticketsAvailable(): Promise<boolean> {
    if (!this.ticketsEnabled) return false;
    if (Date.now() < this.availableUntil) return this.available;
    try {
      const response = await fetch(`${this.base}/product-tickets/config`, { headers: { Authorization: `Bearer ${this.env.GROWTH_HUB_INGESTION_KEY}` }, signal: AbortSignal.timeout(5000) });
      const data: any = response.ok ? await response.json().catch(() => ({})) : {};
      this.available = data?.ticketsEnabled !== false;
    } catch {
      this.available = true;
    }
    this.availableUntil = Date.now() + 60_000;
    return this.available;
  }

  /** What the browser needs to show the chat bubble for this signed-in user, or null when chat is not set up. */
  chatConfig(user: SupportUser) {
    const { GROWTH_HUB_WIDGET_KEY: key, GROWTH_HUB_CHAT_URL: chat, GROWTH_HUB_WIDGET_URL: script, GROWTH_HUB_IDENTITY_SECRET: secret } = this.env;
    if (!key || !chat || !script) return null;
    return {
      scriptUrl: `${script.replace(/\/$/, '')}/support-widget.js`,
      widgetKey: key,
      chatUrl: chat.replace(/\/$/, ''),
      // Signed identity lets Support recognise the person and link chats to their account.
      identity: secret ? { userId: user.id, email: user.email, name: user.name ?? undefined, signature: this.signature(secret, user.id, user.email) } : null,
    };
  }
  /** HMAC-SHA256(secret, "<id>:<lowercased email>") as hex, the form the Support Desk verifies. */
  signature(secret: string, externalId: string, email: string) {
    return createHmac('sha256', secret).update(`${externalId}:${email.trim().toLowerCase()}`).digest('hex');
  }

  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    if (!this.ticketsEnabled) throw new GrowthHubSupportError(503, 'Support is not available right now.');
    let response: Response;
    try {
      response = await fetch(`${this.base}${path}`, {
        method,
        headers: { Authorization: `Bearer ${this.env.GROWTH_HUB_INGESTION_KEY}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new GrowthHubSupportError(503, 'Support is not reachable right now. Please try again shortly.');
    }
    const data: any = await response.json().catch(() => ({}));
    if (!response.ok) {
      const raw = data?.message;
      const message = Array.isArray(raw) ? raw.join(', ') : typeof raw === 'string' ? raw : 'Support could not complete that.';
      // Never pass the support system's own auth or server errors on as ours.
      throw new GrowthHubSupportError(response.status === 401 || response.status >= 500 ? 502 : response.status, response.status === 401 ? 'Support is not set up correctly.' : message);
    }
    return data as T;
  }

  /** Tells Support who this person is, so their tickets and chats join one profile. At most once an hour per person. */
  async syncUser(user: SupportUser) {
    if (!this.ticketsEnabled || Date.now() - (this.synced.get(user.id) ?? 0) < 3_600_000) return;
    this.synced.set(user.id, Date.now());
    await this.call('POST', '/product-users', { users: [{ externalId: user.id, email: user.email, name: user.name || undefined, status: 'active', lastSeenAt: new Date().toISOString() }] }).catch(() => this.synced.delete(user.id));
  }

  async createTicket(user: SupportUser, input: { subject: string; body: string; category?: string }) {
    await this.syncUser(user);
    return this.call<TicketSummary>('POST', '/product-tickets', { externalId: user.id, email: user.email, name: user.name || undefined, subject: input.subject, body: input.body, category: input.category ?? 'general' });
  }
  listTickets(user: SupportUser) {
    return this.call<{ data: TicketSummary[] }>('GET', `/product-tickets?externalId=${encodeURIComponent(user.id)}`);
  }
  getTicket(user: SupportUser, id: string) {
    return this.call<TicketDetail>('GET', `/product-tickets/${encodeURIComponent(id)}?externalId=${encodeURIComponent(user.id)}`);
  }
  reply(user: SupportUser, id: string, body: string) {
    return this.call<{ id: string }>('POST', `/product-tickets/${encodeURIComponent(id)}/messages`, { externalId: user.id, body });
  }
}

export type TicketSummary = { id: string; reference: string; subject: string; category: string; status: string; createdAt: string; lastMessageAt: string; resolvedAt: string | null; canReply: boolean };
export type TicketDetail = TicketSummary & { messages: { id: string; from: 'you' | 'support'; name?: string; body: string; createdAt: string }[] };

/** Validates what a customer typed. Returns an error message, or null when it is fine. */
export function checkTicketInput(input: any): string | null {
  const subject = typeof input?.subject === 'string' ? input.subject.trim() : '';
  const body = typeof input?.body === 'string' ? input.body.trim() : '';
  if (!subject || subject.length > 200) return 'Give your request a short subject (up to 200 characters).';
  if (!body || body.length > 10000) return 'Tell us what you need (up to 10,000 characters).';
  if (input.category !== undefined && !(TICKET_CATEGORIES as readonly string[]).includes(input.category)) return 'Choose one of the listed categories.';
  return null;
}
