// The in-app browser (screen 04, F5, F6, F7, F23): the user opens a course page, signs in if it
// asks, and captures it. The capture runs core's extraction script in the page and gets its
// answer back through the WebView bridge; core checks every byte of it. Nothing here clicks or
// types in the page (ADR 004). The first capture of a site asks the user first, with what the
// site's robots.txt says.
import {
  assembleCapture,
  buildExtractExpression,
  checkSourcesAgainstCapture,
  checkRobots,
  confirmDomainConsent,
  describeRobots,
  domainOf,
  isAllowedCaptureNavigation,
  needsDomainConsent,
  toWebUrl,
  type RobotsInfo,
} from '@jade/core';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import {
  PixelRatio,
  Pressable,
  type HostInstance,
  type NativeSyntheticEvent,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDatabase } from '../../db/DatabaseProvider';
import { WebView, type WebViewHandle, type WebViewNavigation } from '../../platform/webview';
import { Button } from '../../ui/controls';
import { COLORS, common, MIN_TOUCH_TARGET, RADII, SPACING } from '../../ui/theme';
import { holdCapture } from './pending';
import { sentence } from './present';

const START_PAGE = 'https://www.google.com/';
const CAPTURE_TIMEOUT_MS = 15_000;
/** An answer larger than this cannot be a capture within core's limits. */
const MAX_MESSAGE_CHARS = 8 * 1024 * 1024;
/** The long edge of a screenshot sent to the model. */
const MAX_SCREENSHOT_EDGE = 1568;
const ROBOTS_TIMEOUT_MS = 8_000;

/** Reads a robots.txt, with a time limit. Throws when the site cannot be reached. */
async function getText(url: string): Promise<{ status: number; text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, ROBOTS_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal, credentials: 'omit' });
    return { status: response.status, text: await response.text() };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The code injected to capture: it runs the extraction script and posts its answer, tagged with
 * the request number, so an answer the page posts by itself is not taken for it.
 */
function captureCode(request: string): string {
  return `(function () {
    var post = function (value) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ jadeCapture: ${JSON.stringify(request)}, href: String(location.href), value: value }));
    };
    try { post(${buildExtractExpression()}); } catch (error) { post(null); }
  })(); true;`;
}

type Asking = { url: string; domain: string; robots: RobotsInfo };

/** What the script answered, and the address of the page it ran in. */
type Extracted = { raw: unknown; href: string | null };

