/** AI shopping assistant — chat + voice, with product cards and cart / checkout actions. */
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Keyboard, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { CircleBtn, Screen, useBottomInset, useKeyboardHeight } from '../components';
import { Icon } from '../icons';
import { useNav } from '../nav';
import { useStore } from '../store';
import { C, rupee } from '../theme';
import { aiChat, type AiAction, type AiCard } from '../api/ai';
import { destroyVoiceSearch, startVoiceSearch, stopVoiceSearch, voiceSearchEvents, type VoiceError, type VoiceResult } from '../voiceSearch';
import { speak, stopSpeaking, ttsAvailable } from '../tts';
import { notify } from '../notify';

type Msg = { id: string; role: 'user' | 'assistant'; text: string; status?: string; cards?: AiCard[]; error?: boolean };
const uid = () => `${Date.now()}-${Math.round(Math.random() * 1e6)}`;

const GREETING: Msg = {
  id: 'greeting',
  role: 'assistant',
  text: 'Namaste! Main HARDVO ka assistant hoon. Product search karun, cart me daalun, ya order track karun — bas bataiye. (You can type or tap the mic.)',
};

function priceText(c: AiCard): string | null {
  if (c.priceShown === false) return null; // request-mode account: never show a price
  if (c.price == null || c.priceOnRequest) return 'Price on request';
  return rupee(c.price);
}

function ProductCardRow({ card }: { card: AiCard }) {
  const nav = useNav();
  const price = priceText(card);
  return (
    <Pressable style={cs.card} onPress={() => nav.push('ProductDetail', { id: String(card.id) })}>
      {card.image ? <Image source={{ uri: card.image }} style={cs.img} /> : <View style={[cs.img, { backgroundColor: C.card2 }]} />}
      <View style={{ flex: 1 }}>
        {card.brand ? <Text style={cs.brand} numberOfLines={1}>{card.brand}</Text> : null}
        <Text style={cs.name} numberOfLines={2}>{card.name}</Text>
        <View style={cs.cardBottom}>
          {price ? <Text style={cs.price}>{price}</Text> : <View />}
          {card.inStock === false ? <Text style={cs.oos}>Out of stock</Text> : <Text style={cs.view}>View ›</Text>}
        </View>
      </View>
    </Pressable>
  );
}

