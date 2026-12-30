import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { BackBtn, Btn, Logo, notify, Screen, useBottomInset, useKeyboardHeight } from '../components';
import { PARTNER_TYPES, Role } from '../data';
import { Chip, Field, partnerLabel } from '../ui';
import { Icon } from '../icons';
import { useNav } from '../nav';
import { useStore } from '../store';
import { api, ApiError, errorMessage } from '../api/client';
import { BYPASS_OTP_CODE, DEV_OTP_BYPASS, OTP_BYPASS } from '../api/config';
import { LocationError, locateMe } from '../api/geo';
import { clearOtpSession, confirmOtp, onAutoVerified, otpEnabled, sendOtp } from '../api/otp';
import { C } from '../theme';
import { homeRoutes } from '../firstRun';

const fmtPhone = (p: string) => (p.length > 5 ? `${p.slice(0, 5)} ${p.slice(5)}` : p);
/**
 * True = skip Firebase and log in with the fixed test code (OTP_BYPASS), or, if no Firebase config
 * is in the build, the local dev-backend fallback (DEV_OTP_BYPASS). Either way the backend is called
 * with { phone } and no token.
 */
const devBypass = () => OTP_BYPASS || (DEV_OTP_BYPASS && !otpEnabled());
/** Firebase is used for OTP only when it's configured AND the test bypass is off. */
const otpViaFirebase = () => otpEnabled() && !OTP_BYPASS;

export function LoginScreen() {
  const nav = useNav();
  const { setPhone } = useStore();
  const [num, setNum] = useState('');
  const [sending, setSending] = useState(false);
  const bottom = useBottomInset();
  const valid = num.length === 10;
  const params = nav.route.params ?? {};
  const reason: string | undefined = params.reason;
  // Keep the mobile number field and "Send OTP" above the keyboard (iOS and Android).
  const kb = useKeyboardHeight();
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    if (kb > 0) {
      const t = setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
      return () => clearTimeout(t);
    }
  }, [kb]);

  return (
    <Screen>
      <View style={{ flex: 1 }}>
        <ScrollView
          ref={scroll}
          contentContainerStyle={{ flexGrow: 1, paddingBottom: Platform.OS === 'ios' ? kb : 0 }}
          keyboardShouldPersistTaps="handled">
          <View style={st.topBar}>
            {nav.stack.length > 1 ? (
              <Pressable style={st.close} onPress={nav.back} hitSlop={8}>
                <Icon name="x" size={20} />
              </Pressable>
            ) : (
              <View />
            )}
            <Text style={st.skip} onPress={() => (nav.stack.length > 1 ? nav.back() : nav.restore(homeRoutes()))}>
              {nav.stack.length > 1 ? 'Continue browsing' : 'Skip for now'}
            </Text>
          </View>
          <View style={[st.hero, reason ? { paddingTop: 10, paddingBottom: 18 } : null]}>
            <Logo height={reason ? 52 : 72} />
            <Text style={[st.tagline, { marginTop: 24 }]}>Built for every fix,</Text>
            <Text style={[st.tagline, { color: C.accent }]}>delivered in minutes.</Text>
            <View style={st.chips}>
              {[
                ['clock', '8-min delivery'],
                ['shield-check', 'Genuine brands'],
                ['rotate-ccw', 'Easy returns'],
              ].map(([icon, label]) => (
                <View key={label} style={st.chip}>
                  <Icon name={icon} size={16} color={C.accent} />
                  <Text style={st.chipText}>{label}</Text>
                </View>
              ))}
            </View>
          </View>

          <View style={[st.sheet, { paddingBottom: bottom + 20 }]}>
            {reason ? (
              <View style={st.reason}>
                <Icon name="lock" size={18} color={C.accent} />
                <Text style={{ color: C.text, fontSize: 14, fontWeight: '700', flex: 1 }}>{reason}</Text>
              </View>
            ) : null}
            <Text style={st.sheetTitle}>Log in or sign up</Text>
            <Text style={st.sheetSub}>We'll send a one-time code to your number.</Text>
            <Text style={st.fieldLabel}>MOBILE NUMBER</Text>
            <View style={st.phoneBox}>
              <Pressable style={st.cc}>
                <Text style={st.ccText}>+91</Text>
                <Icon name="chevron-down" size={14} color={C.muted} />
              </Pressable>
              <TextInput
                value={fmtPhone(num)}
                onChangeText={t => setNum(t.replace(/\D/g, '').slice(0, 10))}
                placeholder="98765 43210"
                placeholderTextColor={C.dim}
                keyboardType="number-pad"
                style={st.phoneInput}
                maxLength={11}
              />
            </View>
            <Btn
              title={sending ? 'Sending OTP…' : 'Send OTP'}
              icon={sending ? undefined : 'arrow-right'}
              style={{ marginTop: 16, opacity: sending ? 0.7 : 1 }}
              onPress={async () => {
                if (sending) return;
                if (!valid) {
                  notify('Enter a valid 10-digit mobile number');
                  return;
                }
                if (otpViaFirebase()) {
                  setSending(true);
                  try {
                    await sendOtp(num);
                  } catch (e) {
                    notify(errorMessage(e));
                    return;
                  } finally {
                    setSending(false);
                  }
                }
                setPhone(num);
                nav.push('Otp', params);
              }}
            />
            {/* Other ways in (first launch / logged-out): browse without an account; prices need the mobile login. */}
            {nav.stack.length <= 1 ? (
              <>
                <View style={st.orRow}>
                  <View style={st.orLine} />
                  <Text style={{ color: C.dim, fontSize: 12, fontWeight: '700' }}>OR</Text>
                  <View style={st.orLine} />
                </View>
                <Btn title="Continue as guest" variant="outline" icon="user" onPress={() => nav.restore(homeRoutes())} />
                <Text style={[st.terms, { marginTop: 8 }]}>Guests can browse and fill a cart. Log in any time to see prices and order.</Text>
              </>
            ) : null}
            <Text style={st.terms}>
              By continuing, you agree to our <Text style={st.link}>Terms</Text> and{' '}
              <Text style={st.link}>Privacy Policy</Text>.
            </Text>
          </View>
        </ScrollView>
      </View>
    </Screen>
  );
}