export function BrowserScreen() {
  const context = useDatabase();
  const insets = useSafeAreaInsets();
  const { collection: collectionId, url: sharedUrl } = useLocalSearchParams<{
    collection: string;
    url?: string;
  }>();
  // A page another app shared opens first; anything that is not a web address is ignored.
  const [firstPage] = useState(
    () => (sharedUrl === undefined ? null : toWebUrl(sharedUrl)) ?? START_PAGE,
  );
  const webView = useRef<WebViewHandle>(null);
  const pageView = useRef<HostInstance>(null);
  const [address, setAddress] = useState('');
  const [page, setPage] = useState<{ url: string; title: string }>({ url: firstPage, title: '' });
  const [source, setSource] = useState(firstPage);
  const [canGoBack, setCanGoBack] = useState(false);
  const [withScreenshot, setWithScreenshot] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [size, setSize] = useState({ width: 1, height: 1 });
  const waiting = useRef<{ request: string; resolve: (answer: Extracted) => void } | null>(null);

  const go = () => {
    const url = toWebUrl(address);
    if (url === null) {
      setProblem('Type a web address, like course.example.com/lesson-1.');
      return;
    }
    setProblem(null);
    setSource(url);
  };

  const onNavigation = (state: WebViewNavigation) => {
    setPage({ url: state.url, title: state.title });
    setCanGoBack(state.canGoBack);
    if (!state.loading) setAddress(state.url);
  };

  const onMessage = (event: NativeSyntheticEvent<{ data: string }>) => {
    const { data } = event.nativeEvent;
    const expected = waiting.current;
    if (expected === null || data.length > MAX_MESSAGE_CHARS) return;
    let message: unknown;
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    if (
      typeof message !== 'object' ||
      message === null ||
      (message as { jadeCapture?: unknown }).jadeCapture !== expected.request
    ) {
      return;
    }
    waiting.current = null;
    const { value, href } = message as { value?: unknown; href?: unknown };
    expected.resolve({ raw: value ?? null, href: typeof href === 'string' ? href : null });
  };

  /** Runs the extraction script in the page; no answer when it did not answer in time. */
  const extract = (): Promise<Extracted> =>
    new Promise((resolve) => {
      const request = `${String(Date.now())}-${String(Math.random()).slice(2)}`;
      const timer = setTimeout(() => {
        if (waiting.current?.request === request) waiting.current = null;
        resolve({ raw: null, href: null });
      }, CAPTURE_TIMEOUT_MS);
      waiting.current = {
        request,
        resolve: (answer) => {
          clearTimeout(timer);
          resolve(answer);
        },
      };
      webView.current?.injectJavaScript(captureCode(request));
    });

  const screenshot = async () => {
    const width = Math.round(size.width * PixelRatio.get());
    const height = Math.round(size.height * PixelRatio.get());
    const scale = Math.min(1, MAX_SCREENSHOT_EDGE / Math.max(width, height));
    const fitted = {
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
    };
    const base64 = await captureRef(pageView, {
      format: 'jpg',
      quality: 0.82,
      result: 'base64',
      // The size of the image, in pixels.
      width: fitted.width,
      height: fitted.height,
    });
    return { base64, ...fitted };
  };

  const capture = async () => {
    const url = page.url;
    const domain = domainOf(url);
    if (domain === null) {
      setProblem('Open a web page first.');
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      // Checked before anything is read: the first capture of a site asks first (F23).
      if (needsDomainConsent(context, url)) {
        const robots = await checkRobots(getText, url, context.clock);
        setAsking({ url, domain, robots });
        return;
      }
      const { raw, href } = await extract();
      // The page may have moved on between the tap and the script: what was read must come
      // from the site the user confirmed, and is filed under the address it was read at.
      if (href !== null && (domainOf(href) !== domain || needsDomainConsent(context, href))) {
        setProblem('The page changed while it was being captured. Try again.');
        return;
      }
      const result = assembleCapture({
        capturedAt: context.clock.now().toISOString(),
        frames: [{ url: href ?? url, isMain: true, raw }],
      });
      if (!result.ok) {
        setProblem(
          `${sentence(result.error)} Try again once the page has loaded, include a screenshot, or paste the text.`,
        );
        return;
      }
      // The page may have moved to another site while it was read.
      if (result.capture.url === null || domainOf(result.capture.url) !== domain) {
        setProblem('The page changed while it was being captured. Try again.');
        return;
      }
      holdCapture({
        collectionId,
        capture: result.capture,
        screenshot: withScreenshot ? await screenshot() : null,
        // The saved cards of this page are checked now, before any draft request (ADR 020).
        sourceChangedCount: checkSourcesAgainstCapture(context, result.capture).changed,
      });
      router.push('/capture-review');
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const confirm = () => {
    if (asking === null) return;
    // The answer counts for the site on show now, the one the user was asked about.
    if (domainOf(page.url) === asking.domain) {
      confirmDomainConsent(context, { url: page.url, robots: asking.robots });
    }
    setAsking(null);
    void capture();
  };

  return (
    <View style={[common.screen, { paddingBottom: insets.bottom }]}>
      <Stack.Screen options={{ title: page.title === '' ? 'Browser' : page.title }} />
      <View style={styles.bar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          accessibilityState={{ disabled: !canGoBack }}
          disabled={!canGoBack}
          onPress={() => webView.current?.goBack()}
          style={styles.icon}
        >
          <Text style={[styles.iconText, !canGoBack && styles.off]}>‹</Text>
        </Pressable>
        <TextInput
          accessibilityLabel="Web address"
          value={address}
          onChangeText={setAddress}
          onSubmitEditing={go}
          placeholder="course.example.com/lesson-1"
          placeholderTextColor={COLORS.muted}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          returnKeyType="go"
          selectTextOnFocus
          style={styles.address}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Reload"
          onPress={() => webView.current?.reload()}
          style={styles.icon}
        >
          <Text style={styles.iconText}>↻</Text>
        </Pressable>
      </View>

      <View
        ref={pageView}
        collapsable={false}
        style={styles.page}
        onLayout={(event) => {
          setSize(event.nativeEvent.layout);
        }}
      >
        <WebView
          ref={webView}
          source={{ uri: source }}
          // The sign-in of the user stays between sessions, in the WebView's own storage.
          domStorageEnabled
          thirdPartyCookiesEnabled
          sharedCookiesEnabled
          incognito={false}
          // The page gets nothing of the app: no files, no new windows, http(s) only.
          allowFileAccess={false}
          allowFileAccessFromFileURLs={false}
          allowUniversalAccessFromFileURLs={false}
          setSupportMultipleWindows={false}
          javaScriptCanOpenWindowsAutomatically={false}
          mixedContentMode="never"
          originWhitelist={['http://*', 'https://*']}
          onShouldStartLoadWithRequest={(request) =>
            isAllowedCaptureNavigation(request.url, request.isTopFrame ?? true)
          }
          onNavigationStateChange={onNavigation}
          onMessage={onMessage}
        />
      </View>

      <View style={styles.panel}>
        {asking !== null ? (
          <View style={styles.consent} accessibilityRole="alert">
            <Text style={common.heading}>First capture from {asking.domain}</Text>
            <Text style={common.body}>
              Capture only pages you are allowed to study from. The page text is sent to Claude with
              your API key to draft the cards.
            </Text>
            <Text style={common.muted}>{describeRobots(asking.robots)}</Text>
            <View style={styles.row}>
              <Button label="Capture" kind="primary" style={styles.grow} onPress={confirm} />
              <Button
                label="Cancel"
                style={styles.grow}
                onPress={() => {
                  setAsking(null);
                }}
              />
            </View>
          </View>
        ) : (
          <>
            {problem !== null && (
              <Text style={styles.problem} accessibilityLiveRegion="polite">
                {problem}
              </Text>
            )}
            <View style={styles.row}>
              <Text style={[common.body, styles.grow]}>Include a screenshot</Text>
              <Switch
                accessibilityLabel="Include a screenshot of the visible area"
                value={withScreenshot}
                onValueChange={setWithScreenshot}
              />
            </View>
            <Button
              label="Capture this page"
              kind="primary"
              busy={busy}
              onPress={() => void capture()}
            />
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SPACING.small,
    paddingVertical: 4,
    backgroundColor: COLORS.surface,
    borderBottomColor: COLORS.border,
    borderBottomWidth: 1,
  },
  icon: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconText: { fontSize: 24, color: COLORS.text },
  off: { opacity: 0.3 },
  address: {
    flex: 1,
    minHeight: 40,
    borderRadius: RADII.small,
    backgroundColor: COLORS.background,
    paddingHorizontal: SPACING.small,
    fontSize: 15,
    color: COLORS.text,
  },
  page: { flex: 1 },
  panel: {
    gap: SPACING.small,
    padding: SPACING.medium,
    backgroundColor: COLORS.surface,
    borderTopColor: COLORS.border,
    borderTopWidth: 1,
  },
  consent: { gap: SPACING.small },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.small },
  grow: { flex: 1 },
  problem: { color: COLORS.wrong, fontSize: 14 },
});
