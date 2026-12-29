/**
 * Price range filter: min / max boxes + a two-thumb slider, kept in step with each other.
 * The slider is non-linear (most hardware items are cheap), so the low end gets finer control.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, Text, TextInput, View } from 'react-native';
import { api } from './api/client';
import { useCachedApi } from './api/hooks';
import { C } from './theme';
import { Chip } from './ui';

export type PriceRange = { min: number | null; max: number | null };

const FALLBACK_MAX = 20000;
const THUMB = 26;

/** Highest price in the catalogue (from /search/filters), rounded up to a round number. */
export function usePriceCeiling() {
  const r = useCachedApi('search:price-range', () => api<any>('/search/filters', { auth: false }), raw => Number(raw?.price?.maxPrice) || 0);
  const top = r.data || FALLBACK_MAX;
  const step = top > 10000 ? 5000 : top > 2000 ? 1000 : 100;
  return Math.max(step, Math.ceil(top / step) * step);
}

/** Round to a step that suits the size of the number (₹10 under 1k, ₹50 under 5k, then ₹100). */
const snap = (v: number) => {
  const s = v < 1000 ? 10 : v < 5000 ? 50 : 100;
  return Math.round(v / s) * s;
};
/** Slider position 0..1 ↔ price 0..ceil, square curve. */
const toPrice = (t: number, ceil: number) => snap(ceil * t * t);
const toT = (price: number, ceil: number) => Math.sqrt(Math.min(1, Math.max(0, price / ceil)));

const fmt = (n: number) => `₹${n.toLocaleString('en-IN')}`;

export const priceLabel = (r: PriceRange) =>
  r.min != null && r.max != null ? `${fmt(r.min)} – ${fmt(r.max)}` : r.min != null ? `Above ${fmt(r.min)}` : r.max != null ? `Under ${fmt(r.max)}` : '';

const PRESETS: { name: string; min: number | null; max: number | null }[] = [
  { name: 'Under ₹100', min: null, max: 100 },
  { name: '₹100 – ₹500', min: 100, max: 500 },
  { name: '₹500 – ₹2,000', min: 500, max: 2000 },
  { name: 'Above ₹2,000', min: 2000, max: null },
];

export function PriceRangeInput({ value, onChange }: { value: PriceRange; onChange: (v: PriceRange) => void }) {
  const ceil = usePriceCeiling();
  const lo = value.min ?? 0;
  const hi = value.max ?? ceil;

  // Typed text is kept separately so a half-typed number isn't overwritten while typing.
  const [minText, setMinText] = useState(value.min != null ? String(value.min) : '');
  const [maxText, setMaxText] = useState(value.max != null ? String(value.max) : '');
  useEffect(() => setMinText(t => (num(t) === value.min ? t : value.min != null ? String(value.min) : '')), [value.min]);
  useEffect(() => setMaxText(t => (num(t) === value.max ? t : value.max != null ? String(value.max) : '')), [value.max]);

  /** 0 / the ceiling mean "no limit", so the filter isn't sent at all. */
  const commit = (a: number, b: number) => {
    const min = Math.max(0, Math.min(a, b));
    const max = Math.min(ceil, Math.max(a, b));
    onChange({ min: min > 0 ? min : null, max: max < ceil ? max : null });
  };
  const num = (s: string) => {
    const n = parseInt(s.replace(/[^\d]/g, ''), 10);
    return Number.isFinite(n) ? n : null;
  };
  // Typing sets that one side right away (so "Apply" never misses it); min > max is sorted out when the list is queried.
  const typeMin = (t: string) => {
    const s = t.replace(/[^\d]/g, '');
    setMinText(s);
    const n = num(s);
    onChange({ min: n ? n : null, max: value.max });
  };
  const typeMax = (t: string) => {
    const s = t.replace(/[^\d]/g, '');
    setMaxText(s);
    const n = num(s);
    onChange({ min: value.min, max: n ? n : null });
  };

  return (
    <View>
      <View style={st.inputs}>
        <View style={st.box}>
          <Text style={st.boxLabel}>Min</Text>
          <View style={st.boxRow}>
            <Text style={st.rupee}>₹</Text>
            <TextInput
              value={minText}
              onChangeText={typeMin}
              placeholder="0"
              placeholderTextColor={C.dim}
              keyboardType="number-pad"
              returnKeyType="done"
              maxLength={7}
              style={st.input}
            />
          </View>
        </View>
        <Text style={{ color: C.muted, fontSize: 16 }}>to</Text>
        <View style={st.box}>
          <Text style={st.boxLabel}>Max</Text>
          <View style={st.boxRow}>
            <Text style={st.rupee}>₹</Text>
            <TextInput
              value={maxText}
              onChangeText={typeMax}
              placeholder={`${ceil.toLocaleString('en-IN')}+`}
              placeholderTextColor={C.dim}
              keyboardType="number-pad"
              returnKeyType="done"
              maxLength={7}
              style={st.input}
            />
          </View>
        </View>
      </View>

      <RangeSlider ceil={ceil} lo={lo} hi={hi} onChange={commit} />
      <View style={st.scale}>
        <Text style={st.scaleText}>₹0</Text>
        <Text style={st.scaleText}>{fmt(ceil)}+</Text>
      </View>

      <View style={st.wrap}>
        {PRESETS.map(p => {
          const on = value.min === p.min && value.max === p.max;
          return (
            <Chip key={p.name} label={p.name} on={on} onPress={() => onChange(on ? { min: null, max: null } : { min: p.min, max: p.max })} />
          );
        })}
      </View>
    </View>
  );
}

