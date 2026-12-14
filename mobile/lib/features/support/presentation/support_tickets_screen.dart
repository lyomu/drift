import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/theme/drift_colors.dart';
import '../../../core/theme/drift_spacing.dart';
import '../../../core/theme/drift_typography.dart';
import '../../../shared/widgets/buttons/drift_button.dart';
import '../../../shared/widgets/drift_scaffold.dart';
import '../data/support_repository.dart';

String _when(DateTime at) {
  final local = at.toLocal();
  String two(int n) => n.toString().padLeft(2, '0');
  return '${local.year}-${two(local.month)}-${two(local.day)} ${two(local.hour)}:${two(local.minute)}';
}

/// "My tickets": every request this player has sent to Support, newest activity first.
class SupportTicketsScreen extends ConsumerWidget {
  const SupportTicketsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final type = Theme.of(context).extension<DriftTypography>()!;
    final colors = Theme.of(context).extension<DriftColors>()!;
    final tickets = ref.watch(supportTicketsProvider);
    final config = ref.watch(supportConfigProvider);

    return DriftScaffold(
      title: 'My tickets',
      body: RefreshIndicator(
        onRefresh: () async => ref.refresh(supportTicketsProvider.future),
        child: ListView(
          padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
          children: [
            DriftButton(
              label: 'New ticket',
              onPressed: config.valueOrNull?.ticketsEnabled == false
                  ? null
                  : () => context.push('/settings/support/new'),
            ),
            if (config.valueOrNull?.chat != null) ...[
              const SizedBox(height: DriftSpacing.s2),
              DriftButton(
                label: 'Chat with us',
                variant: DriftButtonVariant.text,
                onPressed: () => context.push('/settings/support/chat'),
              ),
            ],
            const SizedBox(height: DriftSpacing.s4),
            tickets.when(
              loading: () => const Center(child: CircularProgressIndicator()),
              error: (e, _) => Text(
                supportErrorMessage(e),
                style: type.body.copyWith(color: colors.textSecondary),
              ),
              data: (list) => list.isEmpty
                  ? Text(
                      'You have no tickets yet.',
                      style: type.body.copyWith(color: colors.textSecondary),
                    )
                  : Column(
                      children: [
                        for (final t in list)
                          Card(
                            child: ListTile(
                              title: Text(t.subject, style: type.title),
                              subtitle: Text(
                                '${t.reference} · ${_when(t.lastMessageAt)}',
                                style: type.bodySmall.copyWith(
                                  color: colors.textSecondary,
                                ),
                              ),
                              trailing: Text(t.statusLabel, style: type.bodySmall),
                              onTap: () => context.push('/settings/support/tickets/${t.id}'),
                            ),
                          ),
                      ],
                    ),
            ),
          ],
        ),
      ),
    );
  }
}

const _categories = <String, String>{
  'general': 'General question',
  'billing': 'Billing',
  'technical': 'Something is not working',
  'account': 'My account',
  'feature': 'Feature request',
  'other': 'Other',
};

class NewSupportTicketScreen extends ConsumerStatefulWidget {
  const NewSupportTicketScreen({super.key});

  @override
  ConsumerState<NewSupportTicketScreen> createState() => _NewSupportTicketScreenState();
}

class _NewSupportTicketScreenState extends ConsumerState<NewSupportTicketScreen> {
  final _subject = TextEditingController();
  final _body = TextEditingController();
  final _email = TextEditingController();
  String _category = 'general';
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _subject.dispose();
    _body.dispose();
    _email.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    if (_subject.text.trim().isEmpty || _body.text.trim().isEmpty) {
      setState(() => _error = 'Add a subject and tell us what you need.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final ticket = await ref.read(supportRepositoryProvider).createTicket(
        subject: _subject.text.trim(),
        body: _body.text.trim(),
        category: _category,
        contactEmail: _email.text.trim(),
      );
      ref.invalidate(supportTicketsProvider);
      if (mounted) context.pushReplacement('/settings/support/tickets/${ticket.id}');
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = supportErrorMessage(e);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final type = Theme.of(context).extension<DriftTypography>()!;
    final needsEmail = ref.watch(supportConfigProvider).valueOrNull?.needsContactEmail ?? false;
    return DriftScaffold(
      title: 'New ticket',
      body: ListView(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
        children: [
          DropdownButtonFormField<String>(
            initialValue: _category,
            decoration: const InputDecoration(labelText: 'What is it about?'),
            items: [
              for (final e in _categories.entries)
                DropdownMenuItem(value: e.key, child: Text(e.value)),
            ],
            onChanged: _busy ? null : (v) => setState(() => _category = v ?? 'general'),
          ),
          const SizedBox(height: DriftSpacing.s3),
          TextField(
            controller: _subject,
            maxLength: 200,
            enabled: !_busy,
            decoration: const InputDecoration(labelText: 'Subject'),
          ),
          TextField(
            controller: _body,
            minLines: 5,
            maxLines: 10,
            maxLength: 10000,
            enabled: !_busy,
            decoration: const InputDecoration(labelText: 'Tell us what happened'),
          ),
          if (needsEmail) ...[
            const SizedBox(height: DriftSpacing.s3),
            TextField(
              controller: _email,
              keyboardType: TextInputType.emailAddress,
              enabled: !_busy,
              decoration: const InputDecoration(
                labelText: 'Your email',
                helperText: 'Your account has no email. We reply here and to this address.',
              ),
            ),
          ],
          if (_error != null) ...[
            const SizedBox(height: DriftSpacing.s3),
            Text(_error!, style: type.body.copyWith(color: Theme.of(context).colorScheme.error)),
          ],
          const SizedBox(height: DriftSpacing.s4),
          DriftButton(label: _busy ? 'Sending...' : 'Send ticket', onPressed: _busy ? null : _send),
        ],
      ),
    );
  }
}

