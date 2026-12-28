/**
 * Global voice-call UI for the delivery app. Mounted once in App.tsx; subscribes to the call engine
 * and shows a full-screen sheet whenever a call is ringing, connecting or connected. The rider only
 * `arm()`s the order room and calls `startCall()` — this renders the rest.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { C } from './theme';
import { callEngine, CallState } from './call';

const LABEL: Record<CallState['status'], string> = {
  idle: '',
  outgoing: 'Calling…',
  incoming: 'Incoming call',
  connecting: 'Connecting…',
  connected: 'Connected',
  ended: 'Call ended',
};

function Dur() {
  const [s, setS] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setS(x => x + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return <Text style={styles.timer}>{`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`}</Text>;
}

function CircleBtn({ emoji, bg, label, onPress }: { emoji: string; bg: string; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ alignItems: 'center', width: 90 }}>
      <View style={[styles.circle, { backgroundColor: bg }]}>
        <Text style={{ fontSize: 26 }}>{emoji}</Text>
      </View>
      <Text style={styles.ctrlLabel}>{label}</Text>
    </Pressable>
  );
}

export function CallOverlay() {
  const [s, setS] = useState<CallState>(callEngine.state);
  useEffect(() => callEngine.subscribe(setS), []);

  const pulse = useRef(new Animated.Value(0)).current;
  const ringing = s.status === 'outgoing' || s.status === 'incoming';
  useEffect(() => {
    if (!ringing) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 900, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 900, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [ringing, pulse]);

  const visible = s.status !== 'idle';
  const connected = s.status === 'connected';
  const name = s.peerName || 'Customer';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => callEngine.hangUp()}>
      <View style={styles.backdrop}>
        <View style={styles.top}>
          <Animated.View
            style={[styles.avatar, ringing && { transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) }] }]}
          >
            <Text style={{ fontSize: 48 }}>👤</Text>
          </Animated.View>
          <Text style={styles.name}>{name}</Text>
          <Text style={styles.status}>{LABEL[s.status]}</Text>
          {connected && <Dur />}
          {s.demo && <Text style={styles.demo}>Demo preview · no real audio</Text>}
          {!!s.error && s.status !== 'connected' && (
            <Text style={styles.err}>
              {s.error === 'calls_unavailable' ? 'Calling needs the latest app update.' : s.error === 'not_ready' ? 'Call not ready yet.' : 'Call failed. Please try again.'}
            </Text>
          )}
        </View>

        <View style={styles.controls}>
          {connected && (
            <View style={styles.ctrlRow}>
              <CircleBtn emoji={s.muted ? '🔇' : '🎤'} bg={s.muted ? C.accent : C.raised} label={s.muted ? 'Unmute' : 'Mute'} onPress={() => callEngine.toggleMute()} />
              <CircleBtn emoji="🔊" bg={s.speaker ? C.accent : C.raised} label="Speaker" onPress={() => callEngine.toggleSpeaker()} />
            </View>
          )}

          <View style={styles.ctrlRow}>
            {s.status === 'incoming' ? (
              <>
                <CircleBtn emoji="✕" bg={C.red} label="Decline" onPress={() => callEngine.reject()} />
                <CircleBtn emoji="📞" bg={C.green} label="Accept" onPress={() => callEngine.accept()} />
              </>
            ) : (
              <CircleBtn emoji="📴" bg={C.red} label="End" onPress={() => callEngine.hangUp()} />
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#0B0B0B', paddingTop: 90, paddingBottom: 56, justifyContent: 'space-between', alignItems: 'center' },
  top: { alignItems: 'center', paddingHorizontal: 24 },
  avatar: { width: 132, height: 132, borderRadius: 66, backgroundColor: C.yellowDim, alignItems: 'center', justifyContent: 'center', marginBottom: 26 },
  name: { color: C.text, fontSize: 26, fontWeight: '800' },
  status: { color: C.muted, fontSize: 16, marginTop: 8 },
  timer: { color: C.green, fontSize: 16, marginTop: 6, fontVariant: ['tabular-nums'] },
  demo: { color: C.yellow, fontSize: 12, marginTop: 10, opacity: 0.8 },
  err: { color: C.red, fontSize: 14, marginTop: 14, textAlign: 'center' },
  controls: { width: '100%', alignItems: 'center', gap: 28 },
  ctrlRow: { flexDirection: 'row', justifyContent: 'center', gap: 36 },
  circle: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center' },
  ctrlLabel: { color: C.muted, fontSize: 13, marginTop: 10 },
});
