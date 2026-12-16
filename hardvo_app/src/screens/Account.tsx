import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { Btn, Header, notify, PromoBanner, Screen, SectionLabel, useBottomInset } from '../components';
import { CATEGORIES, COUPON, FREE_DELIVERY_AT, PARTNER_TYPES, SUPPORT_EMAIL, WHATSAPP } from '../data';
import { Icon } from '../icons';
import { useNav } from '../nav';
import { useStore } from '../store';
import { Field, partnerLabel, TabBar } from '../ui';
import { C, rupee } from '../theme';
import { fetchProductsRaw, offerLabel, toPage } from '../api/catalog';
import { errorMessage } from '../api/client';
import { useCachedApi } from '../api/hooks';
import { finishFirstRun } from '../firstRun';
import { DEFAULT_CENTER, GeoAddress, LocationError, locateMe, mapImageUrl, newSearchSession, placeDetails, PlaceHit, searchPlaces } from '../api/geo';

export function WalletScreen() {
  const nav = useNav();
  const bottom = useBottomInset();
  const { user } = useStore();
  const balance = user.walletBalance ?? 0;
  return (
    <Screen bg={C.black}>
      <Header title="HARDVO Wallet" />
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: bottom + 30 }}>
        <View style={st.walletCard}>
          <Svg style={StyleSheet.absoluteFill} viewBox="0 0 300 220" preserveAspectRatio="xMaxYMin slice">
            {[45, 70, 100].map(r => (
              <Circle key={r} cx="255" cy="45" r={r} stroke={C.tintBorder} strokeWidth="1" fill="none" />
            ))}
          </Svg>
          <Text style={st.walletLabel}>AVAILABLE BALANCE</Text>
          <Text style={st.balance}>{rupee(balance)}</Text>
          <Text style={{ color: C.muted, fontSize: 14 }}>
            {balance > 0 ? 'Contact HARDVO support to use your wallet balance on an order.' : 'Your HARDVO wallet is empty.'}
          </Text>
          <Btn title="Continue shopping" style={{ marginTop: 20 }} onPress={() => nav.reset('Home')} />
        </View>

        <SectionLabel style={{ marginTop: 28, marginBottom: 12 }}>WAYS TO SAVE</SectionLabel>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {[
            ['tag', 'Coupons', 'Offers at checkout'],
            ['truck', `Order ₹${FREE_DELIVERY_AT}+`, 'Free delivery'],
            ['briefcase', 'Partner', 'Trade prices'],
          ].map(([icon, t, sub]) => (
            <Pressable key={t} style={st.earn} onPress={() => nav.push(icon === 'briefcase' ? 'PartnerInfo' : 'Offers')}>
              <Icon name={icon} size={24} color={C.accent} />
              <Text style={st.earnTitle}>{t}</Text>
              <Text style={st.earnSub}>{sub}</Text>
            </Pressable>
          ))}
        </View>

        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 28, marginBottom: 4 }}>
          <SectionLabel>YOUR SAVINGS</SectionLabel>
          <Text style={{ color: C.accent, fontWeight: '700', fontSize: 15 }} onPress={() => nav.push('Savings')}>
            See all
          </Text>
        </View>
        <Text style={{ color: C.muted, fontSize: 14, marginTop: 8 }}>Wallet transaction history will appear here once it's available.</Text>
      </ScrollView>
    </Screen>
  );
}

const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Savings computed from the user's real orders (product discounts + coupons). */
export function SavingsScreen() {
  const { orders, ordersLoading } = useStore();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const bottom = useBottomInset();
  const valid = orders.filter(o => o.stage >= 0 && o.dateIso && new Date(o.dateIso).getFullYear() === year);
  const months: [string, number][] = Array.from({ length: 6 }, (_, i) => {
    const m = year === now.getFullYear() ? now.getMonth() - 5 + i : 6 + i;
    const mm = (m + 12) % 12;
    const y = m < 0 ? year - 1 : year;
    const v = orders
      .filter(o => o.stage >= 0 && o.dateIso && new Date(o.dateIso).getFullYear() === y && new Date(o.dateIso).getMonth() === mm)
      .reduce((a, o) => a + o.saved, 0);
    return [MONTH[mm], Math.round(v)];
  });
  const total = valid.reduce((a, o) => a + o.saved, 0);
  const savedBy: [string, number][] = [
    ['Product discounts', Math.round(valid.reduce((a, o) => a + (o.productSaved ?? 0), 0))],
    ['Coupons', Math.round(valid.reduce((a, o) => a + (o.couponSaved ?? 0), 0))],
  ];
  const max = Math.max(1, ...months.map(m => m[1]));
  const maxSaved = Math.max(1, ...savedBy.map(m => m[1]));
  return (
    <Screen bg={C.black}>
      <Header
        title="Your savings"
        right={
          <Pressable style={st.year} onPress={() => setYear(y => (y === now.getFullYear() ? y - 1 : now.getFullYear()))}>
            <Text style={{ color: C.text, fontSize: 16 }}>{year}</Text>
            <Icon name="chevron-down" size={16} color={C.text} />
          </Pressable>
        }
      />
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: bottom + 30 }}>
        <Text style={{ color: C.muted, fontSize: 15 }}>Total saved with HARDVO in {year}</Text>
        <Text style={st.bigSaved}>{rupee(Math.round(total))}</Text>
        <Text style={{ color: C.muted, fontSize: 15 }}>across {valid.length} order{valid.length === 1 ? '' : 's'}</Text>
        {ordersLoading && !orders.length ? <ActivityIndicator color={C.accent} style={{ marginTop: 20 }} /> : null}

        <View style={st.chart}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 190, gap: 10 }}>
            {months.map(([m, v], i) => {
              const last = i === months.length - 1;
              return (
                <View key={m + i} style={{ flex: 1, alignItems: 'center' }}>
                  <Text style={[st.barVal, last && { color: C.accent }]}>₹{v}</Text>
                  <View style={[st.bar, { height: Math.max(2, (v / max) * 150) }, last && { backgroundColor: C.yellow }]} />
                </View>
              );
            })}
          </View>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
            {months.map(([m], i) => (
              <Text key={m + i} style={st.barLabel}>
                {m}
              </Text>
            ))}
          </View>
        </View>

        <SectionLabel style={{ marginTop: 26, marginBottom: 4 }}>WHERE YOU SAVED</SectionLabel>
        {savedBy.map(([label, v], i) => (
          <View key={label} style={{ marginTop: 14 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ color: C.text, fontSize: 17 }}>{label}</Text>
              <Text style={{ color: C.text, fontSize: 17, fontWeight: '800' }}>₹{v}</Text>
            </View>
            <View style={st.hTrack}>
              <View
                style={{
                  width: `${(v / maxSaved) * 100}%`,
                  height: 8,
                  borderRadius: 4,
                  backgroundColor: i === 0 ? C.yellow : C.dim,
                }}
              />
            </View>
          </View>
        ))}

        <View style={st.tip}>
          <Icon name="bulb" size={24} color={C.accent} />
          <View style={{ flex: 1, marginLeft: 14 }}>
            <Text style={{ color: C.text, fontSize: 17, fontWeight: '700' }}>Smart tip</Text>
            <Text style={{ color: C.yellowSoft, fontSize: 15, marginTop: 4, lineHeight: 22 }}>
              Club small orders above ₹{FREE_DELIVERY_AT} to get free delivery{COUPON.code ? `, and use ${COUPON.code} at checkout` : ''}.
            </Text>
          </View>
        </View>
      </ScrollView>
    </Screen>
  );
}