export function AssistantScreen() {
  const nav = useNav();
  const { refreshCart } = useStore();
  const [messages, setMessages] = useState<Msg[]>([GREETING]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [speaker, setSpeaker] = useState(ttsAvailable);
  // Keep the input bar above the keyboard (iOS) and clear of the Android nav bar.
  const bottom = useBottomInset();
  const kb = useKeyboardHeight();

  const conversationId = useRef<number | null>(null);
  const speakerRef = useRef(speaker);
  speakerRef.current = speaker;
  const scroller = useRef<React.ElementRef<typeof ScrollView>>(null);
  const sendRef = useRef<(t: string) => void>(() => {});

  const patch = (id: string, fn: (m: Msg) => Msg) => setMessages(ms => ms.map(m => (m.id === id ? fn(m) : m)));

  const handleAction = (a: AiAction) => {
    if (a.type === 'cart_updated') refreshCart().catch(() => undefined);
    else if (a.type === 'open_checkout') nav.push('Checkout');
    else if (a.type === 'open_cart') nav.push('Cart');
  };

  const send = (raw: string) => {
    const text = raw.trim();
    if (!text || sending) return;
    Keyboard.dismiss();
    stopSpeaking();
    const botId = uid();
    setMessages(ms => [...ms, { id: uid(), role: 'user', text }, { id: botId, role: 'assistant', text: '', status: '', cards: [] }]);
    setInput('');
    setSending(true);
    let acc = '';
    aiChat(text, conversationId.current, {
      onMeta: m => { if (m.conversationId) conversationId.current = m.conversationId; },
      onStatus: s => patch(botId, m => ({ ...m, status: s.label })),
      onDelta: d => { acc += d; patch(botId, m => ({ ...m, text: acc, status: '' })); },
      onCards: cards => patch(botId, m => ({ ...m, cards })),
      onAction: handleAction,
      onDone: () => {
        setSending(false);
        patch(botId, m => ({ ...m, status: '' }));
        if (speakerRef.current && acc.trim()) speak(acc);
      },
      onError: e => {
        patch(botId, m => ({ ...m, text: m.text || e.message, status: '', error: true }));
        setSending(false);
      },
    });
  };
  sendRef.current = send;

  // When the keyboard opens, keep the latest message in view above the input bar.
  useEffect(() => {
    if (kb > 0) {
      const t = setTimeout(() => scroller.current?.scrollToEnd({ animated: true }), 60);
      return () => clearTimeout(t);
    }
  }, [kb]);

  // Voice input → send the whole spoken sentence (the assistant understands full phrases).
  useEffect(() => {
    if (!voiceSearchEvents) return;
    const resultSub = voiceSearchEvents.addListener('VoiceSearchResult', (payload: object) => {
      const e = payload as VoiceResult;
      const t = e.transcript?.trim();
      if (!t) return;
      if (e.isFinal) {
        setListening(false);
        setTranscript('');
        sendRef.current(t);
      } else {
        setTranscript(t);
      }
    });
    const errorSub = voiceSearchEvents.addListener('VoiceSearchError', (payload: object) => {
      setListening(false);
      setTranscript('');
      notify((payload as VoiceError).message || 'Voice input stopped. Please try again.');
    });
    return () => {
      resultSub.remove();
      errorSub.remove();
      destroyVoiceSearch();
      stopSpeaking();
    };
  }, []);

  const toggleVoice = async () => {
    if (listening) { stopVoiceSearch(); return; }
    Keyboard.dismiss();
    stopSpeaking();
    setTranscript('');
    try {
      await startVoiceSearch('en-IN');
      setListening(true);
    } catch (e) {
      setListening(false);
      notify(e instanceof Error ? e.message : 'Could not start voice input.');
    }
  };

  const toggleSpeaker = () => {
    setSpeaker(s => {
      if (s) stopSpeaking();
      return !s;
    });
  };

  return (
    <Screen>
      <View style={cs.head}>
        <CircleBtn icon="chevron-left" onPress={nav.back} />
        <View style={{ flex: 1 }}>
          <Text style={cs.title}>HARDVO Assistant</Text>
          <Text style={cs.sub}>Shopping help · Hindi / English</Text>
        </View>
        {ttsAvailable ? (
          <Pressable onPress={toggleSpeaker} hitSlop={8} style={[cs.speaker, speaker && cs.speakerOn]}>
            <Text style={[cs.speakerText, speaker && { color: C.bg }]}>{speaker ? 'Voice on' : 'Voice off'}</Text>
          </Pressable>
        ) : null}
      </View>

      <ScrollView
        ref={scroller}
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 16, paddingBottom: 24 }}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: true })}>
        {messages.map(m => (
          <View key={m.id} style={{ marginBottom: 14 }}>
            <View style={[cs.bubble, m.role === 'user' ? cs.user : cs.bot, m.error && cs.errBubble]}>
              {m.status ? (
                <View style={cs.statusRow}>
                  <ActivityIndicator size="small" color={C.accent} />
                  <Text style={cs.statusText}>{m.status}</Text>
                </View>
              ) : null}
              {m.text ? <Text style={[cs.msgText, m.role === 'user' && { color: C.bg }]}>{m.text}</Text> : null}
              {!m.text && !m.status && m.role === 'assistant' ? <ActivityIndicator size="small" color={C.accent} /> : null}
            </View>
            {m.cards && m.cards.length > 0 ? <View style={{ marginTop: 8 }}>{m.cards.map(c => <ProductCardRow key={c.id} card={c} />)}</View> : null}
          </View>
        ))}
      </ScrollView>

      {listening || transcript ? (
        <View style={cs.voiceStatus}>
          {listening ? <ActivityIndicator size="small" color={C.accent} /> : null}
          <Text style={cs.voiceStatusText} numberOfLines={1}>{listening ? (transcript ? `Listening · ${transcript}` : 'Listening… speak now') : transcript}</Text>
          {listening ? <Pressable onPress={() => stopVoiceSearch()} hitSlop={8}><Text style={{ color: C.accent, fontWeight: '800' }}>Done</Text></Pressable> : null}
        </View>
      ) : null}

      <View
        style={[
          cs.inputBar,
          // Keyboard closed: clear the Android nav bar / iOS home indicator.
          // Keyboard open — iOS: Screen doesn't handle it, so lift by the full keyboard height.
          //   Android: Screen lifts by the reported keyboard height, but under edge-to-edge that height
          //   omits the nav-bar inset, so add it back here or the bar stays half-behind the keyboard.
          {
            paddingBottom: kb > 0 ? 8 : bottom + 10,
            marginBottom: kb > 0 ? (Platform.OS === 'ios' ? kb : bottom) : 0,
          },
        ]}>
        <TextInput
          value={input}
          onChangeText={setInput}
          placeholder="Ask about products, cart or orders…"
          placeholderTextColor={C.dim}
          style={cs.input}
          multiline
          returnKeyType="send"
          blurOnSubmit
          onSubmitEditing={() => send(input)}
        />
        <Pressable onPress={toggleVoice} hitSlop={8} style={cs.iconBtn} accessibilityLabel={listening ? 'Stop voice' : 'Voice input'}>
          <Icon name="mic" size={20} color={listening ? C.accent : C.muted} />
        </Pressable>
        <Pressable
          onPress={() => send(input)}
          disabled={sending || !input.trim()}
          style={[cs.sendBtn, (sending || !input.trim()) && { opacity: 0.5 }]}
          accessibilityLabel="Send">
          {sending ? <ActivityIndicator size="small" color={C.bg} /> : <Icon name="arrow-right" size={20} color={C.bg} />}
        </Pressable>
      </View>
    </Screen>
  );
}

