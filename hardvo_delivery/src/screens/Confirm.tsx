/** Module 7 — Delivery confirmation: customer's 4-digit OTP + photo proof (time is stamped by the server). */
import React, { useEffect, useRef, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Asset, ImagePickerResponse, launchCamera, launchImageLibrary } from 'react-native-image-picker';
import { confirmDelivery, errorMessage, Photo } from '../api';
import { DEMO_MODE } from '../config';
import { C, rupee } from '../theme';
import { Button, Card, Header, Screen, T, useKeyboardHeight, useNav } from '../ui';

const PICK = { mediaType: 'photo' as const, quality: 0.6 as const, maxWidth: 1600, maxHeight: 1600, saveToPhotos: false };

export function ConfirmScreen({ id, orderNumber, amountToCollect }: { id: number; orderNumber: string; amountToCollect: number }) {
  const nav = useNav();
  const [otp, setOtp] = useState('');
  const [photo, setPhoto] = useState<Asset | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const kb = useKeyboardHeight();
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    if (kb) setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
  }, [kb]);

  const handle = (r: ImagePickerResponse) => {
    if (r.didCancel) return;
    if (r.errorCode) {
      if (r.errorCode === 'camera_unavailable') return pickFromGallery();
      return Alert.alert('Photo', r.errorMessage ?? 'Could not take the photo. Allow camera access in Settings.');
    }
    const a = r.assets?.[0];
    if (a?.uri) setPhoto(a);
  };
  const takePhoto = () => launchCamera({ ...PICK, cameraType: 'back' }, handle);
  const pickFromGallery = () => launchImageLibrary({ ...PICK, selectionLimit: 1 }, handle);

  const submit = async () => {
    if (!photo?.uri) return;
    setError('');
    setBusy(true);
    try {
      const file: Photo = { uri: photo.uri, type: photo.type ?? 'image/jpeg', name: photo.fileName ?? `proof-${id}.jpg` };
      await confirmDelivery(id, otp, file);
      Alert.alert('Delivery confirmed', amountToCollect > 0 ? `Collect ${rupee(amountToCollect)} and tap Complete.` : 'Tap Complete to finish the order.');
      nav.back();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Header title="Confirm delivery" sub={`#${orderNumber}`} />
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 24 + kb }}>
        <Card>
          <Text style={T.label}>1 · Customer OTP</Text>
          <Text style={[T.muted, { marginTop: 6 }]}>{DEMO_MODE ? 'Demo code: enter 1234 to confirm this delivery.' : 'Ask the customer for the 4-digit delivery code shown in their HARDVO app under Order details.'}</Text>
          <TextInput
            value={otp}
            onChangeText={t => setOtp(t.replace(/\D/g, '').slice(0, 4))}
            placeholder="••••"
            placeholderTextColor={C.dim}
            keyboardType="number-pad"
            maxLength={4}
            style={st.otp}
          />
        </Card>

        <Card>
          <Text style={T.label}>2 · Photo proof</Text>
          <Text style={[T.muted, { marginTop: 6 }]}>Take a clear photo of the package handed over at the door.</Text>
          {photo?.uri ? (
            <Pressable onPress={takePhoto}>
              <Image source={{ uri: photo.uri }} style={st.photo} />
              <Text style={[T.muted, { textAlign: 'center', marginTop: 8 }]}>Tap the photo to retake</Text>
            </Pressable>
          ) : (
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
              <Button title="Take photo" onPress={takePhoto} style={{ flex: 1 }} variant="outline" />
              <Button title="Gallery" onPress={pickFromGallery} style={{ flex: 1 }} variant="outline" />
            </View>
          )}
        </Card>

        {amountToCollect > 0 ? (
          <Card style={{ borderColor: C.tintStrong, backgroundColor: C.tint }}>
            <Text style={T.label}>3 · Cash</Text>
            <Text style={st.cod}>Collect {rupee(amountToCollect)}</Text>
          </Card>
        ) : null}

        {error ? <Text style={st.error}>{error}</Text> : null}
        <Button title="Confirm delivery" disabled={otp.length !== 4 || !photo} loading={busy} onPress={submit} style={{ marginTop: 4 }} />
      </ScrollView>
    </Screen>
  );
}

const st = StyleSheet.create({
  otp: {
    marginTop: 14,
    height: 64,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.input,
    color: C.text,
    fontSize: 30,
    fontWeight: '900',
    letterSpacing: 18,
    textAlign: 'center',
  },
  photo: { marginTop: 12, width: '100%', aspectRatio: 4 / 3, borderRadius: 12, backgroundColor: C.tile },
  cod: { color: C.yellow, fontSize: 26, fontWeight: '900', marginTop: 6 },
  error: { color: C.red, fontSize: 14, textAlign: 'center' },
});