export function OffersScreen() {
  const nav = useNav();
  const { bill, setCouponApplied, offers, isPartner } = useStore();
  const bottom = useBottomInset();
  // Drive the free-delivery offer from the real cart total (guard against a not-yet-priced / empty cart).
  const threshold = bill.freeDeliveryAt ?? FREE_DELIVERY_AT;
  const cartTotal = Math.max(0, bill.itemTotal - bill.coupon);
  const unlocked = bill.count > 0 && (bill.delivery === 0 || cartTotal >= threshold);
  const need = unlocked ? 0 : Math.max(0, threshold - cartTotal);
  const freeDeliverySub =
    cartTotal <= 0
      ? `Add items worth ₹${threshold}+ to your cart to get free delivery.`
      : unlocked
      ? 'Unlocked on your current cart.'
      : `Add ${rupee(need)} more to your cart to unlock it.`;
  const best = offers[0];
  // Decorative Lights → a real lights/decor category (never a single hardcoded product).
  const lightsCat = CATEGORIES.find(c =>
    /^(decorative[-\s]?lights?)$/i.test(c.slug ?? '') || /^(decorative lights?)$/i.test(c.fullName || c.name),
  );
  const openLights = () =>
    lightsCat ? nav.push('ProductList', { category: lightsCat.id, title: 'Decorative Lights' }) : nav.push('Search', { q: 'decorative lights' });
  const more = [
    ...offers.slice(1).map(o => [o.code, o.name || offerLabel(o), `${offerLabel(o)}${o.maxDiscount ? ` up to ₹${o.maxDiscount}` : ''}${o.minOrderAmount ? ` on orders above ₹${o.minOrderAmount}` : ''}.`, `Code: ${o.code}`]),
    ['FREE\nDELIVERY', `Free delivery above ₹${threshold}`, freeDeliverySub, unlocked ? 'Auto-applied' : `Above ₹${threshold}`],
    ['PRO', 'Partner pricing', 'Plumbers, electricians, carpenters and more get trade prices on every product.', 'For verified partners'],
  ];
  return (
    <Screen bg={C.black}>
      <Header title="Offers for you" />
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: bottom + 30 }}>
        {best ? (
          <View style={st.best}>
            <Svg style={StyleSheet.absoluteFill} viewBox="0 0 300 170" preserveAspectRatio="xMaxYMin slice">
              <Path d="M210 0 H270 L330 60 L250 140 L210 100 Z" fill="#E5A515" opacity="0.55" />
              <Circle cx="235" cy="30" r="12" stroke="#E5A515" strokeWidth="6" fill="none" />
            </Svg>
            <Text style={{ color: C.dark, fontWeight: '800', letterSpacing: 2, fontSize: 13 }}>BEST OFFER</Text>
            <Text style={st.bestTitle}>{best.name || offerLabel(best)}</Text>
            <Text style={{ color: '#3A2A00', marginTop: 6 }}>
              {offerLabel(best)}
              {best.maxDiscount ? ` up to ₹${best.maxDiscount}` : ''}
              {best.minOrderAmount ? ` · min order ₹${best.minOrderAmount}` : ''}
              {best.validTill ? ` · till ${new Date(best.validTill).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}
            </Text>
            <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
              <View style={st.codeBox}>
                <Text style={{ color: C.dark, fontWeight: '900', fontSize: 18, letterSpacing: 1.5 }}>{best.code}</Text>
              </View>
              {!isPartner && (
                <Pressable
                  style={st.copy}
                  onPress={() => {
                    setCouponApplied(true);
                    notify(`${best.code} will be applied to your cart`);
                  }}>
                  <Text style={{ color: C.text, fontWeight: '700', fontSize: 16 }}>Apply</Text>
                </Pressable>
              )}
            </View>
          </View>
        ) : (
          <Text style={{ color: C.muted, fontSize: 15 }}>No coupons right now — check back soon.</Text>
        )}

        <SectionLabel style={{ marginTop: 26, marginBottom: 12 }}>MORE WAYS TO SAVE</SectionLabel>
        {more.map(([tag, title, sub, foot]) => (
          <View key={title} style={st.offer}>
            <View style={st.offerTag}>
              <Text style={st.offerTagText}>{tag}</Text>
            </View>
            <View style={{ flex: 1, padding: 16 }}>
              <Text style={{ color: C.text, fontSize: 17, fontWeight: '700' }}>{title}</Text>
              <Text style={{ color: C.muted, fontSize: 14, marginTop: 4, lineHeight: 20 }}>{sub}</Text>
              <Text style={{ color: C.green, fontSize: 14, fontWeight: '700', marginTop: 6 }}>{foot}</Text>
            </View>
          </View>
        ))}
        <PromoBanner variant="lights" onPress={openLights} />
      </ScrollView>
    </Screen>
  );
}

export function ProfileScreen() {
  const nav = useNav();
  const { user, isPartner, orders, setSessionExpired, loggedIn, logout } = useStore();
  const rows: [string, string, string, () => void][] = [
    ['pin', 'Saved addresses', 'Home, work and site addresses', () => nav.push('Addresses')],
    ['heart', 'Wishlist', 'Products you saved', () => nav.push('ProductList', { wishlist: true })],
    ['tag', 'Offers & coupons', COUPON.code ? `${COUPON.code} and more` : 'Coupons from HARDVO', () => nav.push('Offers')],
    ['chat', 'Chat on WhatsApp', '+91 95606 78708', () => Linking.openURL(`https://wa.me/${WHATSAPP}`)],
    ['mail', 'Email support', SUPPORT_EMAIL, () => Linking.openURL(`mailto:${SUPPORT_EMAIL}`)],
    ['rotate-ccw', 'Returns & refunds', 'Easy returns on eligible items', () => notify('Returns & refunds')],
    ['file', 'Terms & privacy', 'Policies and secure payments', () => notify('Terms & privacy')],
  ];
  return (
    <Screen bg={C.black}>
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 120 }}>
        {!loggedIn && (
          <View style={st.guestCard}>
            <Text style={{ color: C.text, fontSize: 26, fontWeight: '900' }}>Hi there</Text>
            <Text style={{ color: C.muted, fontSize: 15, marginTop: 6, lineHeight: 21 }}>
              You're browsing as a guest. Log in to place orders, track deliveries and unlock partner prices.
            </Text>
            <Btn
              title="Log in with OTP"
              icon="arrow-right"
              style={{ marginTop: 18 }}
              onPress={() => nav.push('Login', { returnTo: nav.stack })}
            />
          </View>
        )}
        {/* 48 · User profile */}
        {loggedIn && (
        <>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12 }}>
          <View style={st.avatar}>
            <Text style={{ color: C.accent, fontSize: 28, fontWeight: '800' }}>{(user.name || '?')[0].toUpperCase()}</Text>
          </View>
          <View style={{ flex: 1, marginLeft: 16 }}>
            <Text style={{ color: C.text, fontSize: 24, fontWeight: '800' }}>{user.name}</Text>
            <Text style={{ color: C.muted, fontSize: 15, marginTop: 2 }}>
              +91 {user.phone.slice(0, 5)} {user.phone.slice(5)}
            </Text>
            <View style={[st.rolePill, isPartner && { backgroundColor: C.yellow }]}>
              <Icon name={isPartner ? 'shield-check' : 'user'} size={12} color={isPartner ? C.dark : C.accent} />
              <Text style={{ color: isPartner ? C.dark : C.accent, fontSize: 12, fontWeight: '800' }}>
                {isPartner ? `${partnerLabel(user.partnerType)} Partner` : 'Customer'}
              </Text>
            </View>
          </View>
          <Pressable style={st.edit} onPress={() => nav.push('EditProfile')}>
            <Icon name="pencil" size={20} />
          </Pressable>
        </View>

        {/* 49 · Partner information */}
        <Pressable style={st.partnerCard} onPress={() => nav.push('PartnerInfo')}>
          <View style={st.pIcon}>
            <Icon name={isPartner ? 'briefcase' : 'users'} size={22} color={C.dark} />
          </View>
          <View style={{ flex: 1, marginLeft: 14 }}>
            <Text style={{ color: C.text, fontSize: 16, fontWeight: '800' }}>
              {isPartner ? 'Partner information' : 'Become a HARDVO Partner'}
            </Text>
            <Text style={{ color: C.yellowSoft, fontSize: 13, marginTop: 2 }}>
              {isPartner ? [user.partnerCategory, user.partnerId ? `ID ${user.partnerId}` : null].filter(Boolean).join(' · ') : 'Plumbers, electricians, carpenters & more'}
            </Text>
          </View>
          <Icon name="chevron-right" size={18} color={C.accent} />
        </Pressable>

        <View style={st.summaryCard}>
          <Pressable style={{ flex: 1 }} onPress={() => nav.push('Wallet')}>
            <Text style={{ color: C.yellowSoft, fontSize: 14 }}>Wallet balance</Text>
            <Text style={{ color: C.accent, fontSize: 26, fontWeight: '900', marginTop: 4 }}>{rupee(user.walletBalance ?? 0)}</Text>
            <Text style={{ color: C.muted, fontSize: 14, marginTop: 4 }}>View wallet ›</Text>
          </Pressable>
          <View style={{ width: 1, backgroundColor: C.border, marginHorizontal: 18 }} />
          <Pressable style={{ flex: 1 }} onPress={() => nav.reset('Orders')}>
            <Text style={{ color: C.yellowSoft, fontSize: 14 }}>Orders</Text>
            <Text style={{ color: C.text, fontSize: 26, fontWeight: '900', marginTop: 4 }}>{orders.length}</Text>
            <Text style={{ color: C.muted, fontSize: 14, marginTop: 4 }}>View all ›</Text>
          </Pressable>
        </View>
        </>
        )}

        <View style={st.menu}>
          {rows.filter(r => loggedIn || !['Saved addresses'].includes(r[1])).map(([icon, title, sub, go], i) => (
            <Pressable key={title} onPress={go} style={[st.menuRow, i > 0 && { borderTopWidth: 1, borderTopColor: C.border }]}>
              <Icon name={icon} size={22} color={C.text} />
              <View style={{ flex: 1, marginLeft: 16 }}>
                <Text style={{ color: C.text, fontSize: 16, fontWeight: '600' }}>{title}</Text>
                <Text style={{ color: C.muted, fontSize: 13, marginTop: 2 }}>{sub}</Text>
              </View>
              <Icon name="chevron-right" size={18} color={C.dim} />
            </Pressable>
          ))}
        </View>

        <Pressable style={[st.menu, st.menuRow, { marginTop: 14 }]} onPress={() => nav.push('Modules')}>
          <Icon name="grid" size={22} color={C.accent} />
          <View style={{ flex: 1, marginLeft: 16 }}>
            <Text style={{ color: C.text, fontSize: 16, fontWeight: '600' }}>All app modules</Text>
            <Text style={{ color: C.muted, fontSize: 13, marginTop: 2 }}>Quick links to every module</Text>
          </View>
          <Icon name="chevron-right" size={18} color={C.dim} />
        </Pressable>

        {loggedIn && (
          <Btn
            title="Log out"
            leftIcon="logout"
            variant="outline"
            style={{ marginTop: 22 }}
            textStyle={{ color: C.red }}
            onPress={() => {
              logout();
              nav.reset('Home');
              notify('Logged out · you can keep browsing');
            }}
          />
        )}
        <Text style={{ color: C.dim, textAlign: 'center', marginTop: 18 }} onLongPress={() => loggedIn && setSessionExpired(true)}>
          HARDVO · Hardvo Solutions Pvt Ltd · v1.0
        </Text>
      </ScrollView>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
        <TabBar active="Profile" />
      </View>
    </Screen>
  );
}

