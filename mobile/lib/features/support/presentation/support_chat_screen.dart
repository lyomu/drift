import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../../../shared/widgets/drift_scaffold.dart';
import '../data/support_repository.dart';

/// Live chat with the Support team. The Support Desk chat widget is a web component, so it runs in a
/// WebView on a page this app builds, with the player's signed identity so chats join their profile.
class SupportChatScreen extends ConsumerStatefulWidget {
  const SupportChatScreen({super.key});

  @override
  ConsumerState<SupportChatScreen> createState() => _SupportChatScreenState();
}

class _SupportChatScreenState extends ConsumerState<SupportChatScreen> {
  WebViewController? _controller;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  /// The attributes the widget reads. Values come from our own server; they are escaped anyway.
  static String page(SupportChatConfig chat) {
    final esc = const HtmlEscape(HtmlEscapeMode.attribute);
    String attr(String name, String? value) =>
        value == null || value.isEmpty ? '' : ' data-$name="${esc.convert(value)}"';
    return '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
        '<style>html,body{height:100%;margin:0;font-family:sans-serif;background:#fff}'
        'p{padding:24px;color:#475569}</style></head><body>'
        '<p>Opening chat…</p>'
        '<script src="${esc.convert(chat.scriptUrl)}" async'
        '${attr('key', chat.widgetKey)}${attr('chat', chat.chatUrl)}'
        '${attr('user-id', chat.userId)}${attr('email', chat.email)}'
        '${attr('name', chat.name)}${attr('signature', chat.signature)}></script>'
        '<script>window.addEventListener("load",function(){var t=0,i=setInterval(function(){'
        'if(window.__supportWidgetOpen){window.__supportWidgetOpen();clearInterval(i);}'
        'else if(++t>40){clearInterval(i);}},250);});</script>'
        '</body></html>';
  }

  Future<void> _load() async {
    try {
      final config = await ref.read(supportRepositoryProvider).config();
      final chat = config.chat;
      if (chat == null) {
        setState(() => _error = 'Live chat is not available right now. Open a ticket instead.');
        return;
      }
      final origin = Uri.parse(chat.scriptUrl).replace(path: '/', query: '').toString();
      final controller = WebViewController()
        ..setJavaScriptMode(JavaScriptMode.unrestricted)
        ..loadHtmlString(page(chat), baseUrl: origin);
      if (mounted) setState(() => _controller = controller);
    } catch (e) {
      if (mounted) setState(() => _error = supportErrorMessage(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    return DriftScaffold(
      title: 'Chat with us',
      body: _error != null
          ? Padding(padding: const EdgeInsets.all(24), child: Text(_error!))
          : _controller == null
          ? const Center(child: CircularProgressIndicator())
          : WebViewWidget(controller: _controller!),
    );
  }
}
