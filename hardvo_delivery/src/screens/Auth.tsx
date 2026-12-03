/** Module 1 — Delivery login: mobile number → OTP → backend checks the number is an active delivery employee. */
import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { errorMessage, login, Session } from '../api';
import { DEMO_MODE, DEV_OTP_BYPASS } from '../config';
import { clearOtpSession, confirmOtp, onAutoVerified, otpEnabled, sendOtp as sendSms } from '../otp';
import { C } from '../theme';
import { Button, Screen, T, useKeyboardHeight } from '../ui';

export function LoginScreen({ onLoggedIn }: { onLoggedIn: (s: Session) => void }) {
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [secs, setSecs] = useState(0);
  // Development fallback only while the Firebase config file is missing from the build.
  const bypass = DEMO_MODE || (DEV_OTP_BYPASS && !otpEnabled());
  const kb = useKeyboardHeight();
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    if (kb) setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
  }, [kb]);

  const validPhone = /^[6-9]\d{9}$/.test(phone);

  useEffect(() => {
    if (secs <= 0) return;
    const t = setTimeout(() => setSecs(x => x - 1), 1000);
    return () => clearTimeout(t);
  }, [secs]);

  const sendOtp = async () => {
    setError('');
    if (!otpEnabled() && !bypass) {
      setError('OTP service is not configured yet. Contact HARDVO support.');
      return;
    }
    if (!DEMO_MODE && otpEnabled()) {
      setBusy(true);
      try {
        await sendSms(phone);
      } catch (e) {
        setError(errorMessage(e));
        return;
      } finally {
        setBusy(false);
      }
    }
    setOtp('');
    setSecs(30);
    setStep('otp');
  };

  const finish = async (idToken?: string) => {
    const s = await login(phone, idToken);
    await clearOtpSession();
    onLoggedIn(s);
  };

  const verify = async () => {
    setError('');
    setBusy(true);
    try {
      await finish(bypass ? undefined : await confirmOtp(phone, otp));
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  // Android can verify the number on its own (instant verification / auto-read SMS) — log straight in.
  const finishRef = useRef(finish);
  finishRef.current = finish;
  useEffect(() => {
    if (DEMO_MODE || step !== 'otp' || !otpEnabled()) return;
    return onAutoVerified(phone, token => {
      setBusy(true);
      finishRef.current(token).catch(e => {
        setError(errorMessage(e));
        setBusy(false);
      });
    });
  }, [step, phone]);

  return (
    <Screen>
      <ScrollView
        ref={scroll}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, padding: 24, paddingBottom: 24 + kb }}>
        <View style={st.logoRow}>
          <View style={st.logo}>
            <Text style={st.logoTxt}>H</Text>
          </View>
          <View>
            <Text style={st.brand}>HARDVO</Text>
            <Text style={T.muted}>Delivery Partner</Text>
            {DEMO_MODE ? <Text style={{ color: C.yellow, fontSize: 11, fontWeight: '800', marginTop: 4 }}>DEMO MODE · API AND OTP OFFLINE</Text> : null}
          </View>
        </View>

        <View style={{ flex: 1, justifyContent: 'center', paddingVertical: 32 }}>
          {step === 'phone' ? (
            <>
              <Text style={T.h1}>Log in to{'\n'}start delivering</Text>
              <Text style={[T.body, { marginTop: 10, color: C.muted }]}>Use the mobile number registered with HARDVO as a delivery employee.</Text>
              <View style={st.inputRow}>
                <Text style={st.prefix}>+91</Text>
                <TextInput
                  value={phone}
                  onChangeText={t => setPhone(t.replace(/\D/g, '').slice(0, 10))}
                  placeholder="10-digit mobile number"
                  placeholderTextColor={C.dim}
                  keyboardType="number-pad"
                  autoFocus
                  style={st.input}
                />
              </View>
            </>
          ) : (
            <>
              <Text style={T.h1}>Enter the{'\n'}6-digit code</Text>
              <Text style={[T.body, { marginTop: 10, color: C.muted }]}>
                Sent to +91 {phone}.{' '}
                <Text style={{ color: C.yellow }} onPress={() => (setStep('phone'), setOtp(''), setError(''))}>
                  Change
                </Text>
              </Text>
              <TextInput
                value={otp}
                onChangeText={t => setOtp(t.replace(/\D/g, '').slice(0, 6))}
                placeholder="••••••"
                placeholderTextColor={C.dim}
                keyboardType="number-pad"
                autoComplete="sms-otp"
                textContentType="oneTimeCode"
                autoFocus
                style={[st.inputRow, st.otp]}
              />
              {DEMO_MODE ? <Text style={[T.muted, { marginTop: 8 }]}>Design preview: enter any 6-digit code.</Text> : bypass ? <Text style={[T.muted, { marginTop: 8 }]}>Development build without Firebase: any 6-digit code works.</Text> : null}
              <Text style={[T.muted, { marginTop: 14 }]}>
                {secs > 0 ? (
                  `Didn't get it? Resend in 00:${String(secs).padStart(2, '0')}`
                ) : (
                  <Text style={{ color: C.yellow, fontWeight: '700' }} onPress={busy ? undefined : sendOtp}>
                    Resend OTP
                  </Text>
                )}
              </Text>
            </>
          )}
          {error ? <Text style={st.error}>{error}</Text> : null}
        </View>

        {step === 'phone' ? (
          <Button title={DEMO_MODE ? 'Continue' : 'Send OTP'} disabled={!validPhone} loading={busy} onPress={sendOtp} />
        ) : (
          <Button title="Verify & log in" disabled={otp.length !== 6} loading={busy} onPress={verify} />
        )}
        <Pressable style={{ marginTop: 14, alignSelf: 'center' }}>
          <Text style={[T.muted, { textAlign: 'center' }]}>Only HARDVO delivery employees can log in.</Text>
        </Pressable>
        {Platform.OS === 'ios' ? null : <View style={{ height: 8 }} />}
      </ScrollView>
    </Screen>
  );
}

const st = StyleSheet.create({
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8 },
  logo: { width: 44, height: 44, borderRadius: 12, backgroundColor: C.yellow, alignItems: 'center', justifyContent: 'center' },
  logoTxt: { color: C.dark, fontSize: 24, fontWeight: '900' },
  brand: { color: C.text, fontSize: 20, fontWeight: '900', letterSpacing: 2 },
  inputRow: {
    marginTop: 28,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.input,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 14,
    height: 58,
    paddingHorizontal: 16,
  },
  prefix: { color: C.text, fontSize: 18, fontWeight: '700', marginRight: 10 },
  input: { flex: 1, color: C.text, fontSize: 18, fontWeight: '600', letterSpacing: 1 },
  otp: { color: C.text, fontSize: 26, fontWeight: '800', letterSpacing: 12, textAlign: 'center' },
  error: { color: C.red, marginTop: 14, fontSize: 14 },
});
