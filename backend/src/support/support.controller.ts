import { BadRequestException, Body, Controller, Get, HttpException, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PrismaService } from '../prisma/prisma.service';
import { GrowthHubSupport, GrowthHubSupportError, checkTicketInput, type SupportUser } from './growth-hub-support';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Help and Support for signed-in players and club staff: tickets and the live chat, both served by the Growth Hub
 * Support Desk. Some players sign up with a phone number only, so a ticket may carry a contact email.
 */
@Controller('support')
@UseGuards(JwtAuthGuard)
export class SupportController {
  constructor(
    private readonly hub: GrowthHubSupport,
    private readonly prisma: PrismaService,
  ) {}

  private async actor(req: Request, contactEmail?: unknown): Promise<SupportUser> {
    const { userId } = req.user as { userId: string };
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, firstName: true, lastName: true } });
    if (!user) throw new HttpException('Sign in again to contact support.', 401);
    const typed = typeof contactEmail === 'string' ? contactEmail.trim().toLowerCase() : '';
    const email = user.email ?? (EMAIL.test(typed) ? typed : '');
    return { id: user.id, email, name: [user.firstName, user.lastName].filter(Boolean).join(' ') || null };
  }

  private async run<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof GrowthHubSupportError) throw new HttpException(error.message, error.status);
      throw error;
    }
  }

  @Get('config')
  async config(@Req() req: Request) {
    const me = await this.actor(req);
    return { ticketsEnabled: await this.hub.ticketsAvailable(), needsContactEmail: !me.email, chat: me.email ? this.hub.chatConfig(me) : null };
  }

  @Get('tickets')
  async list(@Req() req: Request) {
    const me = await this.actor(req);
    return this.run(() => this.hub.listTickets(me));
  }

  @Post('tickets')
  async create(@Req() req: Request, @Body() body: unknown) {
    const problem = checkTicketInput(body);
    if (problem) throw new BadRequestException(problem);
    const input = body as { subject: string; body: string; category?: string; contactEmail?: string };
    const me = await this.actor(req, input.contactEmail);
    if (!me.email) throw new BadRequestException('Add an email address so we can reply to you.');
    return this.run(() => this.hub.createTicket(me, { subject: input.subject.trim(), body: input.body.trim(), category: input.category }));
  }

  @Get('tickets/:id')
  async get(@Req() req: Request, @Param('id') id: string) {
    if (!UUID.test(id)) throw new BadRequestException('Unknown ticket');
    const me = await this.actor(req);
    return this.run(() => this.hub.getTicket(me, id));
  }

  @Post('tickets/:id/messages')
  async reply(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    if (!UUID.test(id)) throw new BadRequestException('Unknown ticket');
    const text = typeof (body as any)?.body === 'string' ? (body as any).body.trim() : '';
    if (!text || text.length > 10000) throw new BadRequestException('Write your message (up to 10,000 characters).');
    const me = await this.actor(req);
    return this.run(() => this.hub.reply(me, id, text));
  }
}