/* ---------- 48 · Edit profile ---------- */

export function EditProfileScreen() {
  const nav = useNav();
  const { user, saveProfile } = useStore();
  const bottom = useBottomInset();
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [saving, setSaving] = useState(false);
  return (
    <Screen bg={C.black}>
      <Header title="Edit profile" />
      <ScrollView contentContainerStyle={{ padding: 18 }} keyboardShouldPersistTaps="handled">
        <View style={{ alignItems: 'center', marginTop: 6 }}>
          <View style={[st.avatar, { width: 96, height: 96, borderRadius: 48 }]}>
            <Text style={{ color: C.accent, fontSize: 38, fontWeight: '800' }}>{name[0] ?? '?'}</Text>
          </View>

        </View>
        <Field label="FULL NAME" value={name} onChangeText={setName} />
        <Field label="EMAIL" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
        <View style={{ marginTop: 14 }}>
          <Text style={st.fLabel}>MOBILE NUMBER</Text>
          <View style={st.locked}>
            <Text style={{ color: C.text, fontSize: 16, flex: 1 }}>+91 {user.phone}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Icon name="check-circle" size={16} color={C.green} />
              <Text style={{ color: C.green, fontWeight: '700' }}>Verified</Text>
            </View>
          </View>
          <Text style={{ color: C.dim, fontSize: 12, marginTop: 6 }}>Mobile number is your login and can't be changed here.</Text>
        </View>
        <View style={{ marginTop: 14 }}>
          <Text style={st.fLabel}>ACCOUNT TYPE</Text>
          <View style={st.locked}>
            <Text style={{ color: C.text, fontSize: 16, flex: 1 }}>
              {user.type === 'partner' ? `${partnerLabel(user.partnerType)} Partner` : 'Customer'}
            </Text>
            <Text style={{ color: C.dim, fontSize: 12 }}>Set by HARDVO</Text>
          </View>
        </View>
      </ScrollView>
      <View style={{ padding: 18, paddingBottom: bottom + 16 }}>
        <Btn
          title={saving ? 'Saving…' : 'Save changes'}
          onPress={async () => {
            if (saving) return;
            if (name.trim().length < 2 || (email.trim() && !/^\S+@\S+\.\S+$/.test(email.trim()))) {
              notify('Enter a valid name and email');
              return;
            }
            setSaving(true);
            try {
              await saveProfile({ name: name.trim(), email: email.trim() || undefined });
              notify('Profile updated');
              nav.back();
            } catch (e) {
              notify(errorMessage(e));
            } finally {
              setSaving(false);
            }
          }}
        />
      </View>
    </Screen>
  );
}