export function OtpScreen() {
  const nav = useNav();
  const { phone, loginWithPhone } = useStore();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [secs, setSecs] = useState(30);
  const bypass = devBypass();
  const ref = useRef<React.ComponentRef<typeof TextInput>>(null);
  const codeRef = useRef('');
  codeRef.current = code;
  const bottom = useBottomInset();
  const kb = useKeyboardHeight();

  useEffect(() => {
    if (secs <= 0) {
      return;
    }
    const t = setTimeout(() => setSecs(x => x - 1), 1000);
    return () => clearTimeout(t);
  }, [secs]);

  /** Module 2 + 3: Firebase checks the code → the backend verifies Firebase's token and identifies Customer / Partner. */
  const finish = async (idToken?: string) => {
    // No Firebase token → test-code login (the server checks the code for AUTH_TEST_PHONES on the live API).
    await loginWithPhone(phone, idToken, idToken ? undefined : codeRef.current);
    await clearOtpSession();
    // Fresh stack: hardware back from the role screen must not land on Login / OTP again.
    nav.reset('UserType', nav.route.params);
  };

  const verify = async () => {
    if (busy) return;
    if (code.length < 6) {
      notify('Enter the 6-digit code');
      return;
    }
    if (OTP_BYPASS && code !== BYPASS_OTP_CODE) {
      notify(`Test mode: enter ${BYPASS_OTP_CODE}`);
      return;
    }
    if (!otpEnabled() && !bypass) {
      notify('OTP verification is not set up in this build yet.');
      return;
    }
    setBusy(true);
    try {
      await finish(bypass ? undefined : await confirmOtp(phone, code));
    } catch (e) {
      notify(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  // Android can verify the number on its own (instant verification / auto-read SMS) — log straight in.
  const finishRef = useRef(finish);
  finishRef.current = finish;
  useEffect(() => {
    if (!otpViaFirebase()) return;
    return onAutoVerified(phone, token => {
      setBusy(true);
      finishRef.current(token).catch(e => {
        notify(errorMessage(e));
        setBusy(false);
      });
    });
  }, [phone]);

  const resend = async () => {
    if (resending) return;
    if (otpViaFirebase()) {
      setResending(true);
      try {
        await sendOtp(phone);
      } catch (e) {
        notify(errorMessage(e));
        return;
      } finally {
        setResending(false);
      }
    }
    setCode('');
    setSecs(30);
    notify('OTP resent');
  };

  return (
    <Screen>
      <View style={{ flex: 1, paddingHorizontal: 22, paddingBottom: Platform.OS === 'ios' ? kb : 0 }}>
        <View style={{ marginTop: 20 }}>
          <BackBtn />
        </View>
        <Text style={st.step}>STEP 2 OF 2 · VERIFY</Text>
        <Text style={st.otpTitle}>Enter the 6-digit code</Text>
        <Text style={st.otpSub}>
          {OTP_BYPASS ? 'Test login for ' : 'Sent by SMS to '}
          <Text style={{ color: C.text, fontWeight: '700' }}>+91 {fmtPhone(phone)}</Text>
          {' · '}
          <Text style={{ color: C.accent, fontWeight: '700' }} onPress={nav.back}>
            Edit
          </Text>
        </Text>

        <Pressable style={st.boxes} onPress={() => ref.current?.focus()}>
          {Array.from({ length: 6 }).map((_, i) => {
            const active = i === code.length;
            return (
              <View key={i} style={[st.box, active && st.boxActive]}>
                <Text style={st.boxText}>{code[i] ?? ''}</Text>
              </View>
            );
          })}
        </Pressable>
        <TextInput
          ref={ref}
          value={code}
          onChangeText={t => setCode(t.replace(/\D/g, '').slice(0, 6))}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="sms-otp"
          autoFocus
          maxLength={6}
          onSubmitEditing={verify}
          style={st.hidden}
        />

        <View style={st.resendRow}>
          {secs > 0 ? (
            <Text style={st.resend}>
              Didn't get it? Resend in{' '}
              <Text style={{ color: C.text, fontWeight: '700' }}>
                00:{String(secs).padStart(2, '0')}
              </Text>
            </Text>
          ) : (
            <Text style={[st.resend, { color: C.accent, fontWeight: '700' }]} onPress={resend}>
              {resending ? 'Sending…' : 'Resend OTP'}
            </Text>
          )}
        </View>

        <View style={{ flex: 1 }} />
        {!OTP_BYPASS ? (
          <View style={st.note}>
            <Icon name="lock" size={16} color={C.accent} />
            <Text style={st.noteText}>
              We'll auto-fill the code when the SMS arrives. Never share it with anyone.
            </Text>
          </View>
        ) : null}
        {OTP_BYPASS ? (
          <Text style={{ color: C.dim, fontSize: 12, marginTop: 14, textAlign: 'center' }}>
            Test mode: enter {BYPASS_OTP_CODE} to log in (no SMS sent).
          </Text>
        ) : bypass ? (
          <Text style={{ color: C.dim, fontSize: 12, marginTop: 14, textAlign: 'center' }}>
            Development build without Firebase: any 6-digit code works.
          </Text>
        ) : null}
        <Btn
          title={busy ? 'Verifying…' : 'Verify & continue'}
          onPress={busy ? undefined : verify}
          style={{ marginTop: 12, marginBottom: bottom + 20, opacity: busy ? 0.7 : 1 }}
        />
      </View>
    </Screen>
  );
}

/* ---------- Role choices from the Admin CRM (GET /onboarding/options) ---------- */

type Dept = { id: number; name: string };
/** EmployeesDepartmentType row (minus internal staff types) with its EmployeesDepartmentName rows. */
type RoleOption = { id: number; name: string; departments: Dept[] };

let roleCache: RoleOption[] | null = null;
/** Loads the role list (refreshed on every screen open: the CRM may add types) → { types, error, reload }. */
function useRoleOptions() {
  const [types, setTypes] = useState<RoleOption[] | null>(roleCache);
  const [error, setError] = useState<string | null>(null);
  const load = () => {
    setError(null);
    api<{ types: RoleOption[] }>('/onboarding/options')
      .then(r => setTypes((roleCache = r.types ?? [])))
      .catch(e => setError(errorMessage(e)));
  };
  useEffect(load, []);
  return { types, error, reload: load };
}

/** Icon for a CRM type / department name (unknown names get a generic icon). */
function roleIcon(name: string): string {
  const n = name.toLowerCase();
  if (/rwa|aoa|society|apartment/.test(n)) return 'building';
  if (/contract/.test(n)) return 'briefcase';
  if (/partner/.test(n)) return 'wrench';
  if (/plumb/.test(n)) return 'droplet';
  if (/electric/.test(n)) return 'zap';
  if (/carpent/.test(n)) return 'hammer';
  if (/paint/.test(n)) return 'roller';
  if (/fire/.test(n)) return 'flame';
  if (/maint/.test(n)) return 'building';
  if (/tool/.test(n)) return 'wrench';
  return 'users';
}

/** Line under a role: its department names. */
const roleBlurb = (t: RoleOption) =>
  t.departments.length
    ? `${t.departments.slice(0, 4).map(d => d.name).join(', ')}${t.departments.length > 4 ? ' & more' : ''}`
    : 'Special pricing after verification';

/** "Partner" uses trades; other types are categories. */
const isTradeType = (t?: RoleOption) => /partner/i.test(t?.name ?? '');

/* ---------- Module 3: User Type Check + role choice ---------- */

/**
 * After OTP: verified partners see their welcome card. Everyone else picks a role:
 *  Customer → app opens straight away. Partner / AOA-RWA → registration form (PartnerForm).
 * The step is saved per mobile number, so closing the app half-way brings the user back here (OnboardingGate).
 */
export function UserTypeScreen() {
  const nav = useNav();
  const { user, loggedIn, onboarding, chooseRole, logout } = useStore();
  const bottom = useBottomInset();
  const returnTo = nav.route.params?.returnTo;
  const proceed = () => nav.restore(returnTo ?? homeRoutes());
  const partner = user.type === 'partner';
  const roles = useRoleOptions();

  useEffect(() => {
    if (!loggedIn) return;
    if (onboarding.step === 'form') nav.replace('PartnerForm', { returnTo });
    else if (onboarding.step === 'done' && !partner) proceed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loggedIn, onboarding.step, partner]);

  if (!loggedIn || onboarding.step === 'checking' || onboarding.step === 'form' || (onboarding.step === 'done' && !partner)) {
    return (
      <Screen>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 30 }}>
          <View style={st.checkRing}>
            <ActivityIndicator size="large" color={C.accent} />
          </View>
          <Text style={[st.otpTitle, { fontSize: 24, textAlign: 'center', marginTop: 26 }]}>Setting up your account</Text>
          <Text style={[st.otpSub, { textAlign: 'center' }]}>Checking whether you're a customer or a HARDVO partner…</Text>
          <View style={{ marginTop: 30, gap: 12, alignSelf: 'stretch' }}>
            {['Number verified', 'Fetching account type', 'Loading your prices'].map((t, i) => (
              <View key={t} style={st.checkRow}>
                <Icon name={i === 0 ? 'check-circle' : 'clock'} size={18} color={i === 0 ? C.green : C.dim} />
                <Text style={{ color: i === 0 ? C.text : C.muted, fontSize: 15 }}>{t}</Text>
              </View>
            ))}
          </View>
        </View>
      </Screen>
    );
  }

  if (onboarding.step === 'role') {
    return (
      <Screen>
        <ScrollView contentContainerStyle={{ padding: 22, paddingBottom: bottom + 30, flexGrow: 1 }}>
          <Text style={[st.step, { marginTop: 30 }]}>NUMBER VERIFIED · +91 {fmtPhone(user.phone)}</Text>
          <Text style={st.otpTitle}>How will you use{'\n'}HARDVO?</Text>
          <Text style={st.otpSub}>Choose one to continue. Business accounts get special pricing after verification.</Text>
          <View style={{ marginTop: 24, gap: 12 }}>
            {[
              { id: 'customer' as Role, name: 'Customer', icon: 'user', blurb: 'Shop hardware for your home — start right away' },
              ...(roles.types ?? [])
                // Warehouse sign-up is hidden for now (only Customer, Partner, AoA/RWA or Contractor).
                // To show it again, delete this .filter line.
                .filter(t => !/warehouse/i.test(t.name))
                .map(t => ({ id: t.id as Role, name: t.name, icon: roleIcon(t.name), blurb: roleBlurb(t) })),
            ].map(r => (
              <Pressable
                key={String(r.id)}
                onPress={() => {
                  chooseRole(r.id);
                  if (r.id !== 'customer') nav.replace('PartnerForm', { returnTo });
                }}
                style={({ pressed }) => [st.roleOption, pressed && { borderColor: C.yellow, opacity: 0.9 }]}>
                <View style={[st.roleIcon, { width: 48, height: 48, borderRadius: 14 }]}>
                  <Icon name={r.icon} size={22} color={C.dark} />
                </View>
                <View style={{ flex: 1, marginLeft: 14 }}>
                  <Text style={{ color: C.text, fontSize: 18, fontWeight: '800' }}>{r.name}</Text>
                  <Text style={{ color: C.muted, fontSize: 13, marginTop: 3, lineHeight: 18 }}>{r.blurb}</Text>
                </View>
                <Icon name="chevron-right" size={20} color={C.muted} />
              </Pressable>
            ))}
            {!roles.types ? (
              roles.error ? (
                <Text style={[st.terms, { marginTop: 4 }]} onPress={roles.reload}>
                  {roles.error} <Text style={st.link}>Retry</Text>
                </Text>
              ) : (
                <ActivityIndicator color={C.accent} style={{ marginTop: 8 }} />
              )
            ) : null}
          </View>
          <View style={{ flex: 1 }} />
          <Text
            style={[st.terms, { marginTop: 24 }]}
            onPress={() => {
              logout();
              nav.reset('Login');
            }}>
            Not your number? <Text style={st.link}>Log out</Text>
          </Text>
        </ScrollView>
      </Screen>
    );
  }

  // Verified partner (Employees row, active).
  const pt = PARTNER_TYPES.find(x => x.id === user.partnerType);
  const firstName = (user.name || '').split(' ')[0] || 'there';
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 22, paddingBottom: bottom + 30, flexGrow: 1 }}>
        <Text style={[st.step, { marginTop: 30 }]}>ACCOUNT VERIFIED</Text>
        <Text style={st.otpTitle}>Welcome,{'\n'}{firstName}</Text>
        <View style={st.roleCard}>
          <View style={st.roleIcon}>
            <Icon name={pt?.icon ?? 'briefcase'} size={28} color={C.dark} />
          </View>
          <Text style={{ color: C.muted, fontSize: 13, fontWeight: '700', letterSpacing: 1.5, marginTop: 16 }}>
            YOU'RE SIGNED IN AS
          </Text>
          <Text style={{ color: C.text, fontSize: 26, fontWeight: '900', marginTop: 4 }}>{`${partnerLabel(user.partnerType)} Partner`}</Text>
          {user.business || user.partnerId ? (
            <Text style={{ color: C.muted, fontSize: 14, marginTop: 4 }}>
              {[user.business, user.partnerId ? `ID ${user.partnerId}` : null].filter(Boolean).join(' · ')}
            </Text>
          ) : null}
          <View style={{ height: 1, backgroundColor: C.border, marginVertical: 18 }} />
          {[
            ['tag', 'Partner prices on every product'],
            ['truck', 'Priority dispatch to your sites'],
            ['file-text', 'GST invoices on every order'],
          ].map(([icon, t]) => (
            <View key={t} style={st.perk}>
              <Icon name={icon} size={18} color={C.accent} />
              <Text style={{ color: C.text, fontSize: 15 }}>{t}</Text>
            </View>
          ))}
        </View>
        <View style={{ flex: 1 }} />
        <Btn title={returnTo ? 'Continue' : 'Start shopping'} icon="arrow-right" style={{ marginTop: 24 }} onPress={proceed} />
      </ScrollView>
    </Screen>
  );
}

