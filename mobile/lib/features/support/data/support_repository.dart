import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/dio_client.dart';

/// Tickets and live chat are served by the Growth Hub Support Desk. This app only ever talks to
/// its own backend (`/support/*`), which holds the Support Desk keys.
class SupportTicket {
  const SupportTicket({
    required this.id,
    required this.reference,
    required this.subject,
    required this.status,
    required this.lastMessageAt,
    required this.canReply,
    this.messages = const [],
  });

  final String id;
  final String reference;
  final String subject;
  final String status;
  final DateTime lastMessageAt;
  final bool canReply;
  final List<SupportMessage> messages;

  factory SupportTicket.fromJson(Map<String, dynamic> json) => SupportTicket(
    id: json['id'] as String,
    reference: json['reference'] as String? ?? '',
    subject: json['subject'] as String? ?? '',
    status: json['status'] as String? ?? 'open',
    lastMessageAt:
        DateTime.tryParse(json['lastMessageAt'] as String? ?? '') ??
        DateTime.now(),
    canReply: json['canReply'] as bool? ?? false,
    messages: ((json['messages'] as List?) ?? const [])
        .map((m) => SupportMessage.fromJson(m as Map<String, dynamic>))
        .toList(),
  );

  /// What the player sees for each status.
  String get statusLabel => switch (status) {
    'pending' => 'We replied',
    'resolved' => 'Resolved',
    'closed' => 'Closed',
    _ => 'Received',
  };
}

class SupportMessage {
  const SupportMessage({
    required this.id,
    required this.fromYou,
    required this.body,
    required this.createdAt,
    this.name,
  });

  final String id;
  final bool fromYou;
  final String body;
  final DateTime createdAt;
  final String? name;

  factory SupportMessage.fromJson(Map<String, dynamic> json) => SupportMessage(
    id: json['id'] as String,
    fromYou: json['from'] == 'you',
    body: json['body'] as String? ?? '',
    createdAt:
        DateTime.tryParse(json['createdAt'] as String? ?? '') ?? DateTime.now(),
    name: json['name'] as String?,
  );
}

class SupportChatConfig {
  const SupportChatConfig({
    required this.scriptUrl,
    required this.widgetKey,
    required this.chatUrl,
    this.userId,
    this.email,
    this.name,
    this.signature,
  });

  final String scriptUrl;
  final String widgetKey;
  final String chatUrl;
  final String? userId;
  final String? email;
  final String? name;
  final String? signature;
}

class SupportConfig {
  const SupportConfig({
    required this.ticketsEnabled,
    required this.needsContactEmail,
    this.chat,
  });

  final bool ticketsEnabled;
  final bool needsContactEmail;
  final SupportChatConfig? chat;
}

/// A message safe to show the player when a support call fails.
String supportErrorMessage(Object error) {
  if (error is DioException) {
    final data = error.response?.data;
    final raw = data is Map ? data['message'] : null;
    if (raw is String && raw.isNotEmpty) return raw;
    if (raw is List && raw.isNotEmpty) return raw.join(', ');
  }
  return 'Something went wrong. Please try again.';
}

class SupportRepository {
  SupportRepository(this._dio);

  final Dio _dio;

  Future<SupportConfig> config() async {
    final res = await _dio.get<Map<String, dynamic>>('/support/config');
    final data = res.data ?? const {};
    final chat = data['chat'] as Map<String, dynamic>?;
    final identity = chat?['identity'] as Map<String, dynamic>?;
    return SupportConfig(
      ticketsEnabled: data['ticketsEnabled'] as bool? ?? false,
      needsContactEmail: data['needsContactEmail'] as bool? ?? false,
      chat: chat == null
          ? null
          : SupportChatConfig(
              scriptUrl: chat['scriptUrl'] as String,
              widgetKey: chat['widgetKey'] as String,
              chatUrl: chat['chatUrl'] as String,
              userId: identity?['userId'] as String?,
              email: identity?['email'] as String?,
              name: identity?['name'] as String?,
              signature: identity?['signature'] as String?,
            ),
    );
  }

  Future<List<SupportTicket>> listTickets() async {
    final res = await _dio.get<Map<String, dynamic>>('/support/tickets');
    return ((res.data?['data'] as List?) ?? const [])
        .map((t) => SupportTicket.fromJson(t as Map<String, dynamic>))
        .toList();
  }

  Future<SupportTicket> getTicket(String id) async {
    final res = await _dio.get<Map<String, dynamic>>('/support/tickets/$id');
    return SupportTicket.fromJson(res.data!);
  }

  Future<SupportTicket> createTicket({
    required String subject,
    required String body,
    required String category,
    String? contactEmail,
  }) async {
    final res = await _dio.post<Map<String, dynamic>>(
      '/support/tickets',
      data: {
        'subject': subject,
        'body': body,
        'category': category,
        if (contactEmail != null && contactEmail.isNotEmpty)
          'contactEmail': contactEmail,
      },
    );
    return SupportTicket.fromJson(res.data!);
  }

  Future<void> reply(String id, String body) async {
    await _dio.post<void>('/support/tickets/$id/messages', data: {'body': body});
  }
}

final supportRepositoryProvider = Provider<SupportRepository>(
  (ref) => SupportRepository(ref.watch(dioClientProvider)),
);

final supportConfigProvider = FutureProvider.autoDispose<SupportConfig>(
  (ref) => ref.watch(supportRepositoryProvider).config(),
);

final supportTicketsProvider = FutureProvider.autoDispose<List<SupportTicket>>(
  (ref) => ref.watch(supportRepositoryProvider).listTickets(),
);

final supportTicketProvider = FutureProvider.autoDispose
    .family<SupportTicket, String>(
      (ref, id) => ref.watch(supportRepositoryProvider).getTicket(id),
    );
