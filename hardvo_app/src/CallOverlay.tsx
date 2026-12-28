/**
 * Global voice-call UI for the customer app. Mounted once (next to <AssistantFab/>); it subscribes to
 * the call engine and shows a full-screen sheet whenever a call is ringing, connecting or connected.
 * Driven entirely by `callEngine` — screens only `arm()` the order room and call `startCall()`.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { C } from './theme';
import { Icon } from './icons';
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
  const m = Math.floor(s / 60);
  return <Text style={styles.timer}>{`${m}:${String(s % 60).padStart(2, '0')}`}</Text>;
}

function CircleBtn({ icon, bg, label, onPress, active }: { icon: string; bg: string; label: string; onPress: () => void; active?: boolean }) {
  return (
    <Pressable onPress={onPress} style={{ alignItems: 'center', width: 86 }}>
      <View style={[styles.circle, { backgroundColor: bg }, active && styles.circleActive]}>
        <Icon name={icon} size={26} color={active ? C.dark : C.text} />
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
  const name = s.peerName || 'HARDVO rider';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => callEngine.hangUp()}>
      <View style={styles.backdrop}>
        <View style={styles.top}>
          <Animated.View
            style={[
              styles.avatar,
              ringing && { transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) }] },
            ]}
          >
            <Icon name="scooter" size={44} color={C.accent} />
          </Animated.View>
          <Text style={styles.name}>{name}</Text>
          <Text style={styles.status}>{LABEL[s.status]}</Text>
          {connected && <Dur />}
          {!!s.error && s.status !== 'connected' && (
            <Text style={styles.err}>
              {s.error === 'calls_unavailable'
                ? 'Calling needs the latest app update.'
                : s.error === 'not_ready'
                ? 'Call not ready yet.'
                : 'Call failed. Please try again.'}
            </Text>
          )}
        </View>

        <View style={styles.controls}>
          {connected && (
            <View style={styles.ctrlRow}>
              <CircleBtn icon="mic" bg={s.muted ? C.accent : C.raised} active={s.muted} label={s.muted ? 'Unmute' : 'Mute'} onPress={() => callEngine.toggleMute()} />
              <SpeakerBtn on={s.speaker} onPress={() => callEngine.toggleSpeaker()} />
            </View>
          )}

          <View style={styles.ctrlRow}>
            {s.status === 'incoming' ? (
              <>
                <CircleBtn icon="x" bg={C.red} label="Decline" onPress={() => callEngine.reject()} />
                <CircleBtn icon="phone" bg={C.green} label="Accept" onPress={() => callEngine.accept()} />
              </>
            ) : (
              <CircleBtn icon="phone" bg={C.red} label="End" onPress={() => callEngine.hangUp()} />
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

function SpeakerBtn({ on, onPress }: { on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ alignItems: 'center', width: 86 }}>
      <View style={[styles.circle, { backgroundColor: on ? C.accent : C.raised }, on && styles.circleActive]}>
        <Text style={{ fontSize: 24 }}>🔊</Text>
      </View>
      <Text style={styles.ctrlLabel}>Speaker</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#0B0B0B', paddingTop: 90, paddingBottom: 56, justifyContent: 'space-between', alignItems: 'center' },
  top: { alignItems: 'center', paddingHorizontal: 24 },
  avatar: { width: 132, height: 132, borderRadius: 66, backgroundColor: C.yellowDim, alignItems: 'center', justifyContent: 'center', marginBottom: 26 },
  name: { color: C.text, fontSize: 26, fontWeight: '800' },
  status: { color: C.muted, fontSize: 16, marginTop: 8 },
  timer: { color: C.green, fontSize: 16, marginTop: 6, fontVariant: ['tabular-nums'] },
  err: { color: C.red, fontSize: 14, marginTop: 14, textAlign: 'center' },
  controls: { width: '100%', alignItems: 'center', gap: 28 },
  ctrlRow: { flexDirection: 'row', justifyContent: 'center', gap: 36 },
  circle: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center' },
  circleActive: { borderWidth: 0 },
  ctrlLabel: { color: C.muted, fontSize: 13, marginTop: 10 },
});
