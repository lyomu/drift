import { GrowthHubSupport, GrowthHubSupportError, checkTicketInput } from './growth-hub-support';

const env = {
  GROWTH_HUB_URL: 'https://hub.example.test/api/v1/',
  GROWTH_HUB_INGESTION_KEY: 'k'.repeat(43),
  GROWTH_HUB_IDENTITY_SECRET: 'secret',
  GROWTH_HUB_WIDGET_KEY: 'wk_abcdefghijklmnopqrstu',
  GROWTH_HUB_CHAT_URL: 'https://chat.example.test/',
  GROWTH_HUB_WIDGET_URL: 'https://hub.example.test/',
};
const user = { id: '42', email: 'Ama@Example.com', name: 'Ama' };

describe('Growth Hub Support kit', () => {
  afterEach(() => jest.restoreAllMocks?.());

  it('signs identities the way the Support Desk verifies them', () => {
    expect(new GrowthHubSupport(env).signature('secret', '42', 'Ama@Example.com')).toBe('bd2c8c5175707d28d917ea642f8c921ae507b839c3a4fffdae1b42e174cef5b0');
  });

  it('shows no chat until it is fully set up, and never exposes the secret', () => {
    expect(new GrowthHubSupport({}).chatConfig(user)).toBeNull();
    const chat = new GrowthHubSupport(env).chatConfig(user)!;
    expect(chat.scriptUrl).toBe('https://hub.example.test/support-widget.js');
    expect(chat.chatUrl).toBe('https://chat.example.test');
    expect(chat.identity).toEqual({ userId: '42', email: 'Ama@Example.com', name: 'Ama', signature: 'bd2c8c5175707d28d917ea642f8c921ae507b839c3a4fffdae1b42e174cef5b0' });
    expect(JSON.stringify(chat)).not.toContain('"secret"');
    expect(new GrowthHubSupport({ ...env, GROWTH_HUB_IDENTITY_SECRET: undefined }).chatConfig(user)!.identity).toBeNull();
  });

  it('follows the tickets switch in Support, and stays open if Support cannot be asked', async () => {
    const real = globalThis.fetch;
    try {
      globalThis.fetch = (async () => new Response(JSON.stringify({ ticketsEnabled: false }), { status: 200 })) as typeof fetch;
      expect(await new GrowthHubSupport(env).ticketsAvailable()).toBe(false);
      globalThis.fetch = (async () => { throw new Error('offline'); }) as typeof fetch;
      expect(await new GrowthHubSupport(env).ticketsAvailable()).toBe(true);
      expect(await new GrowthHubSupport({}).ticketsAvailable()).toBe(false);
    } finally {
      globalThis.fetch = real;
    }
  });

  it('checks what a customer typed', () => {
    expect(checkTicketInput({ subject: 'Hi', body: 'Help' })).toBeNull();
    expect(checkTicketInput({ subject: ' ', body: 'Help' })).not.toBeNull();
    expect(checkTicketInput({ subject: 'Hi', body: '' })).not.toBeNull();
    expect(checkTicketInput({ subject: 'x'.repeat(201), body: 'Help' })).not.toBeNull();
    expect(checkTicketInput({ subject: 'Hi', body: 'Help', category: 'nonsense' })).not.toBeNull();
    expect(checkTicketInput(undefined)).not.toBeNull();
  });

  it('opens tickets as the signed-in person with the ingestion key', async () => {
    const calls: { url: string; init: any }[] = [];
    (globalThis as any).fetch = async (url: string, init: any) => {
      calls.push({ url, init });
      return { ok: true, status: 201, json: async () => ({ id: 't1', reference: 'HA-1' }) };
    };
    const ticket = await new GrowthHubSupport(env).createTicket(user, { subject: 'Hello', body: 'Need help', category: 'billing' });
    expect(ticket.reference).toBe('HA-1');
    const create = calls.find(c => c.url.endsWith('/product-tickets'))!;
    expect(create.url).toBe('https://hub.example.test/api/v1/product-tickets');
    expect(create.init.headers.Authorization).toBe('Bearer ' + 'k'.repeat(43));
    expect(JSON.parse(create.init.body)).toMatchObject({ externalId: '42', email: 'Ama@Example.com', subject: 'Hello', category: 'billing' });
    expect(calls.some(c => c.url.endsWith('/product-users'))).toBe(true);
  });

  it('turns support-side failures into safe errors', async () => {
    (globalThis as any).fetch = async () => ({ ok: false, status: 401, json: async () => ({ message: 'Unauthorized' }) });
    await expect(new GrowthHubSupport(env).listTickets(user)).rejects.toMatchObject({ status: 502 });
    (globalThis as any).fetch = async () => ({ ok: false, status: 404, json: async () => ({ message: 'Ticket not found' }) });
    await expect(new GrowthHubSupport(env).getTicket(user, 'x')).rejects.toBeInstanceOf(GrowthHubSupportError);
    await expect(new GrowthHubSupport({}).listTickets(user)).rejects.toMatchObject({ status: 503 });
  });
});
