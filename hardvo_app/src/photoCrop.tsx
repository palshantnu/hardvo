/**
 * Photo search: let the user box ONE product in the photo, so the AI describes only that item
 * instead of everything in the frame. The box is sent as fractions of the photo ("x,y,w,h", 0..1);
 * the server crops before identifying (no native image-editing library needed in the app).
 */
import { useMemo, useRef, useState } from 'react';
import { Image, Modal, PanResponder, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Btn } from './components';
import { Icon } from './icons';
import { C } from './theme';

export type Crop = { x: number; y: number; w: number; h: number };
type Box = { x: number; y: number; w: number; h: number };
type Mode = 'move' | 'tl' | 'tr' | 'bl' | 'br';

const MIN = 48; // smallest box side, in screen points

export function PhotoCropSheet({
  photo,
  onCancel,
  onSearch,
}: {
  photo: { uri: string; width?: number; height?: number } | null;
  onCancel: () => void;
  onSearch: (crop: Crop | null) => void;
}) {
  const { width: sw, height: sh } = useWindowDimensions();
  const areaW = sw - 32;
  const areaH = Math.round(sh * 0.55);
  const iw = photo?.width || 1000;
  const ih = photo?.height || 1000;
  const scale = Math.min(areaW / iw, areaH / ih);
  const dw = Math.round(iw * scale);
  const dh = Math.round(ih * scale);

  const initial = (): Box => ({ x: dw * 0.15, y: dh * 0.15, w: dw * 0.7, h: dh * 0.7 });
  const [box, setBox] = useState<Box>(initial);
  const boxRef = useRef(box);
  boxRef.current = box;
  // A new photo remounts this sheet (key = uri), so the box starts fresh each time.
  const start = useRef<Box>(box);

  const responders = useMemo(() => {
    const make = (mode: Mode) =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          start.current = boxRef.current;
        },
        onPanResponderMove: (_e, g) => {
          const s = start.current;
          let { x, y, w, h } = s;
          if (mode === 'move') {
            x = Math.min(Math.max(0, s.x + g.dx), dw - s.w);
            y = Math.min(Math.max(0, s.y + g.dy), dh - s.h);
          } else {
            const left = mode === 'tl' || mode === 'bl';
            const top = mode === 'tl' || mode === 'tr';
            if (left) {
              const nx = Math.min(Math.max(0, s.x + g.dx), s.x + s.w - MIN);
              w = s.w + (s.x - nx);
              x = nx;
            } else {
              w = Math.min(Math.max(MIN, s.w + g.dx), dw - s.x);
            }
            if (top) {
              const ny = Math.min(Math.max(0, s.y + g.dy), s.y + s.h - MIN);
              h = s.h + (s.y - ny);
              y = ny;
            } else {
              h = Math.min(Math.max(MIN, s.h + g.dy), dh - s.y);
            }
          }
          setBox({ x, y, w, h });
        },
      });
    return { move: make('move'), tl: make('tl'), tr: make('tr'), bl: make('bl'), br: make('br') };
  }, [dw, dh]);

  const search = () =>
    onSearch({
      x: Math.max(0, box.x / dw),
      y: Math.max(0, box.y / dh),
      w: Math.min(1, box.w / dw),
      h: Math.min(1, box.h / dh),
    });

  return (
    <Modal visible={!!photo} animationType="slide" onRequestClose={onCancel} statusBarTranslucent>
      <View style={st.wrap}>
        <View style={st.head}>
          <Pressable onPress={onCancel} hitSlop={10} style={st.close}>
            <Icon name="x" size={20} color="#FFFFFF" />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={st.title}>Select the product</Text>
            <Text style={st.sub}>Drag the box or its corners around the one item you want to find.</Text>
          </View>
        </View>

        <View style={[st.area, { height: areaH }]}>
          {photo ? (
            <View style={{ width: dw, height: dh }}>
              <Image source={{ uri: photo.uri }} style={{ width: dw, height: dh }} resizeMode="contain" />
              {/* Dim everything outside the box */}
              <View pointerEvents="none" style={[st.shade, { left: 0, top: 0, width: dw, height: box.y }]} />
              <View pointerEvents="none" style={[st.shade, { left: 0, top: box.y + box.h, width: dw, height: Math.max(0, dh - box.y - box.h) }]} />
              <View pointerEvents="none" style={[st.shade, { left: 0, top: box.y, width: box.x, height: box.h }]} />
              <View pointerEvents="none" style={[st.shade, { left: box.x + box.w, top: box.y, width: Math.max(0, dw - box.x - box.w), height: box.h }]} />
              <View style={[st.box, { left: box.x, top: box.y, width: box.w, height: box.h }]} {...responders.move.panHandlers}>
                {(['tl', 'tr', 'bl', 'br'] as const).map(m => (
                  <View
                    key={m}
                    {...responders[m].panHandlers}
                    hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
                    style={[
                      st.handle,
                      m.includes('t') ? { top: -12 } : { bottom: -12 },
                      m.includes('l') ? { left: -12 } : { right: -12 },
                    ]}
                  />
                ))}
              </View>
            </View>
          ) : null}
        </View>

        <View style={st.actions}>
          <Btn title="Search this product" icon="search" onPress={search} />
          <Btn title="Use the whole photo" variant="ghost" style={{ marginTop: 10, borderColor: '#555' }} textStyle={{ color: '#FFFFFF' }} onPress={() => onSearch(null)} />
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: '#0E0F11', paddingTop: 48 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 16 },
  close: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#2A2C30', alignItems: 'center', justifyContent: 'center' },
  title: { color: '#FFFFFF', fontSize: 20, fontWeight: '800' },
  sub: { color: '#B5B8BD', fontSize: 13, marginTop: 4 },
  area: { marginTop: 18, marginHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  shade: { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.55)' },
  box: { position: 'absolute', borderWidth: 2, borderColor: C.yellow },
  handle: { position: 'absolute', width: 24, height: 24, borderRadius: 12, backgroundColor: C.yellow, borderWidth: 3, borderColor: '#0E0F11' },
  actions: { position: 'absolute', left: 16, right: 16, bottom: 36 },
});
