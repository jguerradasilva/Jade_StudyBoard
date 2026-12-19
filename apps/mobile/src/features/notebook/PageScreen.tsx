// A page of the notebook (ADR 029): typed text with ink over it. The text and the ink share one
// sheet measured in the units of the core, so a page looks the same here and on the desktop.
// One finger draws; two fingers scroll while a drawing tool is chosen.
import {
  canDraw,
  changeInk,
  coreMessages,
  deletePage,
  eraseAlong,
  eraseAt,
  getPage,
  HIGHLIGHTER_OPACITY,
  INK_COLORS,
  INK_SIZES,
  INK_TOOLS,
  inkHistory,
  makeStroke,
  MAX_PAGE_TEXT_LENGTH,
  MAX_PAGE_TITLE_LENGTH,
  redoInk,
  savePage,
  SHEET,
  sheetHeight,
  strokePath,
  undoInk,
  type InkColor,
  type InkPoint,
  type InkSize,
  type InkTool,
  type Stroke,
} from '@jade/core';
import { INK_PAINT } from '@jade/core/design';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  Alert,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type GestureResponderEvent,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { onDataChanged } from '../../db/changes';
import { useDatabase } from '../../db/DatabaseProvider';
import { useT } from '../../i18n';
import { COLORS, common, MIN_TOUCH_TARGET, RADII, SPACING } from '../../ui/theme';

/** How long after the last change a page is saved. */
const SAVE_DELAY_MS = 800;

type Mode = 'text' | InkTool | 'eraser';
const MODES: readonly Mode[] = ['text', ...INK_TOOLS, 'eraser'];

/** Each tool keeps the colour and the width it was last used with. */
type Pens = Record<InkTool, { color: InkColor; size: InkSize }>;
const DEFAULT_PENS: Pens = {
  pen: { color: 'ink', size: 'medium' },
  highlighter: { color: 'yellow', size: 'medium' },
};

function isInkTool(mode: Mode): mode is InkTool {
  return mode === 'pen' || mode === 'highlighter';
}

function InkPath({ stroke }: { stroke: Stroke }) {
  return (
    <Path
      d={strokePath(stroke)}
      stroke={COLORS[INK_PAINT[stroke.color]]}
      strokeWidth={stroke.width}
      strokeOpacity={stroke.tool === 'highlighter' ? HIGHLIGHTER_OPACITY : 1}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  );
}

/** The ink that is already on the page. Not drawn again while a new stroke follows the finger. */
const InkStrokes = memo(function InkStrokes({ strokes }: { strokes: readonly Stroke[] }) {
  return (
    <>
      {strokes.map((stroke, index) => (
        <InkPath key={index} stroke={stroke} />
      ))}
    </>
  );
});

function ToolButton({
  label,
  glyph,
  disabled = false,
  onPress,
}: {
  label: string;
  glyph: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.toolButton, disabled && styles.off]}
    >
      <Text style={styles.glyph}>{glyph}</Text>
    </Pressable>
  );
}

interface Content {
  title: string;
  text: string;
  strokes: Stroke[];
}