/* ---------- Registration for any CRM department type (Employees table) ---------- */

type Form = Record<string, string>;
const FORM_KEYS = [
  'fullName', 'email', 'alternatePhone', 'gender', 'dateOfBirth', 'departmentId', 'societyName', 'addressLine', 'city', 'stateName',
  'zipCode', 'countryName', 'aadharNumber', 'panNumber', 'emergencyContactName', 'emergencyContactPhone',
] as const;
const GENDERS = ['Male', 'Female', 'Other'];

/** "25/08/1990" → "1990-08-25" (or null if it isn't a real past date). */
function isoDob(v: string): string | null {
  const m = v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const [, d, mo, y] = m;
  const dt = new Date(Number(y), Number(mo) - 1, Number(d));
  if (dt.getDate() !== Number(d) || dt.getMonth() !== Number(mo) - 1 || dt > new Date() || Number(y) < 1900) return null;
  return `${y}-${mo}-${d}`;
}
const fmtDob = (raw: string) => {
  const d = raw.replace(/\D/g, '').slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('/');
};

function validate(f: Form, type: RoleOption | undefined): string | null {
  if ((f.fullName ?? '').trim().length < 2) return 'Enter your full name';
  const depts = type?.departments ?? [];
  if (depts.length > 1 && !depts.some(d => String(d.id) === f.departmentId)) return isTradeType(type) ? 'Choose your trade' : 'Choose your category';
  if (f.email && !/^\S+@\S+\.\S+$/.test(f.email.trim())) return 'Enter a valid email';
  if (f.alternatePhone && !/^[6-9]\d{9}$/.test(f.alternatePhone)) return 'Enter a valid alternate mobile number';
  if (f.dateOfBirth && !isoDob(f.dateOfBirth)) return 'Enter date of birth as DD/MM/YYYY';
  if ((f.addressLine ?? '').trim().length < 5) return 'Enter your full address';
  if ((f.city ?? '').trim().length < 2) return 'Enter your city';
  if ((f.stateName ?? '').trim().length < 2) return 'Enter your state';
  if (!/^\d{6}$/.test(f.zipCode ?? '')) return 'Pincode must be 6 digits';
  if (f.aadharNumber && !/^\d{12}$/.test(f.aadharNumber.replace(/\s/g, ''))) return 'Aadhaar number must be 12 digits';
  if (f.panNumber && !/^[A-Z]{5}\d{4}[A-Z]$/.test(f.panNumber)) return 'Enter a valid PAN (e.g. ABCDE1234F)';
  if (f.emergencyContactPhone && !/^[6-9]\d{9}$/.test(f.emergencyContactPhone)) return 'Enter a valid emergency contact number';
  return null;
}