/* ---------- 49 · Partner information ---------- */

export function PartnerInfoScreen() {
  const nav = useNav();
  const { user, isPartner, loggedIn, onboarding, chooseRole } = useStore();
  const application = onboarding.application;
  const bottom = useBottomInset();
  const pt = PARTNER_TYPES.find(p => p.id === user.partnerType);
  const ptName = pt?.name ?? partnerLabel(user.partnerType);
  // A few popular products with this partner's price vs the customer price (module 21).
  const sample = useCachedApi(isPartner ? 'p:partner-sample' : null, () => fetchProductsRaw({ trending: true, pageSize: 6 }), toPage);
  const priced = (sample.data?.items ?? []).filter(p => p.customerPrice > p.price).slice(0, 3);

  if (!isPartner) {
    return (
      <Screen bg={C.black}>
        <Header title="HARDVO Partner" />
        <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: bottom + 30 }}>
          <View style={st.bestP}>
            <Text style={{ color: C.dark, fontWeight: '800', letterSpacing: 2, fontSize: 12 }}>FOR PROFESSIONALS</Text>
            <Text style={{ color: C.dark, fontSize: 28, fontWeight: '900', marginTop: 8, lineHeight: 34 }}>
              Partner prices on{'\n'}every product
            </Text>
            <Text style={{ color: '#3A2A00', marginTop: 8 }}>Trade prices below customer price, GST invoices, priority dispatch.</Text>
          </View>
          <SectionLabel style={{ marginTop: 24, marginBottom: 12 }}>WHO CAN JOIN</SectionLabel>
          {PARTNER_TYPES.map(t => (
            <View key={t.id} style={st.ptRow}>
              <View style={st.pIconSm}>
                <Icon name={t.icon} size={20} color={C.accent} />
              </View>
              <View style={{ flex: 1, marginLeft: 14 }}>
                <Text style={{ color: C.text, fontSize: 16, fontWeight: '700' }}>{t.name}</Text>
                <Text style={{ color: C.muted, fontSize: 13, marginTop: 2 }}>{t.blurb}</Text>
              </View>
            </View>
          ))}
          {application?.status === 'pending' ? (
            <View style={[st.tip, { marginTop: 20 }]}>
              <Icon name="clock" size={22} color={C.accent} />
              <View style={{ flex: 1, marginLeft: 14 }}>
                <Text style={{ color: C.text, fontSize: 16, fontWeight: '700' }}>Registration under review</Text>
                <Text style={{ color: C.yellowSoft, fontSize: 14, marginTop: 4 }}>
                  HARDVO is verifying your details. Partner prices switch on automatically once approved.
                </Text>
              </View>
            </View>
          ) : loggedIn ? (
            <Btn
              title="Register as Partner / AOA / RWA"
              icon="arrow-right"
              style={{ marginTop: 20 }}
              onPress={() => {
                chooseRole(null);
                nav.reset('UserType');
              }}
            />
          ) : (
            <Btn title="Apply on WhatsApp" leftIcon="chat" style={{ marginTop: 20 }} onPress={() => Linking.openURL(`https://wa.me/${WHATSAPP}?text=${encodeURIComponent('Hi HARDVO, I want to become a partner')}`)} />
          )}
          <Text style={{ color: C.dim, fontSize: 12, textAlign: 'center', marginTop: 10 }}>
            Partner accounts are verified and activated by the HARDVO team.
          </Text>
        </ScrollView>
      </Screen>
    );
  }

  return (
    <Screen bg={C.black}>
      <Header title="Partner information" />
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: bottom + 30 }}>
        <View style={st.idCard}>
          <Svg style={StyleSheet.absoluteFill} viewBox="0 0 300 200" preserveAspectRatio="xMaxYMin slice">
            {[45, 70, 100].map(r => (
              <Circle key={r} cx="260" cy="30" r={r} stroke={C.tintBorder} strokeWidth="1" fill="none" />
            ))}
          </Svg>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={st.pIcon}>
              <Icon name={pt?.icon ?? 'briefcase'} size={24} color={C.dark} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.accent, fontSize: 12, fontWeight: '800', letterSpacing: 1.5 }}>HARDVO PARTNER</Text>
              <Text style={{ color: C.text, fontSize: 22, fontWeight: '900' }}>{ptName}</Text>
            </View>
            <View style={st.verified}>
              <Icon name="shield-check" size={14} color={C.green} />
              <Text style={{ color: C.green, fontSize: 12, fontWeight: '800' }}>Verified</Text>
            </View>
          </View>
          <Text style={{ color: C.text, fontSize: 18, fontWeight: '700', marginTop: 18 }}>{user.name}</Text>
          {user.business ? <Text style={{ color: C.muted, fontSize: 14, marginTop: 2 }}>{user.business}</Text> : null}
          <View style={{ flexDirection: 'row', marginTop: 16 }}>
            {[
              ['PARTNER ID', user.partnerId ?? '—'],
              ['SINCE', user.since ?? '—'],
            ].map(([k, v]) => (
              <View key={k} style={{ flex: 1 }}>
                <Text style={{ color: C.dim, fontSize: 11, fontWeight: '700', letterSpacing: 1.2 }}>{k}</Text>
                <Text style={{ color: C.text, fontSize: 15, fontWeight: '800', marginTop: 3 }}>{v}</Text>
              </View>
            ))}
          </View>
        </View>

        <SectionLabel style={{ marginTop: 24, marginBottom: 6 }}>BUSINESS DETAILS</SectionLabel>
        <View style={st.menu}>
          {[
            ['Partner type', ptName],
            ['Society / area', user.business],
            ['Service area', user.serviceArea],
            ['Registered mobile', `+91 ${user.phone}`],
            ['Email', user.email],
          ]
            .filter(([, v]) => v)
            .map(([k, v], i) => (
            <View key={k} style={[st.kv, i > 0 && { borderTopWidth: 1, borderTopColor: C.border }]}>
              <Text style={{ color: C.muted, fontSize: 14 }}>{k}</Text>
              <Text style={{ color: C.text, fontSize: 14, fontWeight: '700', flexShrink: 1, textAlign: 'right' }}>{v}</Text>
            </View>
          ))}
        </View>

        <SectionLabel style={{ marginTop: 24, marginBottom: 12 }}>YOUR PRICING</SectionLabel>
        <View style={st.menu}>
          {sample.loading && !priced.length ? <ActivityIndicator color={C.accent} style={{ margin: 16 }} /> : null}
          {!sample.loading && !priced.length ? (
            <Text style={{ color: C.muted, fontSize: 14, padding: 16 }}>Your partner prices show on every product page.</Text>
          ) : null}
          {priced.map((p, i) => (
            <View key={p.id} style={[st.kv, i > 0 && { borderTopWidth: 1, borderTopColor: C.border }]}>
              <Text style={{ color: C.text, fontSize: 14, flex: 1 }} numberOfLines={1}>
                {p.name}
              </Text>
              <Text style={{ color: C.dim, fontSize: 13, textDecorationLine: 'line-through', marginHorizontal: 8 }}>{rupee(p.customerPrice)}</Text>
              <Text style={{ color: C.accent, fontSize: 15, fontWeight: '900' }}>{rupee(p.price)}</Text>
            </View>
          ))}
        </View>
        <Text style={{ color: C.dim, fontSize: 12, marginTop: 8 }}>
          Partner prices are set by HARDVO and update automatically.
        </Text>

        <View style={st.tip}>
          <Icon name="phone" size={22} color={C.accent} />
          <View style={{ flex: 1, marginLeft: 14 }}>
            <Text style={{ color: C.text, fontSize: 16, fontWeight: '700' }}>HARDVO partner support</Text>
            <Text style={{ color: C.yellowSoft, fontSize: 14, marginTop: 4 }}>+91 95606 78708</Text>
          </View>
          <Text style={{ color: C.accent, fontWeight: '800' }} onPress={() => Linking.openURL(`tel:+${WHATSAPP}`)}>
            Call
          </Text>
        </View>
      </ScrollView>
    </Screen>
  );
}

