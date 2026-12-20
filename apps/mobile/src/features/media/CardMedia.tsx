// Video and audio on a card, on the phone (ADR 030). A file of the app and a link both play in
// a small web view that shows one page the app wrote: a media element with the system's
// controls, or the frame of a YouTube video. A link is requested only when the user taps Play.
// `MediaFields` is the part of the card editor that sets the media of a saved card.
import {
  attachCardMedia,
  MEDIA_LIMITS,
  mediaPlayerOf,
  saveCardMedia,
  type Card,
  type CardMediaResult,
  type Media,
  type MediaPlayerView,
  type MediaSide,
} from '@jade/core';
import { useEffect, useMemo, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';

import { useDatabase } from '../../db/DatabaseProvider';
import { useT } from '../../i18n';
import { mediaFolderUri, mediaStore } from '../../platform/media-store';
import { pickMediaFile } from '../../platform/user-files';
import { WebView } from '../../platform/webview';
import { Button, Field } from '../../ui/controls';
import { COLORS, common, RADII, SPACING } from '../../ui/theme';
import { allowsPlayerLoad, hostOf, playerPageOf } from './player-page';

function Player({ view, label }: { view: MediaPlayerView; label: string }) {
  const page = useMemo(() => playerPageOf(view, mediaFolderUri()), [view]);
  return (
    <View style={page.type === 'video' ? styles.video : styles.audio}>
      <WebView
        accessibilityLabel={label}
        source={{ html: page.html, baseUrl: page.baseUrl }}
        style={styles.fill}
        // The page is the app's own and holds one player: it reads the one media directory, or
        // nothing of the phone at all, keeps no sign-in and opens nothing.
        javaScriptEnabled={page.scripts}
        domStorageEnabled={page.scripts}
        allowFileAccess={page.localFiles}
        allowFileAccessFromFileURLs={false}
        allowUniversalAccessFromFileURLs={false}
        thirdPartyCookiesEnabled={false}
        sharedCookiesEnabled={false}
        setSupportMultipleWindows={false}
        javaScriptCanOpenWindowsAutomatically={false}
        mixedContentMode="never"
        allowsFullscreenVideo={page.type === 'video'}
        mediaPlaybackRequiresUserAction
        scrollEnabled={false}
        overScrollMode="never"
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={(request) => allowsPlayerLoad(page, request)}
      />
    </View>
  );
}

function FilePlayer({ media, view }: { media: Media; view: MediaPlayerView }) {
  const text = useT().media;
  // A file the card names may not be on this phone yet: it comes with a sync or a package.
  const [present, setPresent] = useState<boolean | null>(null);
  useEffect(() => {
    let current = true;
    if (media.kind !== 'file') return undefined;
    void mediaStore.has(media).then(
      (has) => {
        if (current) setPresent(has);
      },
      () => {
        if (current) setPresent(false);
      },
    );
    return () => {
      current = false;
    };
  }, [media]);
  if (view.kind !== 'file' || present === null) return null;
  if (!present) {
    return (
      <Text style={styles.missing} accessibilityRole="text">
        {text.missing(view.label)}
      </Text>
    );
  }
  return <Player view={view} label={text.player(view.label)} />;
}

function LinkPlayer({ view }: { view: Exclude<MediaPlayerView, { kind: 'file' }> }) {
  const text = useT().media;
  const [playing, setPlaying] = useState(false);
  const kind = text.linkKinds[view.kind === 'youtube' ? 'youtube' : view.type];
  return (
    <View style={styles.link}>
      <View>
        <Text style={styles.kind}>{kind}</Text>
        <Text style={common.muted}>{hostOf(view.url)}</Text>
      </View>
      {playing && <Player view={view} label={text.player(kind)} />}
      <View style={styles.row}>
        {!playing && (
          <Button
            label={text.play}
            kind="primary"
            style={styles.grow}
            accessibilityLabel={`${text.play}: ${kind}`}
            onPress={() => {
              setPlaying(true);
            }}
          />
        )}
        <Button
          label={text.openOutside}
          style={styles.grow}
          onPress={() => {
            // Only https addresses are stored (core's schema).
            void Linking.openURL(view.url);
          }}
        />
      </View>
    </View>
  );
}

/** Plays one media item of a card. */
export function MediaBlock({ media }: { media: Media }) {
  const view = mediaPlayerOf(media);
  // A new player for another item: the state of the old one does not carry over.
  return view.kind === 'file' ? (
    <FilePlayer key={view.fileName} media={media} view={view} />
  ) : (
    <LinkPlayer key={view.url} view={view} />
  );
}

/**
 * The media of one side of a saved card, in the editor: what is there, with a way to remove it,
 * or the two ways to add one. A change is stored at once, apart from the text of the card.
 */
export function MediaFields({
  card,
  side,
  onSaved,
}: {
  card: Card;
  side: MediaSide;
  onSaved: (card: Card) => void;
}) {
  const text = useT();
  const m = text.media;
  const context = useDatabase();
  const media = card.media[side];
  const [linking, setLinking] = useState(false);
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const run = (change: () => Promise<CardMediaResult | null>) => {
    setBusy(true);
    setProblem(null);
    change()
      .then((result) => {
        if (result === null) return;
        if (!result.ok) {
          setProblem(result.message);
          return;
        }
        setLinking(false);
        setAddress('');
        onSaved(result.card);
      })
      .catch((caught: unknown) => {
        setProblem(caught instanceof Error ? caught.message : String(caught));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const addFile = () => {
    run(async () => {
      const picked = await pickMediaFile(MEDIA_LIMITS.maxFileBytes);
      if (picked === null) return null;
      return attachCardMedia(context, mediaStore, { cardId: card.id, side, picked });
    });
  };
  const set = (next: Media | null) => {
    run(() => saveCardMedia(context, mediaStore, { cardId: card.id, side, media: next }));
  };
  const view = media ? mediaPlayerOf(media) : null;

  return (
    <View style={styles.fields} accessibilityLabel={m.sides[side]}>
      <Text style={styles.label}>{m.sides[side]}</Text>
      {media && view ? (
        <>
          <Text style={common.muted}>
            {view.kind === 'file'
              ? `${view.label} · ${m.types[view.type]} · ${view.size}`
              : `${m.linkKinds[view.kind === 'youtube' ? 'youtube' : view.type]} · ${hostOf(view.url)}`}
          </Text>
          <MediaBlock media={media} />
          <Button
            label={m.remove}
            kind="danger"
            busy={busy}
            accessibilityLabel={`${m.remove}: ${m.sides[side]}`}
            onPress={() => {
              set(null);
            }}
          />
        </>
      ) : linking ? (
        <>
          <Field
            label={m.linkLabel}
            hint={m.linkHint}
            value={address}
            editable={!busy}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            placeholder="https://youtu.be/…"
            onChangeText={setAddress}
          />
          <View style={styles.row}>
            <Button
              label={m.saveLink}
              kind="primary"
              busy={busy}
              disabled={address.trim() === ''}
              style={styles.grow}
              onPress={() => {
                set({ kind: 'link', url: address.trim() });
              }}
            />
            <Button
              label={text.common.cancel}
              disabled={busy}
              style={styles.grow}
              onPress={() => {
                setLinking(false);
                setProblem(null);
              }}
            />
          </View>
        </>
      ) : (
        <>
          <View style={styles.row}>
            <Button label={m.addFile} busy={busy} style={styles.grow} onPress={addFile} />
            <Button
              label={m.addLink}
              disabled={busy}
              style={styles.grow}
              onPress={() => {
                setLinking(true);
              }}
            />
          </View>
          <Text style={common.muted}>{m.fileHint}</Text>
        </>
      )}
      {problem !== null && (
        <Text style={styles.problem} accessibilityRole="alert" accessibilityLiveRegion="polite">
          {problem}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  video: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: RADII.medium,
    overflow: 'hidden',
    backgroundColor: COLORS.text,
  },
  audio: {
    width: '100%',
    height: 64,
    borderRadius: RADII.medium,
    overflow: 'hidden',
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderWidth: 1,
  },
  fill: { flex: 1, backgroundColor: 'transparent' },
  missing: {
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.muted,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: RADII.medium,
    padding: SPACING.small,
  },
  link: {
    gap: SPACING.small,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: RADII.medium,
    padding: SPACING.small,
    backgroundColor: COLORS.surface,
  },
  kind: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  fields: { gap: SPACING.small },
  label: { fontSize: 14, fontWeight: '600', color: COLORS.text },
  row: { flexDirection: 'row', gap: SPACING.small },
  grow: { flex: 1 },
  problem: { fontSize: 14, lineHeight: 20, color: COLORS.warning },
});