class SupportTicketScreen extends ConsumerStatefulWidget {
  const SupportTicketScreen({super.key, required this.ticketId});

  final String ticketId;

  @override
  ConsumerState<SupportTicketScreen> createState() => _SupportTicketScreenState();
}

class _SupportTicketScreenState extends ConsumerState<SupportTicketScreen> {
  final _reply = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _reply.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final text = _reply.text.trim();
    if (text.isEmpty) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(supportRepositoryProvider).reply(widget.ticketId, text);
      _reply.clear();
      ref.invalidate(supportTicketProvider(widget.ticketId));
      ref.invalidate(supportTicketsProvider);
    } catch (e) {
      _error = supportErrorMessage(e);
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final type = Theme.of(context).extension<DriftTypography>()!;
    final colors = Theme.of(context).extension<DriftColors>()!;
    final ticket = ref.watch(supportTicketProvider(widget.ticketId));
    return DriftScaffold(
      title: ticket.valueOrNull?.reference ?? 'Ticket',
      body: ticket.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Padding(
          padding: const EdgeInsets.all(24),
          child: Text(supportErrorMessage(e), style: type.body),
        ),
        data: (t) => Column(
          children: [
            Expanded(
              child: RefreshIndicator(
                onRefresh: () async => ref.refresh(supportTicketProvider(widget.ticketId).future),
                child: ListView(
                  padding: const EdgeInsets.fromLTRB(24, 0, 24, 12),
                  children: [
                    Text(t.subject, style: type.h3),
                    Text(t.statusLabel, style: type.bodySmall.copyWith(color: colors.textSecondary)),
                    const SizedBox(height: DriftSpacing.s3),
                    for (final m in t.messages)
                      Align(
                        alignment: m.fromYou ? Alignment.centerRight : Alignment.centerLeft,
                        child: Container(
                          margin: const EdgeInsets.only(bottom: 10),
                          padding: const EdgeInsets.all(12),
                          constraints: BoxConstraints(maxWidth: MediaQuery.of(context).size.width * 0.8),
                          decoration: BoxDecoration(
                            color: m.fromYou ? colors.primary.withValues(alpha: 0.12) : colors.surface,
                            border: Border.all(color: colors.border),
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(m.body, style: type.body),
                              const SizedBox(height: 4),
                              Text(
                                '${m.fromYou ? 'You' : (m.name ?? 'Support')} · ${_when(m.createdAt)}',
                                style: type.bodySmall.copyWith(color: colors.textSecondary),
                              ),
                            ],
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
            if (t.canReply)
              SafeArea(
                top: false,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(24, 0, 24, 12),
                  child: Column(
                    children: [
                      if (_error != null)
                        Text(_error!, style: type.bodySmall.copyWith(color: Theme.of(context).colorScheme.error)),
                      Row(
                        children: [
                          Expanded(
                            child: TextField(
                              controller: _reply,
                              minLines: 1,
                              maxLines: 4,
                              maxLength: 10000,
                              enabled: !_busy,
                              decoration: InputDecoration(
                                hintText: t.status == 'resolved' ? 'Not solved? Reply to reopen' : 'Your reply',
                                counterText: '',
                              ),
                            ),
                          ),
                          IconButton(
                            onPressed: _busy ? null : _send,
                            icon: const Icon(Icons.send),
                            tooltip: 'Send reply',
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              )
            else
              Padding(
                padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
                child: Text(
                  'This ticket is closed. Open a new ticket if you still need help.',
                  style: type.bodySmall.copyWith(color: colors.textSecondary),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
