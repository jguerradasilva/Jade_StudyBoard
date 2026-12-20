// Study music (MVP 4, ADR 031): the playlists of YouTube Music and Spotify the user keeps at
// hand. The list and its rules are core's, the same the desktop uses, and it syncs. On the
// phone every entry opens outside the app: Android hands the address to the YouTube Music or
// Spotify app when it is installed, else to the browser, and those keep playing in the
// background, which a web view of this app could not.
import {
  coreMessages,
  listPlaylists,
  MAX_MUSIC_ADDRESS_LENGTH,
  MAX_PLAYLIST_TITLE_LENGTH,
  removePlaylist,
  savePlaylist,
  type SavedPlaylist,
} from '@jade/core';
import { useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useDatabase } from '../../db/DatabaseProvider';
import { useCoreQuery } from '../../db/useCoreQuery';
import { useT } from '../../i18n';
import { Button, Field } from '../../ui/controls';
import { COLORS, common, RADII, SPACING } from '../../ui/theme';

type Note = { kind: 'done' | 'problem'; text: string };

export function MusicScreen() {
  const m = useT().music;
  const context = useDatabase();
  const { value: playlists, refresh } = useCoreQuery(listPlaylists);
  const [address, setAddress] = useState('');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState<Note | null>(null);

  const save = () => {
    const result = savePlaylist(context, { address, title });
    if (!result.ok) {
      setNote({ kind: 'problem', text: result.message });
      return;
    }
    setAddress('');
    setTitle('');
    setNote({ kind: 'done', text: m.saved(result.playlist.title) });
    refresh();
  };

  const open = (playlist: SavedPlaylist) => {
    setNote(null);
    Linking.openURL(playlist.url).catch(() => {
      setNote({ kind: 'problem', text: m.cannotOpen });
    });
  };

  const services = coreMessages().music.services;
  return (
    <ScrollView
      style={common.screen}
      contentContainerStyle={common.content}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={common.muted}>{m.lead}</Text>
      <Field
        label={m.address}
        hint={m.addressHint}
        value={address}
        maxLength={MAX_MUSIC_ADDRESS_LENGTH}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        onChangeText={(next) => {
          setAddress(next);
          setNote(null);
        }}
      />
      <Field
        label={m.name}
        value={title}
        maxLength={MAX_PLAYLIST_TITLE_LENGTH}
        onChangeText={setTitle}
      />
      <Button label={m.save} kind="primary" disabled={address.trim() === ''} onPress={save} />
      {note !== null && (
        <Text
          style={note.kind === 'problem' ? styles.problem : common.muted}
          accessibilityRole={note.kind === 'problem' ? 'alert' : undefined}
          accessibilityLiveRegion="polite"
        >
          {note.text}
        </Text>
      )}

      <Text style={common.heading} accessibilityRole="header">
        {m.savedTitle}
      </Text>
      {playlists.length === 0 && <Text style={common.muted}>{m.empty}</Text>}
      {playlists.map((playlist) => (
        <View key={playlist.id} style={styles.row}>
          <Text style={styles.title}>{playlist.title}</Text>
          <Text style={common.muted}>{playlist.label}</Text>
          <View style={styles.actions}>
            <Button
              label={m.openIn(services[playlist.service])}
              accessibilityLabel={m.openNamed(playlist.title, services[playlist.service])}
              kind="primary"
              style={styles.action}
              onPress={() => {
                open(playlist);
              }}
            />
            <Button
              label={m.remove}
              accessibilityLabel={m.removeNamed(playlist.title)}
              onPress={() => {
                removePlaylist(context, playlist.id);
                setNote({ kind: 'done', text: m.removed(playlist.title) });
                refresh();
              }}
            />
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: {
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: RADII.medium,
    backgroundColor: COLORS.surface,
    padding: SPACING.medium,
    gap: 4,
  },
  title: { fontSize: 16, fontWeight: '600', color: COLORS.text },
  actions: { flexDirection: 'row', gap: SPACING.small, marginTop: SPACING.small },
  action: { flex: 1 },
  problem: {
    fontSize: 14,
    color: COLORS.wrong,
    backgroundColor: COLORS.wrongSurface,
    borderRadius: RADII.small,
    padding: SPACING.small,
  },
});