export function PartnerFormScreen() {
  const nav = useNav();
  const { user, loggedIn, onboarding, chooseRole, saveDraft, submitApplication, pinned } = useStore();
  const bottom = useBottomInset();
  const returnTo = nav.route.params?.returnTo;
  const role = onboarding.role;
  const [busy, setBusy] = useState(false);
  // The chosen type and its department names come from the Admin CRM tables.
  const roles = useRoleOptions();
  const type = roles.types?.find(t => t.id === role);
  const depts = type?.departments ?? [];
  const trade = isTradeType(type);
  // The CRM removed this type since it was picked → choose again.
  useEffect(() => {
    if (roles.types && !type && loggedIn) {
      chooseRole(null);
      nav.replace('UserType', { returnTo });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roles.types, type]);

  const [f, setF] = useState<Form>(() => ({
    countryName: 'India',
    fullName: user.name && user.name !== 'HARDVO customer' && user.name !== 'Guest' ? user.name : '',
    email: user.email || '',
    city: pinned?.city ?? '',
    stateName: pinned?.state ?? '',
    zipCode: pinned?.pincode ?? '',
    ...(onboarding.draft ?? {}),
  }));

  // Only one department for this type → pick it.
  useEffect(() => {
    if (depts.length === 1 && f.departmentId !== String(depts[0].id)) setF(x => ({ ...x, departmentId: String(depts[0].id) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depts.length]);

  // Keep what's typed on the phone (debounced) so it's still here if the app is closed.
  useEffect(() => {
    const t = setTimeout(() => saveDraft(f), 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f]);

  // Not on this step any more (e.g. logged out) → the gate / role screen takes over.
  useEffect(() => {
    if (loggedIn && onboarding.step === 'role') nav.replace('UserType', { returnTo });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loggedIn, onboarding.step]);

  const set = (k: (typeof FORM_KEYS)[number]) => (v: string) => setF(x => ({ ...x, [k]: v }));

  // Issue 4: detect location, reverse-geocode and PRE-FILL the editable address fields (the partner still
  // reviews and submits — nothing is auto-saved). On denial / failure, fall back to manual entry with a message.
  const [locating, setLocating] = useState(false);
  const useMyLocation = async () => {
    if (locating) return;
    setLocating(true);
    try {
      const a = await locateMe();
      const line = [a.house, a.area].filter(Boolean).join(', ') || a.formattedAddress || '';
      setF(x => ({
        ...x,
        addressLine: line || x.addressLine,
        city: a.city || x.city,
        stateName: a.state || x.stateName,
        zipCode: a.pincode || x.zipCode,
        countryName: x.countryName || 'India',
      }));
      notify('Address filled from your location — please check and edit before submitting.');
    } catch (e) {
      notify(e instanceof LocationError ? e.message : 'Could not detect location. Please type your address.');
    } finally {
      setLocating(false);
    }
  };

  const back = () => {
    saveDraft(f);
    chooseRole(null);
    nav.replace('UserType', { returnTo });
  };

  const submit = async () => {
    if (busy) return;
    if (!type) {
      notify(roles.error ?? 'Loading… please try again in a moment');
      if (roles.error) roles.reload();
      return;
    }
    const err = validate(f, type);
    if (err) {
      notify(err);
      return;
    }
    const body: Form = {};
    FORM_KEYS.forEach(k => {
      const v = (f[k] ?? '').trim();
      if (v) body[k] = v;
    });
    if (body.dateOfBirth) body.dateOfBirth = isoDob(body.dateOfBirth)!;
    if (body.aadharNumber) body.aadharNumber = body.aadharNumber.replace(/\s/g, '');
    const payload: Record<string, string | number> = { ...body };
    if (depts.some(d => String(d.id) === body.departmentId)) payload.departmentId = Number(body.departmentId);
    else delete payload.departmentId; // stale draft / no departments → the server picks or leaves it empty
    setBusy(true);
    try {
      const app = await submitApplication(payload);
      notify(
        app?.status === 'active'
          ? 'Registration complete — partner prices are on'
          : 'Details submitted. HARDVO will verify your account and switch on partner prices.',
      );
      nav.restore(returnTo ?? homeRoutes());
    } catch (e) {
      // Server validation → show the first field problem instead of "Invalid request".
      const detail = e instanceof ApiError && Array.isArray(e.details) ? e.details[0]?.message : undefined;
      notify(detail ?? (e instanceof Error && !(e instanceof ApiError) ? e.message : errorMessage(e)));
    } finally {
      setBusy(false);
    }
  };

  const societyLabel = trade ? 'SHOP / BUSINESS NAME' : 'SOCIETY / RWA / FIRM NAME';

  return (
    <Screen>
      <View style={st.formHead}>
        <CircleBtnBack onPress={back} />
        <View style={{ flex: 1, marginLeft: 14 }}>
          <Text style={{ color: C.text, fontSize: 20, fontWeight: '800' }}>{type?.name ?? 'Partner'} registration</Text>
          <Text style={{ color: C.muted, fontSize: 13, marginTop: 2 }}>+91 {fmtPhone(user.phone)} · verified</Text>
        </View>
      </View>
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: bottom + 30 }} keyboardShouldPersistTaps="handled">
        <View style={st.formNote}>
          <Icon name="shield-check" size={18} color={C.accent} />
          <Text style={{ color: C.yellowSoft, fontSize: 13, flex: 1, lineHeight: 19 }}>
            Fill in your details once. Your progress is saved — if you close the app you'll continue from here. Fields marked * are required.
          </Text>
        </View>

        <Text style={st.formSection}>PERSONAL DETAILS</Text>
        <Field label="FULL NAME *" value={f.fullName} onChangeText={set('fullName')} placeholder="As on your ID" autoCapitalize="words" />
        <Field label="EMAIL" value={f.email} onChangeText={set('email')} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" />
        <Field
          label="ALTERNATE MOBILE"
          value={f.alternatePhone}
          onChangeText={v => set('alternatePhone')(v.replace(/\D/g, '').slice(0, 10))}
          placeholder="10-digit number"
          keyboardType="number-pad"
        />
        <Text style={[st.fieldLabel, { marginTop: 14 }]}>GENDER</Text>
        <View style={st.chipRow}>
          {GENDERS.map(g => (
            <Chip key={g} label={g} on={f.gender === g} onPress={() => set('gender')(f.gender === g ? '' : g)} />
          ))}
        </View>
        <Field
          label="DATE OF BIRTH"
          value={f.dateOfBirth}
          onChangeText={v => set('dateOfBirth')(fmtDob(v))}
          placeholder="DD/MM/YYYY"
          keyboardType="number-pad"
        />

        <Text style={st.formSection}>{trade ? 'WORK DETAILS' : 'SOCIETY / BUSINESS DETAILS'}</Text>
        {!roles.types ? (
          roles.error ? (
            <Text style={[st.terms, { textAlign: 'left', marginTop: 14 }]} onPress={roles.reload}>
              {roles.error} <Text style={st.link}>Retry</Text>
            </Text>
          ) : (
            <ActivityIndicator color={C.accent} style={{ marginTop: 14, alignSelf: 'flex-start' }} />
          )
        ) : depts.length ? (
          <>
            <Text style={[st.fieldLabel, { marginTop: 14 }]}>{trade ? 'YOUR TRADE *' : 'CATEGORY *'}</Text>
            <View style={st.chipRow}>
              {depts.map(d => (
                <Chip
                  key={d.id}
                  label={d.name}
                  icon={roleIcon(d.name)}
                  on={f.departmentId === String(d.id)}
                  onPress={() => set('departmentId')(String(d.id))}
                />
              ))}
            </View>
          </>
        ) : null}
        <Field label={societyLabel} value={f.societyName} onChangeText={set('societyName')} autoCapitalize="words" />

        <Text style={st.formSection}>ADDRESS</Text>
        <Pressable
          onPress={useMyLocation}
          disabled={locating}
          style={({ pressed }) => [st.locateBtn, (pressed || locating) && { opacity: 0.6 }]}>
          {locating ? <ActivityIndicator size="small" color={C.accent} /> : <Icon name="pin" size={18} color={C.accent} />}
          <Text style={{ color: C.accent, fontWeight: '800', fontSize: 14 }}>
            {locating ? 'Detecting your location…' : 'Use my current location'}
          </Text>
        </Pressable>
        <Field label="ADDRESS *" value={f.addressLine} onChangeText={set('addressLine')} placeholder="House / flat, street, area" multiline style={{ minHeight: 76, textAlignVertical: 'top' }} />
        <Field label="CITY *" value={f.city} onChangeText={set('city')} autoCapitalize="words" />
        <Field label="STATE *" value={f.stateName} onChangeText={set('stateName')} autoCapitalize="words" />
        <Field label="PINCODE *" value={f.zipCode} onChangeText={v => set('zipCode')(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" />
        <Field label="COUNTRY" value={f.countryName} onChangeText={set('countryName')} autoCapitalize="words" />

        <Text style={st.formSection}>KYC (OPTIONAL — SPEEDS UP VERIFICATION)</Text>
        <Field
          label="AADHAAR NUMBER"
          value={f.aadharNumber}
          onChangeText={v => set('aadharNumber')(v.replace(/\D/g, '').slice(0, 12))}
          placeholder="12 digits"
          keyboardType="number-pad"
        />
        <Field
          label="PAN NUMBER"
          value={f.panNumber}
          onChangeText={v => set('panNumber')(v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10))}
          placeholder="ABCDE1234F"
          autoCapitalize="characters"
        />

        <Text style={st.formSection}>EMERGENCY CONTACT</Text>
        <Field label="CONTACT NAME" value={f.emergencyContactName} onChangeText={set('emergencyContactName')} autoCapitalize="words" />
        <Field
          label="CONTACT MOBILE"
          value={f.emergencyContactPhone}
          onChangeText={v => set('emergencyContactPhone')(v.replace(/\D/g, '').slice(0, 10))}
          placeholder="10-digit number"
          keyboardType="number-pad"
        />

        <Btn
          title={busy ? 'Submitting…' : 'Submit & continue'}
          icon={busy ? undefined : 'arrow-right'}
          style={{ marginTop: 26, opacity: busy ? 0.7 : 1 }}
          onPress={busy ? undefined : submit}
        />
        <Text style={[st.terms, { marginTop: 12 }]}>HARDVO verifies every partner account. Partner prices start once your account is approved.</Text>
      </ScrollView>
    </Screen>
  );
}

function CircleBtnBack({ onPress }: { onPress: () => void }) {
  return (
    <Pressable style={st.close} onPress={onPress} hitSlop={8}>
      <Icon name="chevron-left" size={20} />
    </Pressable>
  );
}

/**
 * Keeps a logged-in user on the role / form step until it's finished — also after the app is closed and reopened.
 * While the step is still being looked up after launch, covers the app so prices / screens don't flash.
 */
export function OnboardingGate() {
  const nav = useNav();
  const { loggedIn, onboarding } = useStore();
  const name = nav.route.name;
  useEffect(() => {
    if (!loggedIn) return;
    if (onboarding.step === 'role' && name !== 'UserType') nav.reset('UserType');
    else if (onboarding.step === 'form' && name !== 'PartnerForm' && name !== 'UserType') nav.reset('PartnerForm');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loggedIn, onboarding.step, name]);
  if (loggedIn && onboarding.step === 'checking' && name !== 'UserType') {
    return (
      <View style={[StyleSheet.absoluteFill, { backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' }]}>
        <ActivityIndicator size="large" color={C.accent} />
      </View>
    );
  }
  return null;
}

/* ---------- Module 4: Session Handling ---------- */

export function SessionExpiredModal() {
  const { sessionExpired, setSessionExpired, logout } = useStore();
  const nav = useNav();
  return (
    <Modal visible={sessionExpired} transparent animationType="fade" statusBarTranslucent>
      <View style={st.modalScrim}>
        <View style={st.modal}>
          <View style={[st.roleIcon, { backgroundColor: C.yellowDim, alignSelf: 'center' }]}>
            <Icon name="lock" size={26} color={C.accent} />
          </View>
          <Text style={{ color: C.text, fontSize: 22, fontWeight: '800', textAlign: 'center', marginTop: 16 }}>
            Session expired
          </Text>
          <Text style={{ color: C.muted, fontSize: 15, textAlign: 'center', marginTop: 8, lineHeight: 21 }}>
            For your security you've been signed out after a period of inactivity. Your cart is saved — log in again to
            continue.
          </Text>
          <Btn
            title="Log in again"
            style={{ marginTop: 22 }}
            onPress={() => {
              setSessionExpired(false);
              logout();
              nav.push('Login', { returnTo: nav.stack, reason: 'Your session expired' });
            }}
          />
          <Btn
            title="Continue as guest"
            variant="ghost"
            style={{ marginTop: 8, borderWidth: 0 }}
            onPress={() => {
              setSessionExpired(false);
              logout();
            }}
          />
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  orRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 18, marginBottom: 14 },
  orLine: { flex: 1, height: 1, backgroundColor: C.border },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingTop: 10 },
  close: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  skip: { color: C.accent, fontSize: 15, fontWeight: '700', paddingVertical: 8 },
  reason: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: C.tint,
    borderWidth: 1,
    borderColor: C.tintBorder,
    borderRadius: 14,
    padding: 12,
    marginBottom: 18,
  },
  checkRing: { width: 96, height: 96, borderRadius: 48, borderWidth: 1, borderColor: C.border, backgroundColor: C.card2, alignItems: 'center', justifyContent: 'center' },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card2, borderRadius: 14, borderWidth: 1, borderColor: C.border, padding: 14 },
  roleCard: { backgroundColor: C.card, borderRadius: 24, borderWidth: 1, borderColor: C.tintBorder, padding: 22, marginTop: 26 },
  roleIcon: { width: 60, height: 60, borderRadius: 18, backgroundColor: C.yellow, alignItems: 'center', justifyContent: 'center' },
  perk: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7 },
  modalScrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', justifyContent: 'center', padding: 24 },
  modal: { backgroundColor: C.card, borderRadius: 26, borderWidth: 1, borderColor: C.border, padding: 24 },
  hero: { paddingHorizontal: 40, paddingTop: 50, paddingBottom: 30, alignItems: 'stretch' },
  tagline: { color: C.text, fontSize: 24, fontWeight: '800', textAlign: 'center' },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
    marginTop: 20,
    marginHorizontal: -20,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 30,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  chipText: { color: C.textSoft, fontSize: 14 },
  sheet: {
    marginTop: 'auto',
    backgroundColor: C.bg,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: C.border,
    paddingHorizontal: 22,
    paddingTop: 30,
  },
  sheetTitle: { color: C.text, fontSize: 28, fontWeight: '800' },
  sheetSub: { color: C.muted, fontSize: 15, marginTop: 4 },
  fieldLabel: { color: C.muted, fontSize: 12, fontWeight: '700', letterSpacing: 1.2, marginTop: 22, marginBottom: 8 },
  phoneBox: {
    flexDirection: 'row',
    borderWidth: 1.5,
    borderColor: C.yellow,
    borderRadius: 16,
    height: 56,
    backgroundColor: C.input,
    overflow: 'hidden',
  },
  cc: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    borderRightWidth: 1,
    borderRightColor: C.border,
  },
  ccText: { color: C.text, fontSize: 17, fontWeight: '700' },
  phoneInput: { flex: 1, color: C.text, fontSize: 18, paddingHorizontal: 14, letterSpacing: 1 },
  terms: { color: C.muted, fontSize: 13, textAlign: 'center', marginTop: 18 },
  link: { color: C.accent, textDecorationLine: 'underline' },
  step: { color: C.accent, fontSize: 12, fontWeight: '800', letterSpacing: 1.5, marginTop: 34 },
  otpTitle: { color: C.text, fontSize: 34, fontWeight: '800', marginTop: 8, lineHeight: 40 },
  otpSub: { color: C.muted, fontSize: 15, marginTop: 10 },
  boxes: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 34 },
  box: {
    width: '14.5%',
    aspectRatio: 0.76,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.map,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxActive: {
    borderColor: C.yellow,
    borderWidth: 2,
    shadowColor: C.yellow,
    shadowOpacity: 0.4,
    shadowRadius: 6,
  },
  boxText: { color: C.text, fontSize: 24, fontWeight: '800' },
  hidden: { position: 'absolute', opacity: 0, width: 1, height: 1 },
  resendRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 22 },
  resend: { color: C.muted, fontSize: 14 },
  note: {
    flexDirection: 'row',
    gap: 14,
    alignItems: 'center',
    backgroundColor: C.card2,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 16,
    padding: 18,
  },
  noteText: { color: C.muted, fontSize: 13, flex: 1, lineHeight: 19 },
  roleOption: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.border, padding: 16 },
  formHead: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.border },
  formNote: { flexDirection: 'row', gap: 12, alignItems: 'center', backgroundColor: C.tint, borderWidth: 1, borderColor: C.tintBorder, borderRadius: 16, padding: 14 },
  formSection: { color: C.accent, fontSize: 12, fontWeight: '800', letterSpacing: 1.5, marginTop: 28 },
  locateBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 12, height: 46, borderRadius: 12, borderWidth: 1.5, borderColor: C.yellow, backgroundColor: C.yellowDim },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