/* ---------- 5 · Delivery location (Google Maps via the backend) ---------- */

export function LocationScreen() {
  const nav = useNav();
  const { addresses, addressId, setAddressId, loggedIn, address, setPinned } = useStore();
  const bottom = useBottomInset();
  const [q, setQ] = useState('');
  const [places, setPlaces] = useState<PlaceHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState<string | null>(null); // 'gps' | placeId
  const [mapFailed, setMapFailed] = useState(false);
  const session = useRef(newSearchSession());
  /** First launch: this is the "set your delivery address" step after login (Zepto-style). Shown once. */
  const setup = !!nav.route.params?.setup;
  useEffect(() => {
    if (setup) finishFirstRun();
  }, [setup]);

  const center = address.latitude != null && address.longitude != null ? { latitude: Number(address.latitude), longitude: Number(address.longitude) } : DEFAULT_CENTER;

  // Saved addresses filtered by the search box.
  const hits = q ? addresses.filter(a => `${a.label} ${a.line1} ${a.line2} ${a.pincode}`.toLowerCase().includes(q.toLowerCase())) : [];

  // Google address search, debounced.
  useEffect(() => {
    const text = q.trim();
    if (text.length < 3) {
      setPlaces([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    let live = true;
    const t = setTimeout(() => {
      searchPlaces(text, session.current)
        .then(r => live && setPlaces(r))
        .catch(() => live && setPlaces([]))
        .finally(() => live && setSearching(false));
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);

  // Guests: just remember the location on this phone (no login needed) — it pre-fills the address form at checkout.
  // Logged-in users: open the address form pre-filled so they can save it.
  const openForm = (g: GeoAddress) => {
    setPinned(g);
    // In the first-launch setup, Home sits under the form so saving / going back lands on Home.
    if (loggedIn) setup ? nav.restore([{ name: 'Home' }, { name: 'Addresses', params: { prefill: g } }]) : nav.push('Addresses', { prefill: g });
    else {
      notify(`Delivering to ${(g.area ?? g.formattedAddress ?? 'your location').split(',').slice(0, 2).join(',')}`);
      nav.back();
    }
  };

  const locateGps = async () => {
    setBusy('gps');
    try {
      openForm(await locateMe());
    } catch (e) {
      notify(e instanceof LocationError ? e.message : errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const pickPlace = async (p: PlaceHit) => {
    setBusy(p.placeId);
    try {
      const g = await placeDetails(p.placeId, session.current);
      session.current = newSearchSession();
      openForm(g);
    } catch (e) {
      notify(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen>
      <View style={{ height: 230, backgroundColor: C.card }}>
        {mapFailed ? (
          <Svg width="100%" height="100%" viewBox="0 0 200 120" preserveAspectRatio="xMidYMid slice">
            {[15, 45, 75, 105].map(y => (
              <Path key={'h' + y} d={`M0 ${y} H200`} stroke={C.road} strokeWidth="5" />
            ))}
            {[25, 70, 120, 165].map(x => (
              <Path key={'v' + x} d={`M${x} 0 V120`} stroke={C.road} strokeWidth="5" />
            ))}
            <Path d="M0 120 L90 40 L200 20" stroke={C.roadMain} strokeWidth="7" fill="none" />
          </Svg>
        ) : (
          <Image source={{ uri: mapImageUrl(center.latitude, center.longitude, 420, 240) }} style={StyleSheet.absoluteFill} resizeMode="cover" onError={() => setMapFailed(true)} />
        )}
        <View style={st.mapPin}>
          <Icon name="pin" size={40} color={C.accent} fill={C.yellowDim} />
        </View>
        <View style={{ position: 'absolute', top: 16, left: 16 }}>
          <Pressable style={st.mapBack} onPress={nav.back}>
            <Icon name="chevron-left" size={20} />
          </Pressable>
        </View>
        <View style={st.serviceable}>
          <Icon name="zap" size={14} color={C.dark} />
          <Text style={{ color: C.dark, fontWeight: '800', fontSize: 13 }}>Delivering across Noida & Greater Noida</Text>
        </View>
      </View>
      <ScrollView style={st.locSheet} contentContainerStyle={{ padding: 18, paddingBottom: bottom + 30 }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ color: C.text, fontSize: 22, fontWeight: '800', flex: 1 }}>{setup ? 'Where should we deliver?' : 'Delivery location'}</Text>
          {setup ? (
            <Text style={{ color: C.accent, fontWeight: '800', fontSize: 14 }} onPress={nav.back}>
              Skip
            </Text>
          ) : null}
        </View>
        {setup ? (
          <Text style={{ color: C.muted, fontSize: 14, marginTop: 4 }}>Use GPS, search your area, or type your full address.</Text>
        ) : null}
        <View style={st.searchLoc}>
          <Icon name="search" size={18} color={C.muted} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Search area, society, sector or street"
            placeholderTextColor={C.dim}
            style={{ flex: 1, color: C.text, fontSize: 15 }}
            autoCorrect={false}
          />
          {searching ? <ActivityIndicator size="small" color={C.muted} /> : null}
        </View>

        <Pressable style={st.gps} onPress={busy ? undefined : locateGps}>
          {busy === 'gps' ? <ActivityIndicator size="small" color={C.accent} /> : <Icon name="locate" size={20} color={C.accent} />}
          <View style={{ flex: 1 }}>
            <Text style={{ color: C.accent, fontWeight: '800', fontSize: 15 }}>Use my current location</Text>
            <Text style={{ color: C.muted, fontSize: 12, marginTop: 2 }}>{busy === 'gps' ? 'Finding you…' : 'Using GPS'}</Text>
          </View>
          <Icon name="chevron-right" size={18} color={C.accent} />
        </Pressable>

        {/* Manual entry: house / flat, street, landmark, pincode. Saved addresses need a login. */}
        <Pressable
          style={[st.gps, { marginTop: 10 }]}
          onPress={() =>
            loggedIn
              ? setup
                ? nav.restore([{ name: 'Home' }, { name: 'Addresses', params: { manual: true } }])
                : nav.push('Addresses', { manual: true })
              : nav.push('Login', { returnTo: [{ name: 'Home' }, { name: 'Addresses', params: { manual: true } }], reason: 'Log in to save your address' })
          }>
          <Icon name="pencil" size={20} color={C.accent} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: C.accent, fontWeight: '800', fontSize: 15 }}>Type address manually</Text>
            <Text style={{ color: C.muted, fontSize: 12, marginTop: 2 }}>House / flat, street, landmark and pincode</Text>
          </View>
          <Icon name="chevron-right" size={18} color={C.accent} />
        </Pressable>

        {hits.map(h => (
          <Pressable
            key={h.id}
            style={st.hit}
            onPress={() => {
              setAddressId(h.id);
              nav.back();
            }}>
            <Icon name="home" size={18} color={C.muted} />
            <Text style={{ color: C.text, fontSize: 15, flex: 1 }} numberOfLines={1}>
              {h.label} · {[h.line1, h.line2].filter(Boolean).join(', ')}
            </Text>
          </Pressable>
        ))}
        {places.map(p => (
          <Pressable key={p.placeId} style={st.hit} onPress={busy ? undefined : () => pickPlace(p)}>
            {busy === p.placeId ? <ActivityIndicator size="small" color={C.accent} /> : <Icon name="pin" size={18} color={C.muted} />}
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }} numberOfLines={1}>
                {p.title}
              </Text>
              {p.subtitle ? (
                <Text style={{ color: C.muted, fontSize: 12, marginTop: 2 }} numberOfLines={1}>
                  {p.subtitle}
                </Text>
              ) : null}
            </View>
          </Pressable>
        ))}
        {q.trim().length >= 3 && !searching && !hits.length && !places.length ? <Text style={{ color: C.muted, marginTop: 12 }}>No places match "{q}".</Text> : null}

        {!q && (
          <Pressable
            style={[st.gps, { marginTop: 10 }]}
            onPress={() => (loggedIn ? nav.push('Addresses') : nav.push('Login', { returnTo: nav.stack, reason: 'Log in to save your delivery address' }))}>
            <Icon name="plus" size={20} color={C.accent} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.accent, fontWeight: '800', fontSize: 15 }}>Enter address manually</Text>
              <Text style={{ color: C.muted, fontSize: 12, marginTop: 2 }}>House, society and pincode</Text>
            </View>
          </Pressable>
        )}
        {loggedIn && !q && addresses.length > 0 && <SectionLabel style={{ marginTop: 22, marginBottom: 8 }}>SAVED ADDRESSES</SectionLabel>}
        {(loggedIn && !q ? addresses : []).map(a => (
          <Pressable
            key={a.id}
            style={[st.hit, { paddingVertical: 14 }]}
            onPress={() => {
              setAddressId(a.id);
              nav.back();
            }}>
            <Icon name={a.label === 'Home' ? 'home' : a.label === 'Work' ? 'briefcase' : 'building'} size={20} color={a.id === addressId ? C.accent : C.muted} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.text, fontSize: 15, fontWeight: '700' }}>{a.label}</Text>
              <Text style={{ color: C.muted, fontSize: 13, marginTop: 2 }} numberOfLines={1}>
                {[a.line1, a.line2].filter(Boolean).join(', ')}
              </Text>
            </View>
            {a.id === addressId && <Icon name="check" size={18} color={C.accent} />}
          </Pressable>
        ))}
      </ScrollView>
    </Screen>
  );
}

/* ---------- Design review: index of the customer-app modules ---------- */

export function ModulesScreen() {
  const nav = useNav();
  const { setSessionExpired, loggedIn, orders } = useStore();
  const lastOrder = orders[0]?.id;
  const bottom = useBottomInset();
  const go = (r: Parameters<typeof nav.push>[0], p?: Record<string, any>) => () => nav.push(r, p);
  const groups: [string, [number, string, () => void][]][] = [
    ['Login', [[1, 'Mobile Number Login', go('Login')], [2, 'Firebase OTP Verification', go('Otp')], [3, 'User Type Check', go('UserType')], [4, 'Session Handling', () => (loggedIn ? setSessionExpired(true) : notify('Log in first to preview session expiry'))]]],
    ['Home', [[5, 'Delivery Location', go('Location')], [6, 'Banners', go('Home')], [7, 'Categories', go('Home')], [8, 'Featured Products', go('ProductList', { tag: 'featured' })], [9, 'Popular Products', go('ProductList', { tag: 'popular' })], [10, 'Recommended Products', go('ProductList', { tag: 'recommended' })], [11, 'Offers', go('Offers')], [12, '3D Store Shortcut', go('Home')]]],
    ['Catalog', [[13, 'Category Listing', go('Categories')], [14, 'Product Listing', go('ProductList', { tag: 'popular' })], [15, 'Product Details', go('ProductList', { tag: 'featured' })], [16, 'Product Variants & Size', go('Search', { q: 'mixer' })], [17, 'Related Products', go('ProductList', { tag: 'featured' })], [18, 'Similar Products', go('ProductList', { tag: 'featured' })], [19, 'Buy Now', go('ProductList', { tag: 'popular' })]]],
    ['Pricing', [[20, 'Customer Price', go('ProductList', { tag: 'popular' })], [21, 'Partner Price', go('PartnerInfo')]]],
    ['Text Search', [[22, 'Product Search', go('Search', { q: 'havells' })], [23, 'Search Filters', go('Search', { q: 'socket' })], [24, 'Search Sorting', go('Search', { q: 'mixer' })]]],
    ['Voice & Image Search', [[25, 'Search by Product Photo', go('Search')], [26, 'Take or Choose a Photo', go('Search')], [27, 'Search by Voice', go('Search')]]],
    // 3D Store disabled — re-enable this row to list it again
    // ['3D Store', [[28, '3D Store View', go('Store3D')], [29, 'Section Navigation', go('Store3D')], [30, 'Product View in 3D', go('Store3D')], [31, 'Add to Cart from 3D', go('Store3D')]]],
    ['Cart', [[32, 'Add to Cart', go('ProductList', { tag: 'popular' })], [33, 'Change Quantity', go('Cart')], [34, 'Remove Product', go('Cart')], [35, 'Stock Validation', go('Cart')], [36, 'Cart Total', go('Cart')]]],
    ['Checkout', [[37, 'Delivery Address', go('Addresses', { select: true })], [38, 'Contact Details', go('Checkout')], [39, 'Price Summary', go('Checkout')], [40, 'Price & Stock Verification', go('Payment')]]],
    ['Payment', [[41, 'Online Payment Gateway', go('Cart')], [42, 'Payment Verification', go('Cart')], [43, 'Payment Failure Handling', go('Cart')]]],
    ['Orders', [[44, 'Order Confirmation', go('Orders')], [45, 'My Orders', go('Orders')], [46, 'Order Details', lastOrder ? go('OrderDetails', { id: lastOrder }) : go('Orders')], [47, 'Order Status Tracking', lastOrder ? go('Tracking', { id: lastOrder }) : go('Orders')]]],
    ['Profile', [[48, 'User Profile', go('EditProfile')], [49, 'Partner Information', go('PartnerInfo')]]],
  ];
  return (
    <Screen bg={C.black}>
      <Header title="All modules" subtitle="HARDVO customer app" />
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: bottom + 30 }}>
        {groups.map(([g, mods]) => (
          <View key={g}>
            <SectionLabel style={{ marginTop: 24, marginBottom: 8 }}>{g.toUpperCase()}</SectionLabel>
            <View style={st.menu}>
              {mods.map(([n, name, fn], i) => (
                <Pressable key={n} onPress={fn} style={[st.modRow, i > 0 && { borderTopWidth: 1, borderTopColor: C.border }]}>
                  <View style={st.modNum}>
                    <Text style={{ color: C.accent, fontWeight: '900', fontSize: 12 }}>{n}</Text>
                  </View>
                  <Text style={{ color: C.text, fontSize: 15, flex: 1 }}>{name}</Text>
                  <Icon name="chevron-right" size={16} color={C.dim} />
                </Pressable>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
    </Screen>
  );
}

const st = StyleSheet.create({
  walletCard: {
    backgroundColor: C.card,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: C.tintBorder,
    padding: 22,
    overflow: 'hidden',
  },
  walletLabel: { color: C.yellowSoft, fontWeight: '700', letterSpacing: 2, fontSize: 14 },
  autoPill: { backgroundColor: C.tint, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  balance: { color: C.text, fontSize: 56, fontWeight: '900', marginVertical: 14 },
  miniStat: { flex: 1, backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.border, padding: 14 },
  miniVal: { color: C.text, fontSize: 22, fontWeight: '800', marginTop: 4 },
  earn: { flex: 1, backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 14 },
  earnTitle: { color: C.text, fontSize: 15, fontWeight: '700', marginTop: 12 },
  earnSub: { color: C.muted, fontSize: 13, marginTop: 6, lineHeight: 18 },
  act: { flexDirection: 'row', alignItems: 'center', paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: C.border },
  actIcon: {
    width: 50,
    height: 50,
    borderRadius: 12,
    backgroundColor: C.card2,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  year: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 24,
    paddingHorizontal: 16,
    height: 44,
    backgroundColor: C.card,
  },
  bigSaved: { color: C.accent, fontSize: 56, fontWeight: '900', marginVertical: 4 },
  chart: { backgroundColor: C.card, borderRadius: 24, borderWidth: 1, borderColor: C.border, padding: 16, marginTop: 24 },
  bar: { width: '100%', backgroundColor: C.raised, borderRadius: 8, marginTop: 6 },
  barVal: { color: C.muted, fontSize: 12, fontWeight: '700' },
  barLabel: { flex: 1, color: C.muted, textAlign: 'center', fontSize: 14 },
  hTrack: { height: 8, borderRadius: 4, backgroundColor: C.line, marginTop: 8, overflow: 'hidden' },
  tip: {
    flexDirection: 'row',
    backgroundColor: C.tint,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: C.tintBorder,
    padding: 18,
    marginTop: 30,
  },
  best: { backgroundColor: C.yellow, borderRadius: 28, padding: 24, overflow: 'hidden' },
  bestTitle: { color: C.dark, fontSize: 34, fontWeight: '900', lineHeight: 40, marginTop: 10 },
  codeBox: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: C.dark,
    borderRadius: 12,
    paddingHorizontal: 20,
    height: 52,
    justifyContent: 'center',
  },
  copy: { backgroundColor: C.card, borderRadius: 12, paddingHorizontal: 22, height: 52, justifyContent: 'center' },
  offer: {
    flexDirection: 'row',
    backgroundColor: C.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: C.border,
    marginBottom: 14,
    overflow: 'hidden',
  },
  offerTag: {
    width: 96,
    backgroundColor: C.tint,
    borderRightWidth: 1,
    borderRightColor: C.tintStrong,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  offerTagText: { color: C.accent, fontWeight: '900', fontSize: 15, textAlign: 'center' },
  avatar: {
    width: 70,
    height: 70,
    borderRadius: 35,
    backgroundColor: C.tint,
    borderWidth: 1,
    borderColor: C.tintStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  guestCard: { backgroundColor: C.card, borderRadius: 24, borderWidth: 1, borderColor: C.tintBorder, padding: 22, marginTop: 12 },
  rolePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    backgroundColor: C.yellowDim,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginTop: 6,
  },
  partnerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.tint,
    borderWidth: 1,
    borderColor: C.tintBorder,
    borderRadius: 20,
    padding: 16,
    marginTop: 20,
  },
  pIcon: { width: 48, height: 48, borderRadius: 14, backgroundColor: C.yellow, alignItems: 'center', justifyContent: 'center' },
  pIconSm: { width: 44, height: 44, borderRadius: 12, backgroundColor: C.yellowDim, alignItems: 'center', justifyContent: 'center' },
  camBadge: {
    position: 'absolute',
    bottom: 0,
    right: '36%',
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: C.yellow,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: C.black,
  },
  fLabel: { color: C.muted, fontSize: 12, fontWeight: '700', letterSpacing: 1.2, marginBottom: 8 },
  locked: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.card2,
    paddingHorizontal: 16,
  },
  bestP: { backgroundColor: C.yellow, borderRadius: 24, padding: 22 },
  ptRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 14, marginBottom: 10 },
  idCard: { backgroundColor: C.card, borderRadius: 24, borderWidth: 1, borderColor: C.tintBorder, padding: 20, overflow: 'hidden' },
  verified: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: C.okBg, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4 },
  kv: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14, gap: 12 },
  mapPin: { position: 'absolute', left: '50%', top: '50%', marginLeft: -20, marginTop: -40 },
  mapBack: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  serviceable: {
    position: 'absolute',
    alignSelf: 'center',
    bottom: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: C.yellow,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  locSheet: { flex: 1, marginTop: -22, backgroundColor: C.bg, borderTopLeftRadius: 26, borderTopRightRadius: 26 },
  searchLoc: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.input,
    paddingHorizontal: 14,
    marginTop: 14,
  },
  hit: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line },
  gps: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: C.tint,
    borderWidth: 1,
    borderColor: C.tintBorder,
    borderRadius: 16,
    padding: 14,
    marginTop: 14,
  },
  modRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13 },
  modNum: { width: 30, height: 30, borderRadius: 8, backgroundColor: C.yellowDim, alignItems: 'center', justifyContent: 'center' },
  edit: { width: 52, height: 52, borderRadius: 26, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  summaryCard: {
    flexDirection: 'row',
    backgroundColor: C.card,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: C.tintBorder,
    padding: 22,
    marginTop: 22,
  },
  quick: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: C.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: C.border,
    paddingVertical: 18,
  },
  menu: { backgroundColor: C.card, borderRadius: 24, borderWidth: 1, borderColor: C.border, marginTop: 16, paddingHorizontal: 18 },
  menuRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 18 },
});