export function PageScreen() {
  const text = useT();
  const m = text.notebook;
  const labels = coreMessages().study;
  const context = useDatabase();
  const router = useRouter();
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  // Read once: from here on the screen holds the page, and saves what changes.
  const [loaded] = useState(() => getPage(context, id));

  const [title, setTitle] = useState(loaded?.title ?? '');
  const [body, setBody] = useState(loaded?.text ?? '');
  const [ink, setInk] = useState(() => inkHistory(loaded?.strokes ?? []));
  const [mode, setMode] = useState<Mode>('text');
  const [pens, setPens] = useState<Pens>(DEFAULT_PENS);
  /** The stroke that follows the finger, not yet on the page. */
  const [live, setLive] = useState<Stroke | null>(null);
  /** What is left of the ink while the eraser is down. One drag is one step to undo. */
  const [erasing, setErasing] = useState<Stroke[] | null>(null);
  const [width, setWidth] = useState(0);
  const [textHeight, setTextHeight] = useState(0);
  const [full, setFull] = useState(false);
  const [gone, setGone] = useState(loaded === null);

  /** What the database has. What differs from it is still to be saved. */
  const saved = useRef<Content>({
    title: loaded?.title ?? '',
    text: loaded?.text ?? '',
    strokes: loaded?.strokes ?? [],
  });
  const latest = useRef<Content>(saved.current);
  latest.current = { title, text: body, strokes: ink.strokes };
  const knownUpdatedAt = useRef(loaded?.updatedAt ?? '');
  const closed = useRef(loaded === null);
  const scroll = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const scrollY = useRef(0);

  const save = useCallback(() => {
    if (closed.current) return;
    const next = latest.current;
    const before = saved.current;
    const patch = {
      ...(next.title === before.title ? {} : { title: next.title }),
      ...(next.text === before.text ? {} : { text: next.text }),
      ...(next.strokes === before.strokes ? {} : { strokes: next.strokes }),
    };
    if (Object.keys(patch).length === 0) return;
    try {
      knownUpdatedAt.current = savePage(context, id, patch).updatedAt;
      saved.current = next;
    } catch {
      // The page was deleted on another device and the sync brought that here.
      closed.current = true;
      setGone(true);
    }
  }, [context, id]);

  // Saved a moment after the last change, and on the way out.
  useEffect(() => {
    const timer = setTimeout(save, SAVE_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [title, body, ink.strokes, save]);
  useEffect(() => save, [save]);

  // A sync brought a newer version of this page while nothing here waited to be saved.
  useEffect(
    () =>
      onDataChanged(() => {
        if (closed.current) return;
        const page = getPage(context, id);
        if (!page) {
          closed.current = true;
          setGone(true);
          return;
        }
        const now = latest.current;
        const before = saved.current;
        const unsaved =
          now.title !== before.title || now.text !== before.text || now.strokes !== before.strokes;
        if (unsaved || page.updatedAt <= knownUpdatedAt.current) return;
        knownUpdatedAt.current = page.updatedAt;
        saved.current = { title: page.title, text: page.text, strokes: page.strokes };
        setTitle(page.title);
        setBody(page.text);
        setInk(inkHistory(page.strokes));
      }),
    [context, id],
  );

  const scale = width / SHEET.width;
  const strokes = erasing ?? ink.strokes;
  const height = sheetHeight(strokes, textHeight);
  const tool = isInkTool(mode) ? mode : null;
  const pen = tool ? pens[tool] : null;

  // The gesture reads what is current through this, so one responder serves the whole screen.
  const drawing = useRef({ mode, pens, strokes: ink.strokes, scale });
  drawing.current = { mode, pens, strokes: ink.strokes, scale };
  const path = useRef<InkPoint[] | null>(null);
  const eraserAt = useRef<InkPoint | null>(null);
  const erased = useRef<Stroke[] | null>(null);
  const twoFingers = useRef<{ pageY: number; scrollY: number } | null>(null);

  const responder = useMemo(() => {
    const pointOf = (event: GestureResponderEvent): InkPoint => {
      const by = drawing.current.scale || 1;
      return { x: event.nativeEvent.locationX / by, y: event.nativeEvent.locationY / by };
    };
    const strokeOf = (points: InkPoint[]): Stroke | null => {
      const now = drawing.current;
      if (!isInkTool(now.mode)) return null;
      const { color, size } = now.pens[now.mode];
      return makeStroke(now.mode, color, size, points);
    };
    /** Ends what the finger was doing. `keep`: it goes on the page. */
    const finish = (keep: boolean) => {
      if (eraserAt.current) {
        const left = erased.current;
        eraserAt.current = null;
        erased.current = null;
        if (keep && left) setInk((history) => changeInk(history, left));
        setErasing(null);
      }
      if (path.current) {
        const drawn = keep ? strokeOf(path.current) : null;
        path.current = null;
        setLive(null);
        if (drawn) setInk((history) => changeInk(history, [...history.strokes, drawn]));
      }
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => drawing.current.mode !== 'text',
      onMoveShouldSetPanResponder: () => drawing.current.mode !== 'text',
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => {
        const now = drawing.current;
        if (event.nativeEvent.touches.length > 1) return;
        const at = pointOf(event);
        if (now.mode === 'eraser') {
          eraserAt.current = at;
          erased.current = eraseAt(now.strokes, at);
          setErasing(erased.current);
          return;
        }
        if (!canDraw(now.strokes)) {
          setFull(true);
          return;
        }
        path.current = [at];
        setLive(strokeOf(path.current));
      },
      onPanResponderMove: (event) => {
        const touches = event.nativeEvent.touches;
        const first = touches[0];
        if (touches.length > 1 && first) {
          // A second finger came down: what the first one drew was the start of a scroll.
          finish(false);
          twoFingers.current ??= { pageY: first.pageY, scrollY: scrollY.current };
          const from = twoFingers.current;
          scroll.current?.scrollTo({
            y: Math.max(0, from.scrollY - (first.pageY - from.pageY)),
            animated: false,
          });
          return;
        }
        if (twoFingers.current) return;
        const at = pointOf(event);
        if (eraserAt.current) {
          const from = eraserAt.current;
          eraserAt.current = at;
          erased.current = eraseAlong(erased.current ?? drawing.current.strokes, from, at);
          setErasing(erased.current);
          return;
        }
        if (!path.current) return;
        path.current.push(at);
        setLive(strokeOf(path.current));
      },
      onPanResponderRelease: () => {
        finish(twoFingers.current === null);
        twoFingers.current = null;
      },
      onPanResponderTerminate: () => {
        finish(false);
        twoFingers.current = null;
      },
    });
  }, []);

  if (gone) {
    return (
      <View style={[common.screen, common.content]}>
        <Text style={common.body} accessibilityRole="alert">
          {labels.pageGone}
        </Text>
      </View>
    );
  }

  const remove = () => {
    closed.current = true;
    deletePage(context, id);
    router.back();
  };
  const modeLabel = (entry: Mode) => (isInkTool(entry) ? labels.inkTools[entry] : m.modes[entry]);

  return (
    <View style={common.screen}>
      <View style={styles.head}>
        <TextInput
          accessibilityLabel={m.pageTitle}
          value={title}
          maxLength={MAX_PAGE_TITLE_LENGTH}
          autoFocus={fresh === '1'}
          selectTextOnFocus={fresh === '1'}
          onChangeText={setTitle}
          onBlur={() => {
            // A page always has a title: the list shows it.
            if (title.trim() === '') setTitle(labels.untitledPage);
          }}
          style={styles.title}
        />
        <ToolButton
          label={m.deletePage}
          glyph="✕"
          onPress={() => {
            // An empty page has nothing to lose.
            if (body.trim() === '' && ink.strokes.length === 0) {
              remove();
              return;
            }
            Alert.alert(m.deleteTitle, m.deleteBody, [
              { text: text.common.cancel, style: 'cancel' },
              { text: text.common.delete, style: 'destructive', onPress: remove },
            ]);
          }}
        />
      </View>
      <View style={styles.bar}>
        <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={m.tool}>
          {MODES.map((entry) => (
            <Pressable
              key={entry}
              accessibilityRole="radio"
              accessibilityState={{ checked: mode === entry }}
              onPress={() => {
                setMode(entry);
                setFull(false);
              }}
              style={[styles.mode, mode === entry && styles.modeChosen]}
            >
              <Text style={[styles.modeText, mode === entry && styles.modeTextChosen]}>
                {modeLabel(entry)}
              </Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.row}>
          {tool && pen ? (
            <>
              <View
                style={styles.swatches}
                accessibilityRole="radiogroup"
                accessibilityLabel={m.color}
              >
                {INK_COLORS.map((color) => (
                  <Pressable
                    key={color}
                    accessibilityRole="radio"
                    accessibilityLabel={labels.inkColors[color]}
                    accessibilityState={{ checked: pen.color === color }}
                    hitSlop={8}
                    onPress={() => {
                      setPens((all) => ({ ...all, [tool]: { ...all[tool], color } }));
                    }}
                    style={[
                      styles.swatch,
                      { backgroundColor: COLORS[INK_PAINT[color]] },
                      pen.color === color && styles.swatchChosen,
                    ]}
                  />
                ))}
              </View>
              <View
                style={styles.sizes}
                accessibilityRole="radiogroup"
                accessibilityLabel={m.width}
              >
                {INK_SIZES.map((size, index) => (
                  <Pressable
                    key={size}
                    accessibilityRole="radio"
                    accessibilityLabel={labels.inkSizes[size]}
                    accessibilityState={{ checked: pen.size === size }}
                    onPress={() => {
                      setPens((all) => ({ ...all, [tool]: { ...all[tool], size } }));
                    }}
                    style={[styles.size, pen.size === size && styles.modeChosen]}
                  >
                    <View
                      style={[
                        styles.dot,
                        { width: 5 + index * 5, height: 5 + index * 5, borderRadius: 8 },
                      ]}
                    />
                  </Pressable>
                ))}
              </View>
            </>
          ) : (
            <Text style={[common.muted, styles.hint]}>
              {mode === 'eraser' ? m.eraserHint : m.textHint}
            </Text>
          )}
        </View>
        <View style={styles.row}>
          <ToolButton
            label={m.undo}
            glyph="↶"
            disabled={ink.past.length === 0}
            onPress={() => {
              setInk(undoInk);
              setFull(false);
            }}
          />
          <ToolButton
            label={m.redo}
            glyph="↷"
            disabled={ink.future.length === 0}
            onPress={() => {
              setInk(redoInk);
            }}
          />
          {mode !== 'text' && <Text style={[common.muted, styles.hint]}>{m.drawHint}</Text>}
        </View>
        {full && (
          <Text style={styles.notice} accessibilityRole="alert" accessibilityLiveRegion="polite">
            {m.inkFull}
          </Text>
        )}
      </View>
      <ScrollView
        ref={scroll}
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        // With a drawing tool the finger draws: the page scrolls with two fingers.
        scrollEnabled={mode === 'text'}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        onScroll={(event) => {
          scrollY.current = event.nativeEvent.contentOffset.y;
        }}
      >
        <View style={styles.frame}>
          <View
            style={[styles.sheet, width > 0 && { height: height * scale }]}
            onLayout={(event) => {
              setWidth(event.nativeEvent.layout.width);
            }}
          >
            {width > 0 && (
              <>
                <TextInput
                  accessibilityLabel={m.pageText}
                  placeholder={m.placeholder}
                  placeholderTextColor={COLORS.muted}
                  multiline
                  scrollEnabled={false}
                  editable={mode === 'text'}
                  maxLength={MAX_PAGE_TEXT_LENGTH}
                  textAlignVertical="top"
                  value={body}
                  onChangeText={setBody}
                  onContentSizeChange={(event) => {
                    // The text alone; the sheet adds its margins.
                    setTextHeight(
                      Math.ceil(event.nativeEvent.contentSize.height / scale) + 2 * SHEET.padding,
                    );
                  }}
                  style={[
                    styles.sheetText,
                    {
                      padding: SHEET.padding * scale,
                      fontSize: SHEET.fontSize * scale,
                      lineHeight: SHEET.lineHeight * scale,
                    },
                  ]}
                />
                <Svg
                  style={StyleSheet.absoluteFill}
                  width="100%"
                  height="100%"
                  viewBox={`0 0 ${String(SHEET.width)} ${String(height)}`}
                  pointerEvents="none"
                  accessibilityLabel={m.ink(strokes.length)}
                >
                  <InkStrokes strokes={strokes} />
                  {live && <InkPath stroke={live} />}
                </Svg>
                {mode !== 'text' && (
                  <View style={StyleSheet.absoluteFill} {...responder.panHandlers} />
                )}
              </>
            )}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.small,
    paddingHorizontal: SPACING.medium,
    paddingTop: SPACING.small,
  },
  title: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    fontSize: 20,
    fontWeight: '600',
    color: COLORS.text,
    padding: 0,
  },
  bar: {
    gap: 4,
    paddingHorizontal: SPACING.medium,
    paddingBottom: SPACING.small,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderTopWidth: 1,
    borderColor: COLORS.border,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: MIN_TOUCH_TARGET },
  mode: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.small,
  },
  modeChosen: { backgroundColor: COLORS.selected },
  modeText: { fontSize: 14, color: COLORS.text },
  modeTextChosen: { fontWeight: '600', color: COLORS.selectedText },
  swatches: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14 },
  swatch: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  swatchChosen: { borderWidth: 3, borderColor: COLORS.muted },
  sizes: { flexDirection: 'row', alignItems: 'center' },
  size: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.small,
  },
  dot: { backgroundColor: COLORS.text },
  hint: { flex: 1 },
  toolButton: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glyph: { fontSize: 22, color: COLORS.text },
  off: { opacity: 0.35 },
  notice: {
    fontSize: 14,
    color: COLORS.warning,
    backgroundColor: COLORS.warningSurface,
    borderRadius: RADII.small,
    padding: SPACING.small,
  },
  scroll: { flex: 1 },
  scrollContent: { padding: SPACING.small, paddingBottom: SPACING.large },
  // The border is on a frame of its own, so the sheet inside measures only the paper.
  frame: {
    backgroundColor: COLORS.paper,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 4,
    overflow: 'hidden',
  },
  sheet: { minHeight: 200 },
  sheetText: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    color: COLORS.text,
    textAlignVertical: 'top',
  },
});