function RangeSlider({ ceil, lo, hi, onChange }: { ceil: number; lo: number; hi: number; onChange: (lo: number, hi: number) => void }) {
  const [w, setW] = useState(0);
  // While a thumb is dragged the slider shows its own positions; the parent gets the value on every move.
  const [drag, setDrag] = useState<{ lo: number; hi: number } | null>(null);
  const live = useRef({ w, lo, hi, ceil, onChange });
  live.current = { w, lo: drag?.lo ?? lo, hi: drag?.hi ?? hi, ceil, onChange };

  const make = (which: 'lo' | 'hi') => {
    let startX = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      // Keep the gesture when the sheet's ScrollView wants it.
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        const l = live.current;
        startX = toT(which === 'lo' ? l.lo : l.hi, l.ceil) * l.w;
        setDrag({ lo: l.lo, hi: l.hi });
      },
      onPanResponderMove: (_e, g) => {
        const l = live.current;
        if (!l.w) return;
        const t = Math.min(1, Math.max(0, (startX + g.dx) / l.w));
        let price = toPrice(t, l.ceil);
        const next = { lo: l.lo, hi: l.hi };
        if (which === 'lo') next.lo = Math.min(price, l.hi);
        else next.hi = Math.max(price, l.lo);
        if (t >= 1 && which === 'hi') next.hi = l.ceil;
        setDrag(next);
        l.onChange(next.lo, next.hi);
      },
      onPanResponderRelease: () => setDrag(null),
      onPanResponderTerminate: () => setDrag(null),
    });
  };
  const loPan = useMemo(() => make('lo'), []); // eslint-disable-line react-hooks/exhaustive-deps
  const hiPan = useMemo(() => make('hi'), []); // eslint-disable-line react-hooks/exhaustive-deps

  const a = toT(drag?.lo ?? lo, ceil) * w;
  const b = toT(drag?.hi ?? hi, ceil) * w;
  return (
    <View style={st.slider} onLayout={e => setW(e.nativeEvent.layout.width - THUMB)}>
      <View style={st.track} />
      <View style={[st.fill, { left: THUMB / 2 + a, width: Math.max(0, b - a) }]} />
      <View {...loPan.panHandlers} hitSlop={12} style={[st.thumb, { left: a }]} />
      <View {...hiPan.panHandlers} hitSlop={12} style={[st.thumb, { left: b }]} />
    </View>
  );
}

const st = StyleSheet.create({
  inputs: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  box: { flex: 1, borderWidth: 1, borderColor: C.border, backgroundColor: C.input, borderRadius: 14, paddingHorizontal: 14, paddingTop: 8, paddingBottom: 4 },
  boxLabel: { color: C.muted, fontSize: 12, fontWeight: '700' },
  boxRow: { flexDirection: 'row', alignItems: 'center' },
  rupee: { color: C.text, fontSize: 17, fontWeight: '700', marginRight: 4 },
  input: { flex: 1, color: C.text, fontSize: 17, fontWeight: '700', paddingVertical: 6 },
  slider: { height: 44, marginTop: 18, justifyContent: 'center' },
  track: { position: 'absolute', left: THUMB / 2, right: THUMB / 2, height: 4, borderRadius: 2, backgroundColor: C.border },
  fill: { position: 'absolute', height: 4, borderRadius: 2, backgroundColor: C.yellow },
  thumb: {
    position: 'absolute',
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    backgroundColor: C.yellow,
    borderWidth: 3,
    borderColor: '#FFFFFF',
    elevation: 3,
  },
  scale: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 },
  scaleText: { color: C.dim, fontSize: 12 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
});
