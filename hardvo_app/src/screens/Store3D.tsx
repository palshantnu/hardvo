/**
 * Modules 28–31: 3D Store View, Section Navigation, Product View in 3D, Add to Cart from 3D.
 * Design build uses an isometric SVG store; production would swap the map for a
 * GLB/Three.js (or Unity) scene while keeping this navigation + product sheet.
 */
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { G, Line, Polygon, Text as SvgText, Circle } from 'react-native-svg';
import { ActivityIndicator } from 'react-native';
import { AddButton, CartBar, CircleBtn, ProductImage, Screen, notify } from '../components';
import { getProduct } from '../data';
import { fetchStore3dRaw, mapStore3d } from '../api/catalog';
import { useAudience, useCachedApi } from '../api/hooks';
import { Icon } from '../icons';
import { useNav } from '../nav';
import { useStore } from '../store';
import { C, rupee } from '../theme';
import { Chip, Price, Sheet, StockBadge, TabBar } from '../ui';

type Section = { id: string; name: string; icon: string; cats: string[]; x: number; y: number };

export const SECTIONS: Section[] = [
  { id: 'plumbing', name: 'Plumbing', icon: 'droplet', cats: ['plumbing'], x: 1, y: 1 },
  { id: 'bathroom', name: 'Bathroom', icon: 'bath', cats: ['bathroom'], x: 5.6, y: 1 },
  { id: 'electrical', name: 'Electrical', icon: 'zap', cats: ['electrical', 'lighting'], x: 1, y: 4.2 },
  { id: 'kitchen', name: 'Kitchen', icon: 'drawer', cats: ['kitchen'], x: 5.6, y: 4.2 },
  { id: 'tools', name: 'Tools', icon: 'hammer', cats: ['tools', 'paint'], x: 1, y: 7.4 },
  { id: 'hardware', name: 'Hardware', icon: 'wrench', cats: ['hardware', 'carpenter', 'fasteners', 'locks', 'fire'], x: 5.6, y: 7.4 },
];
const W = 3.2;
const D = 1.1;
const H = 2.6;

const P = (x: number, y: number, z: number): [number, number] => [100 + (x - y) * 8.66, 22 + (x + y) * 5 - z * 8];
const pts = (...ps: [number, number][]) => ps.map(p => p.join(',')).join(' ');

export function IsoStore({ mini, selected, onSelect, zoom }: { mini?: boolean; selected?: string; onSelect?: (id: string) => void; zoom?: boolean }) {
  const sel = SECTIONS.find(s => s.id === selected);
  let vb = '0 0 200 140';
  if (zoom && sel) {
    const [cx, cy] = P(sel.x + W / 2, sel.y + D / 2, H / 2);
    vb = `${cx - 50} ${cy - 34} 100 70`;
  }
  return (
    <Svg width="100%" height="100%" viewBox={vb} preserveAspectRatio="xMidYMid meet">
      {/* floor */}
      <Polygon points={pts(P(0, 0, 0), P(10, 0, 0), P(10, 10.4, 0), P(0, 10.4, 0))} fill="#1E1E1E" stroke="#2C2C2C" strokeWidth="0.6" />
      {[2, 4, 6, 8].map(i => (
        <G key={i}>
          <Line x1={P(i, 0, 0)[0]} y1={P(i, 0, 0)[1]} x2={P(i, 10.4, 0)[0]} y2={P(i, 10.4, 0)[1]} stroke="#262626" strokeWidth="0.4" />
          <Line x1={P(0, i, 0)[0]} y1={P(0, i, 0)[1]} x2={P(10, i, 0)[0]} y2={P(10, i, 0)[1]} stroke="#262626" strokeWidth="0.4" />
        </G>
      ))}
      {/* back walls */}
      <Polygon points={pts(P(0, 0, 0), P(10, 0, 0), P(10, 0, 3.4), P(0, 0, 3.4))} fill="#222222" />
      <Polygon points={pts(P(0, 0, 0), P(0, 10.4, 0), P(0, 10.4, 3.4), P(0, 0, 3.4))} fill="#282828" />
      <Polygon points={pts(P(3.5, 0, 2.2), P(6.5, 0, 2.2), P(6.5, 0, 3.1), P(3.5, 0, 3.1))} fill={C.yellow} />
      {/* shelves, back to front */}
      {[...SECTIONS]
        .sort((a, b) => a.x + a.y - (b.x + b.y))
        .map(s => {
          const on = s.id === selected;
          const { x, y } = s;
          const top = pts(P(x, y, H), P(x + W, y, H), P(x + W, y + D, H), P(x, y + D, H));
          const front = pts(P(x, y + D, 0), P(x + W, y + D, 0), P(x + W, y + D, H), P(x, y + D, H));
          const side = pts(P(x + W, y, 0), P(x + W, y + D, 0), P(x + W, y + D, H), P(x + W, y, H));
          const [lx, ly] = P(x + W / 2, y + D / 2, H);
          return (
            <G key={s.id} onPress={onSelect ? () => onSelect(s.id) : undefined}>
              <Polygon points={front} fill={on ? '#D99E00' : '#2F2F2F'} />
              <Polygon points={side} fill={on ? '#B88600' : '#262626'} />
              <Polygon points={top} fill={on ? C.yellow : '#3A3A3A'} />
              {[0.33, 0.66].map(f => {
                const a = P(x, y + D, H * f);
                const b = P(x + W, y + D, H * f);
                return <Line key={f} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={on ? '#8E6600' : '#1E1E1E'} strokeWidth="0.7" />;
              })}
              {[0.2, 0.45, 0.7].map((f, i) =>
                [0.12, 0.45, 0.78].map(t => {
                  const [px, py] = P(x + W * f + 0.2, y + D, H * t + 0.25);
                  return (
                    <Polygon
                      key={`${f}${t}`}
                      points={pts([px, py], [px + 3.4, py + 2], [px + 3.4, py - 1.6], [px, py - 3.6])}
                      fill={['#E5E7EB', '#60A5FA', '#EF4444'][(i + Math.round(t * 3)) % 3]}
                      opacity={on ? 0.95 : 0.8}
                    />
                  );
                }),
              )}
              {!mini && (
                <SvgText x={lx} y={ly - 3} fontSize="5.4" fontWeight="bold" fill={on ? C.dark : C.text} textAnchor="middle">
                  {s.name}
                </SvgText>
              )}
            </G>
          );
        })}
      {/* entrance + you-are-here */}
      {!mini && (
        <G>
          <Polygon points={pts(P(10, 4, 0), P(10, 6.4, 0), P(10, 6.4, 0.2), P(10, 4, 0.2))} fill={C.yellow} />
          <Circle cx={P(9, 5.2, 0)[0]} cy={P(9, 5.2, 0)[1]} r="3.4" fill={C.yellow} />
          <Circle cx={P(9, 5.2, 0)[0]} cy={P(9, 5.2, 0)[1]} r="1.4" fill={C.dark} />
          <SvgText x={P(9, 5.2, 0)[0] + 5} y={P(9, 5.2, 0)[1] + 7} fontSize="4.2" fill={C.muted}>
            You are here
          </SvgText>
        </G>
      )}
    </Svg>
  );
}