/** HARDVO support WhatsApp number (voice/chat). Shown to customers in place of the AI assistant. */
const SUPPORT_WHATSAPP = '919560678708';

/**
 * Floating button, rendered globally; hides itself on screens where it would be in the way.
 * - Partner accounts get the AI assistant.
 * - Everyone else (customer / guest) gets a WhatsApp call button (AI is partner-only for now).
 */
export function AssistantFab() {
  const nav = useNav();
  const { user } = useStore();
  const hidden = ['Assistant', 'Login', 'Otp', 'UserType', 'PartnerForm', 'Checkout', 'Payment', 'PaymentFailed', 'Success', 'Cart'];
  if (hidden.includes(nav.route.name)) return null;

  if (user.type === 'partner') {
    return (
      <Pressable style={cs.fab} onPress={() => nav.push('Assistant')} accessibilityLabel="Open HARDVO assistant">
        <Icon name="zap" size={22} color={C.bg} />
      </Pressable>
    );
  }
  return (
    <Pressable
      style={[cs.fab, cs.fabWa]}
      onPress={() => Linking.openURL(`https://wa.me/${SUPPORT_WHATSAPP}`).catch(() => notify('WhatsApp not available'))}
      accessibilityLabel="Call HARDVO on WhatsApp">
      <Icon name="phone" size={22} color="#FFFFFF" />
    </Pressable>
  );
}

const cs = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: C.line },
  title: { color: C.text, fontSize: 17, fontWeight: '800' },
  sub: { color: C.muted, fontSize: 12, marginTop: 1 },
  speaker: { paddingHorizontal: 12, height: 32, borderRadius: 16, borderWidth: 1.5, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  speakerOn: { backgroundColor: C.accent, borderColor: C.accent },
  speakerText: { color: C.muted, fontSize: 12, fontWeight: '800' },
  bubble: { maxWidth: '88%', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 },
  user: { alignSelf: 'flex-end', backgroundColor: C.yellow, borderBottomRightRadius: 4 },
  bot: { alignSelf: 'flex-start', backgroundColor: C.card, borderBottomLeftRadius: 4 },
  errBubble: { borderWidth: 1, borderColor: C.red },
  msgText: { color: C.text, fontSize: 15, lineHeight: 21 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusText: { color: C.muted, fontSize: 13, fontStyle: 'italic' },
  card: { flexDirection: 'row', gap: 12, backgroundColor: C.card, borderRadius: 14, padding: 10, marginTop: 8, alignItems: 'center', maxWidth: '92%' },
  img: { width: 56, height: 56, borderRadius: 10, backgroundColor: C.card2 },
  brand: { color: C.muted, fontSize: 11, fontWeight: '700' },
  name: { color: C.text, fontSize: 14, fontWeight: '600' },
  cardBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6, gap: 8 },
  price: { color: C.text, fontSize: 14, fontWeight: '800' },
  oos: { color: C.red, fontSize: 12, fontWeight: '700' },
  view: { color: C.accent, fontSize: 13, fontWeight: '700' },
  voiceStatus: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, backgroundColor: C.card2 },
  voiceStatusText: { color: C.textSoft, fontSize: 13, flex: 1 },
  inputBar: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.bg },
  input: { flex: 1, maxHeight: 120, minHeight: 44, color: C.text, fontSize: 15, backgroundColor: C.input, borderRadius: 14, borderWidth: 1.5, borderColor: C.border, paddingHorizontal: 14, paddingTop: 11, paddingBottom: 11 },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  sendBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  fab: { position: 'absolute', right: 16, bottom: 96, width: 52, height: 52, borderRadius: 26, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', elevation: 6, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  fabWa: { backgroundColor: '#25D366' },
});
