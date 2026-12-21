// The in-app browser (screen 04, F5, F6, F7, F23): the user opens a course page, signs in if it
// asks, and captures it. The capture runs core's extraction script in the page and gets its
// answer back through the WebView bridge; core checks every byte of it. Nothing here clicks or
// types in the page (ADR 004). The first capture of a site asks the user first, with what the
// site's robots.txt says. A course run (ADR 034) uses the same WebView to open and read the pages
// the user ticked: its panel takes the place of the capture panel.
import {
  assembleCapture,
  buildExtractExpression,
  checkSourcesAgainstCapture,
  checkRobots,
  confirmDomainConsent,
  createCourseRun,
  describeRobots,
  domainOf,
  isAllowedCaptureNavigation,
  needsDomainConsent,
  toWebUrl,
  type CourseOpenResult,
  type CourseReadResult,
  type RobotsInfo,
} from '@jade/core';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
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

import { useAppData } from '../../db/DatabaseProvider';
import { WebView, type WebViewHandle, type WebViewNavigation } from '../../platform/webview';
import { Button } from '../../ui/controls';
import { COLORS, common, MIN_TOUCH_TARGET, RADII, SPACING } from '../../ui/theme';
import { CoursePanel } from './CoursePanel';
import { holdCapture } from './pending';
import { sentence } from './present';
import { getRobotsText } from './robots';
import { t, useT } from '../../i18n';

const START_PAGE = 'https://www.google.com/';
const CAPTURE_TIMEOUT_MS = 15_000;
/** An answer larger than this cannot be a capture within core's limits. */
const MAX_MESSAGE_CHARS = 8 * 1024 * 1024;
/** The long edge of a screenshot sent to the model. */
const MAX_SCREENSHOT_EDGE = 1568;
/** A page a course run opens (ADR 034) gets this long to load. */
const OPEN_TIMEOUT_MS = 45_000;
/** After the load: time for a page that fills itself in by script, or that moves on. */
const SETTLE_MS = 1_500;

/**
 * The code injected to read the page: it runs one of core's read-only scripts and posts its
 * answer, tagged with the request number, so an answer the page posts by itself is not taken
 * for it.
 */
function readCode(request: string, expression: string): string {
  return `(function () {
    var post = function (value) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ jadeCapture: ${JSON.stringify(request)}, href: String(location.href), value: value }));
    };
    try { post(${expression}); } catch (error) { post(null); }
  })(); true;`;
}

type Asking = { url: string; domain: string; robots: RobotsInfo };

/** What the script answered, and the address of the page it ran in. */
type Extracted = { raw: unknown; href: string | null };

/** A page a course run asked for, until it has loaded and settled, or failed. */
interface Opening {
  begun: () => void;
  loaded: () => void;
  failed: (why: string) => void;
  left: () => void;
}