export function Store3DScreen() {
  const nav = useNav();
  const { width } = useWindowDimensions();
  const { lines, priceOf, showPrices } = useStore();
  const [section, setSection] = useState('plumbing');
  const [zoom, setZoom] = useState(false);
  const [pick, setPick] = useState<string | null>(null);
  const s = SECTIONS.find(x => x.id === section)!;
  // Each aisle shows products from the matching HARDVO category (module 29).
  const aud = useAudience();
  const aisle = useCachedApi(`${aud}:store3d:${section}`, () => fetchStore3dRaw(section, 9), mapStore3d);
  const items = aisle.data?.items ?? [];
  const shelves = [items.slice(0, 3), items.slice(3, 6), items.slice(6, 9)].filter(r => r.length);
  const p = pick ? getProduct(pick) : null;
  const tileW = (width - 32 - 28 - 20) / 3;

  return (
    <Screen>
      <View style={st.head}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: C.text, fontSize: 22, fontWeight: '900' }}>HARDVO 3D Store</Text>
          <Text style={{ color: C.muted, fontSize: 13 }}>Dark Store · Sector 63, Noida</Text>
        </View>
        <View>
          <CircleBtn icon="cart" filled onPress={() => nav.push('Cart')} />
          {lines.length > 0 && (
            <View style={st.badge}>
              <Text style={st.badgeText}>{lines.length}</Text>
            </View>
          )}
        </View>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: 190 }}>
        {/* 28 · Store view */}
        <View style={[st.stage, { height: width * 0.72 }]}>
          <IsoStore selected={section} onSelect={id => setSection(id)} zoom={zoom} />
          <View style={st.controls}>
            <Pressable style={st.ctrl} onPress={() => setZoom(z => !z)}>
              <Icon name={zoom ? 'layers' : 'eye'} size={18} />
            </Pressable>
            <Pressable style={st.ctrl} onPress={() => { setZoom(false); setSection('plumbing'); }}>
              <Icon name="refresh" size={18} />
            </Pressable>
          </View>
          <View style={st.hint}>
            <Icon name="navigation" size={12} color={C.accent} />
            <Text style={{ color: C.muted, fontSize: 11 }}>{zoom ? 'Aisle close-up' : 'Tap an aisle to walk to it'}</Text>
          </View>
        </View>

        {/* 29 · Section navigation */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 8, paddingTop: 14 }}>
          {SECTIONS.map(x => (
            <Chip key={x.id} label={x.name} icon={x.icon} on={x.id === section} onPress={() => setSection(x.id)} />
          ))}
        </ScrollView>

        {/* Aisle shelves */}
        <View style={st.aisle}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
            <Text style={{ color: C.text, fontSize: 18, fontWeight: '800', flex: 1 }}>{s.name} aisle</Text>
            <Text
              style={{ color: C.accent, fontWeight: '700' }}
              onPress={() => aisle.data?.section?.categoryId && nav.push('ProductList', { category: String(aisle.data.section.categoryId) })}>
              View all
            </Text>
          </View>
          <Text style={{ color: C.muted, fontSize: 13, marginBottom: 10 }}>
            {aisle.data?.section?.categoryName ? `${aisle.data.section.categoryName} · ` : ''}Tap a product on the shelf to inspect it
          </Text>
          {aisle.loading && !items.length ? <ActivityIndicator color={C.accent} style={{ marginVertical: 20 }} /> : null}
          {!aisle.loading && !items.length ? (
            <Text style={{ color: C.muted, marginVertical: 20, textAlign: 'center' }}>{aisle.error ?? 'No products in this aisle yet.'}</Text>
          ) : null}
          {shelves.map((row, i) => (
            <View key={i} style={{ marginTop: 12 }}>
              <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 10, alignItems: 'flex-end' }}>
                {row.map(it => (
                  <Pressable key={it.id} style={{ width: tileW, alignItems: 'center' }} onPress={() => setPick(it.id)}>
                    <ProductImage p={it} style={{ width: tileW, height: tileW * 0.9, borderRadius: 10, borderWidth: 1, borderColor: C.border }} />
                    {showPrices ? (
                      <View style={st.priceTag}>
                        <Text style={{ color: C.dark, fontSize: 11, fontWeight: '900' }}>{rupee(priceOf(it))}</Text>
                      </View>
                    ) : null}
                  </Pressable>
                ))}
              </View>
              <View style={st.shelf} />
              <View style={st.shelfEdge} />
            </View>
          ))}
        </View>
      </ScrollView>

      {/* 30 · Product view in 3D + 31 · Add to cart */}
      <Sheet visible={!!p} onClose={() => setPick(null)}>
        {p && (
          <View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {[0, 1, 2].map(v => (
                <ProductImage key={v} p={p} index={Math.min(v, Math.max(0, p.images.length - 1))} view={v} style={{ flex: v === 0 ? 2 : 1, height: 150, borderRadius: 14 }} />
              ))}
            </View>
            <View style={st.rotate}>
              <Icon name="refresh" size={14} color={C.accent} />
              <Text style={{ color: C.muted, fontSize: 12 }}>Drag to rotate · 360° view</Text>
            </View>
            <Text style={{ color: C.accent, fontSize: 11, fontWeight: '900', letterSpacing: 1.2, marginTop: 10 }}>{p.brand.toUpperCase()}</Text>
            <Text style={{ color: C.text, fontSize: 20, fontWeight: '800', marginTop: 4 }}>{p.name}</Text>
            <Text style={{ color: C.dim, fontSize: 12, marginTop: 4 }}>
              {p.sku ? `SKU ${p.sku} · ` : ''}Aisle {s.name}, shelf {Math.floor(Math.max(0, items.findIndex(x => x.id === p.id)) / 3) + 1}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 14 }}>
              <Price p={p} size="md" />
              <StockBadge stock={p.stock} compact />
            </View>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 18 }}>
              <Pressable
                style={st.details}
                onPress={() => {
                  setPick(null);
                  nav.push('ProductDetail', { id: p.id });
                }}>
                <Text style={{ color: C.text, fontWeight: '800', fontSize: 15 }}>Full details</Text>
              </Pressable>
              <View style={{ flex: 1 }}>
                <AddButton id={p.id} style={{ height: 52, borderRadius: 14 }} />
              </View>
            </View>
            <Text style={{ color: C.dim, fontSize: 12, textAlign: 'center', marginTop: 10 }} onPress={() => notify('Same cart as the rest of the app')}>
              Items go to your main HARDVO cart
            </Text>
          </View>
        )}
      </Sheet>

      <View style={st.bottomWrap}>
        <CartBar style={{ marginBottom: 10 }} />
        <TabBar active="Store3D" />
      </View>
    </Screen>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 14 },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: C.yellow,
    borderRadius: 9,
    minWidth: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: C.dark, fontSize: 10, fontWeight: '900' },
  stage: { marginHorizontal: 16, marginTop: 14, borderRadius: 22, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, overflow: 'hidden' },
  controls: { position: 'absolute', right: 10, top: 10, gap: 8 },
  ctrl: { width: 38, height: 38, borderRadius: 19, backgroundColor: C.overlay, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  hint: {
    position: 'absolute',
    left: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: C.overlay,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  aisle: { margin: 16, backgroundColor: C.card, borderRadius: 22, borderWidth: 1, borderColor: C.border, padding: 14, paddingBottom: 20 },
  priceTag: { backgroundColor: C.yellow, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1, marginTop: -10 },
  shelf: { height: 8, backgroundColor: '#353535', marginTop: 4, borderTopLeftRadius: 2, borderTopRightRadius: 2 },
  shelfEdge: { height: 6, backgroundColor: '#2A2A2A', borderBottomLeftRadius: 4, borderBottomRightRadius: 4 },
  rotate: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', marginTop: 10 },
  details: { flex: 1, height: 52, borderRadius: 14, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  bottomWrap: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});
