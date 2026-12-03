/** Product search by text, voice or photo; includes filters and sorting. */
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { launchCamera, launchImageLibrary, type Asset, type ImageLibraryOptions } from 'react-native-image-picker';
import { FilterSortBar, ProductGrid, useBrowse, useProductList } from '../browse';
import { CartBar, CircleBtn, Screen } from '../components';
import { CATEGORIES, TRENDING } from '../data';
import { loadCategories, searchByImage, searchSuggest } from '../api/catalog';
import { Icon } from '../icons';
import { useNav } from '../nav';
import { errorMessage, ApiError } from '../api/client';
import { useStore } from '../store';
import { C } from '../theme';
import { Chip } from '../ui';
import { destroyVoiceSearch, startVoiceSearch, stopVoiceSearch, voiceSearchEvents, type VoiceError, type VoiceResult } from '../voiceSearch';
import { notify } from '../notify';

/** Waits until the user pauses typing before searching. */
function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/* ---------- 22 · Product Search, 23 · Filters, 24 · Sorting ---------- */

export function SearchScreen() {
  const nav = useNav();
  const { recent, pushRecent } = useStore();
  const [q, setQ] = useState<string>(nav.route.params?.q ?? '');
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [imageBusy, setImageBusy] = useState(false);
  const storeActions = useRef({ pushRecent });
  storeActions.current = { pushRecent };
  const b = useBrowse();
  const typing = q.trim().length > 0;
  const term = useDebounced(q.trim());
  // Search by name, keyword, SKU, brand or category — server side (module 22).
  const results = useProductList({ q: term }, b, term.length > 0);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  useEffect(() => {
    loadCategories().catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!voiceSearchEvents) return;
    const resultSub = voiceSearchEvents.addListener('VoiceSearchResult', (payload: object) => {
      const event = payload as VoiceResult;
      const transcript = event.transcript?.trim();
      if (!transcript) return;
      if (event.isFinal) {
        setVoiceListening(false);
        setVoiceTranscript('');
        setQ(transcript);
        storeActions.current.pushRecent(transcript.toLowerCase());
      } else {
        setVoiceTranscript(transcript);
      }
    });
    const errorSub = voiceSearchEvents.addListener('VoiceSearchError', (payload: object) => {
      const event = payload as VoiceError;
      setVoiceListening(false);
      setVoiceTranscript('');
      notify(event.message || 'Voice search stopped. Please try again.');
    });
    return () => {
      resultSub.remove();
      errorSub.remove();
      destroyVoiceSearch();
    };
  }, []);

  const toggleVoice = async () => {
    if (voiceListening) {
      stopVoiceSearch();
      return;
    }
    Keyboard.dismiss();
    setVoiceTranscript('');
    try {
      await startVoiceSearch();
      setVoiceListening(true);
    } catch (e) {
      setVoiceListening(false);
      notify(e instanceof Error ? e.message : errorMessage(e));
    }
  };

  const searchWithPhoto = async (asset: Asset | undefined) => {
    if (!asset?.uri) return;
    Keyboard.dismiss();
    setImageBusy(true);
    try {
      const response = await searchByImage({ uri: asset.uri, type: asset.type, fileName: asset.fileName });
      const query = response.query.trim();
      if (!query) {
        notify('We could not identify a product in that photo. Try another one.');
        return;
      }
      setQ(query);
      pushRecent(query.toLowerCase());
    } catch (e) {
      notify(e instanceof ApiError ? e.message : errorMessage(e));
    } finally {
      setImageBusy(false);
    }
  };

  const openPhotoPicker = () => {
    if (voiceListening) stopVoiceSearch();
    setVoiceListening(false);
    setVoiceTranscript('');
    const options: ImageLibraryOptions = {
      mediaType: 'photo',
      selectionLimit: 1,
      quality: 0.8,
      maxWidth: 1400,
      maxHeight: 1400,
      assetRepresentationMode: 'compatible',
    };
    const pick = async (camera: boolean) => {
      try {
        const result = camera ? await launchCamera(options) : await launchImageLibrary(options);
        if (result.errorCode) {
          notify(result.errorMessage || 'Could not open photos. Please try again.');
          return;
        }
        if (!result.didCancel) await searchWithPhoto(result.assets?.[0]);
      } catch (e) {
        notify(errorMessage(e));
      }
    };
    Alert.alert('Search with a photo', 'Your photo is sent to HARDVO and OpenAI to find matching products.', [
      {
        text: 'Take photo',
        onPress: () => void pick(true),
      },
      {
        text: 'Choose photo',
        onPress: () => void pick(false),
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };
  useEffect(() => {
    if (!term) {
      setSuggestions([]);
      return;
    }
    let alive = true;
    searchSuggest(term)
      .then(r => alive && setSuggestions([...new Set([...r.brands.map(x => x.name), ...r.categories.map(x => x.name), ...r.products.map(x => x.name)])].slice(0, 4)))
      .catch(() => alive && setSuggestions([]));
    return () => {
      alive = false;
    };
  }, [term]);

  return (
    <Screen>
      <View style={st.head}>
        <CircleBtn icon="chevron-left" onPress={nav.back} />
        <View style={st.input}>
          <Icon name="search" size={18} color={C.muted} />
          <TextInput
            value={q}
            onChangeText={text => {
              setQ(text);
              setVoiceTranscript('');
            }}
            autoFocus
            placeholder="Name, brand, SKU or category"
            placeholderTextColor={C.dim}
            style={{ flex: 1, color: C.text, fontSize: 16 }}
            returnKeyType="search"
            onSubmitEditing={() => q.trim() && pushRecent(q.trim().toLowerCase())}
          />
          {q ? (
            <Pressable onPress={() => setQ('')} hitSlop={8}>
              <Icon name="x-circle" size={18} color={C.muted} />
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={voiceListening ? 'Stop voice search' : 'Search by voice'}
            onPress={toggleVoice}
            disabled={imageBusy}
            hitSlop={8}
            style={st.actionIcon}>
            <Icon name="mic" size={19} color={voiceListening ? C.accent : C.muted} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Search by photo"
            onPress={openPhotoPicker}
            disabled={imageBusy}
            hitSlop={8}
            style={st.actionIcon}>
            {imageBusy ? <ActivityIndicator size="small" color={C.accent} /> : <Icon name="camera" size={19} color={C.muted} />}
          </Pressable>
        </View>
      </View>

      {voiceListening || voiceTranscript ? (
        <View style={st.voiceStatus}>
          {voiceListening ? <ActivityIndicator size="small" color={C.accent} /> : null}
          <Text style={st.voiceStatusText} numberOfLines={1}>
            {voiceListening ? (voiceTranscript ? `Listening · ${voiceTranscript}` : 'Listening… speak now') : `Searching for “${voiceTranscript}”`}
          </Text>
          {voiceListening ? <Pressable onPress={() => stopVoiceSearch()} hitSlop={8}><Text style={{ color: C.accent, fontWeight: '800' }}>Done</Text></Pressable> : null}
        </View>
      ) : null}
      {imageBusy ? (
        <View style={st.voiceStatus}>
          <ActivityIndicator size="small" color={C.accent} />
          <Text style={st.voiceStatusText}>Identifying the product in your photo…</Text>
        </View>
      ) : null}

      {!typing ? (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">

          {recent.length > 0 && (
            <>
              <Text style={st.group}>RECENT SEARCHES</Text>
              {recent.map(r => (
                <Pressable key={r} style={st.recent} onPress={() => setQ(r)}>
                  <Icon name="clock" size={18} color={C.dim} />
                  <Text style={{ color: C.text, fontSize: 15, flex: 1 }}>{r}</Text>
                  <Icon name="arrow-right" size={16} color={C.dim} />
                </Pressable>
              ))}
            </>
          )}
          <Text style={st.group}>TRENDING IN NOIDA</Text>
          <View style={st.wrap}>
            {TRENDING.map(t => (
              <Chip key={t} label={t} icon="flame" onPress={() => setQ(t)} />
            ))}
          </View>
          <Text style={st.group}>BROWSE CATEGORIES</Text>
          <View style={st.wrap}>
            {CATEGORIES.map(c => (
              <Chip key={c.id} label={c.name} icon={c.icon} onPress={() => nav.push('ProductList', { category: c.id })} />
            ))}
          </View>
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: 120 }} keyboardShouldPersistTaps="handled" stickyHeaderIndices={[1]}>
          <View style={{ paddingHorizontal: 16 }}>
            {suggestions.map(s => (
              <Pressable key={s} style={st.suggest} onPress={() => {
                setQ(s);
                pushRecent(s.toLowerCase());
              }}>
                <Icon name="search" size={16} color={C.dim} />
                <Text style={{ color: C.text, fontSize: 15, flex: 1 }} numberOfLines={1}>
                  {s}
                </Text>
              </Pressable>
            ))}
            <Text style={{ color: C.muted, marginTop: 14 }}>
              <Text style={{ color: C.text, fontWeight: '800' }}>{results.loading && !results.total ? '…' : results.total}</Text> results for "{q.trim()}"
            </Text>
          </View>
          <View style={{ backgroundColor: C.bg }}>
            <FilterSortBar b={b} />
          </View>
          <ProductGrid
            items={results.items}
            loading={results.loading || term !== q.trim()}
            error={results.error}
            hasMore={results.hasMore}
            onMore={results.more}
            onRetry={results.reload}
            emptyText="Check the spelling, or try a brand, SKU or category."
          />
        </ScrollView>
      )}
      {typing && (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 24 }}>
          <CartBar />
        </View>
      )}
    </Screen>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 14, gap: 12 },
  input: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 50,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: C.yellow,
    backgroundColor: C.input,
    paddingHorizontal: 14,
  },
  actionIcon: { alignItems: 'center', justifyContent: 'center', width: 24, height: 36 },
  voiceStatus: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginTop: 10, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, backgroundColor: C.card2 },
  voiceStatusText: { color: C.textSoft, fontSize: 13, flex: 1 },
  group: { color: C.muted, fontSize: 12, fontWeight: '800', letterSpacing: 1.5, marginTop: 24, marginBottom: 10 },
  recent: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  suggest: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line },
});