export function BrowserScreen() {
  const text = useT();
  const { context, drafter } = useAppData();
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
  /** The capture of one page, or the run over the pages of a course (ADR 034). */
  const [mode, setMode] = useState<'page' | 'course'>('page');
  /** Counts up to load again an address the WebView already has as its source. */
  const [loadKey, setLoadKey] = useState(0);
  const pageUrl = useRef(firstPage);
  const sourceUrl = useRef(firstPage);
  const opening = useRef<Opening | null>(null);
  const onScreen = useRef(true);

  const go = () => {
    const url = toWebUrl(address);
    if (url === null) {
      setProblem(text.browser.typeAddress);
      return;
    }
    setProblem(null);
    sourceUrl.current = url;
    setSource(url);
  };

  const onNavigation = (state: WebViewNavigation) => {
    pageUrl.current = state.url;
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

  /** Runs a read-only script of core in the page; no answer when it did not answer in time. */
  const evaluate = (expression: string): Promise<Extracted> =>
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
      webView.current?.injectJavaScript(readCode(request, expression));
    });

  /** Loads an address for a course run and waits until the page has loaded and settled. */
  const open = (url: string): Promise<CourseOpenResult> =>
    new Promise((resolve) => {
      const gone: CourseOpenResult = { ok: false, stop: true, message: t().course.left };
      if (!onScreen.current) {
        resolve(gone);
        return;
      }
      let begun = false;
      let settle: ReturnType<typeof setTimeout> | undefined;
      const finish = (result: CourseOpenResult) => {
        clearTimeout(limit);
        clearTimeout(settle);
        if (opening.current === entry) opening.current = null;
        resolve(result);
      };
      const limit = setTimeout(() => {
        // What is left of this load must not be taken for the next page's.
        webView.current?.stopLoading();
        finish({ ok: false, message: t().course.tookTooLong });
      }, OPEN_TIMEOUT_MS);
      const entry: Opening = {
        // A load that starts, also a later one by script, puts off the reading of the page.
        begun: () => {
          begun = true;
          clearTimeout(settle);
        },
        // The end of a load that began before this one was asked for is not this page's.
        loaded: () => {
          if (!begun) return;
          clearTimeout(settle);
          settle = setTimeout(() => {
            finish(onScreen.current ? { ok: true, url: pageUrl.current } : gone);
          }, SETTLE_MS);
        },
        failed: (why) => {
          finish({ ok: false, message: t().course.didNotLoad(why) });
        },
        left: () => {
          finish(gone);
        },
      };
      opening.current = entry;
      if (url === sourceUrl.current) {
        setLoadKey((before) => before + 1);
      } else {
        sourceUrl.current = url;
        setSource(url);
      }
    });

  /** Reads the text of the page on show, for a course run: the main frame, as a capture does. */
  const read = async (): Promise<CourseReadResult> => {
    const { raw, href } = await evaluate(buildExtractExpression());
    const result = assembleCapture({
      capturedAt: context.clock.now().toISOString(),
      frames: [{ url: href ?? pageUrl.current, isMain: true, raw }],
    });
    return result.ok
      ? { ok: true, capture: result.capture }
      : { ok: false, message: sentence(result.error) };
  };

  // The run outlives a render: it reaches the WebView through what this render defined last.
  const port = useRef({ open, read });
  port.current = { open, read };
  const [run] = useState(() =>
    createCourseRun({
      context,
      drafter,
      browser: { open: (url) => port.current.open(url), read: () => port.current.read() },
      wait: (ms) =>
        new Promise((resolve) => {
          setTimeout(resolve, ms);
        }),
    }),
  );
  const course = useSyncExternalStore(run.subscribe, run.getState);
  const walking = course.phase === 'visiting';
  // A run reads pages only while its screen is there.
  useEffect(() => {
    onScreen.current = true;
    return () => {
      onScreen.current = false;
      opening.current?.left();
      run.stop();
    };
  }, [run]);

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
      setProblem(text.browser.openFirst);
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      // Checked before anything is read: the first capture of a site asks first (F23).
      if (needsDomainConsent(context, url)) {
        const robots = await checkRobots(getRobotsText, url, context.clock);
        setAsking({ url, domain, robots });
        return;
      }
      const { raw, href } = await evaluate(buildExtractExpression());
      // The page may have moved on between the tap and the script: what was read must come
      // from the site the user confirmed, and is filed under the address it was read at.
      if (href !== null && (domainOf(href) !== domain || needsDomainConsent(context, href))) {
        setProblem(text.browser.pageChanged);
        return;
      }
      const result = assembleCapture({
        capturedAt: context.clock.now().toISOString(),
        frames: [{ url: href ?? url, isMain: true, raw }],
      });
      if (!result.ok) {
        setProblem(text.browser.unreadable(sentence(result.error)));
        return;
      }
      // The page may have moved to another site while it was read.
      if (result.capture.url === null || domainOf(result.capture.url) !== domain) {
        setProblem(text.browser.pageChanged);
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
      <Stack.Screen options={{ title: page.title === '' ? text.nav.browser : page.title }} />
      <View style={styles.bar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={text.browser.back}
          accessibilityState={{ disabled: !canGoBack || walking }}
          disabled={!canGoBack || walking}
          onPress={() => webView.current?.goBack()}
          style={styles.icon}
        >
          <Text style={[styles.iconText, (!canGoBack || walking) && styles.off]}>‹</Text>
        </Pressable>
        <TextInput
          accessibilityLabel={text.browser.address}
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
          // While a course run opens pages, the browser is not to be steered.
          editable={!walking}
          style={styles.address}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={text.browser.reload}
          accessibilityState={{ disabled: walking }}
          disabled={walking}
          onPress={() => webView.current?.reload()}
          style={styles.icon}
        >
          <Text style={[styles.iconText, walking && styles.off]}>↻</Text>
        </Pressable>
      </View>

      <View
        ref={pageView}
        collapsable={false}
        style={styles.page}
        // The pages a run opens are read, not used: touches wait until the last one is read.
        pointerEvents={walking ? 'none' : 'auto'}
        onLayout={(event) => {
          setSize(event.nativeEvent.layout);
        }}
      >
        <WebView
          key={loadKey}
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
          onLoadStart={() => opening.current?.begun()}
          onLoadEnd={() => opening.current?.loaded()}
          onError={(event) => opening.current?.failed(event.nativeEvent.description)}
        />
      </View>

      {mode === 'course' || course.phase !== 'idle' ? (
        <CoursePanel
          collectionId={collectionId}
          pageUrl={page.url}
          pageTitle={page.title}
          evaluate={evaluate}
          run={run}
          state={course}
          onClose={() => {
            setMode('page');
          }}
        />
      ) : (
        <View style={styles.panel}>
          {asking !== null ? (
            <View style={styles.consent} accessibilityRole="alert">
              <Text style={common.heading}>{text.browser.firstCapture(asking.domain)}</Text>
              <Text style={common.body}>{text.browser.consent}</Text>
              <Text style={common.muted}>{describeRobots(asking.robots)}</Text>
              <View style={styles.row}>
                <Button
                  label={text.browser.capture}
                  kind="primary"
                  style={styles.grow}
                  onPress={confirm}
                />
                <Button
                  label={text.common.cancel}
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
                <Text style={[common.body, styles.grow]}>{text.browser.withScreenshot}</Text>
                <Switch
                  accessibilityLabel={text.browser.withScreenshotLabel}
                  value={withScreenshot}
                  onValueChange={setWithScreenshot}
                />
              </View>
              <Button
                label={text.browser.captureThis}
                kind="primary"
                busy={busy}
                onPress={() => void capture()}
              />
              <Button
                label={text.course.wholeCourse}
                disabled={busy}
                onPress={() => {
                  setProblem(null);
                  setMode('course');
                }}
              />
            </>
          )}
        </View>
      )}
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
