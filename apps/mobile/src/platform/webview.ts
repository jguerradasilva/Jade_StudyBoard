// The WebView of the in-app browser, with the props and the methods the app uses. The package
// ships its sources, whose platform files the compiler cannot tell apart; this gives one type.
import type { ComponentType, Ref } from 'react';
import type { NativeSyntheticEvent, StyleProp, ViewStyle } from 'react-native';
import { WebView as NativeWebView } from 'react-native-webview';

export interface WebViewHandle {
  injectJavaScript: (code: string) => void;
  goBack: () => void;
  reload: () => void;
  stopLoading: () => void;
}

export interface WebViewNavigation {
  url: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
}

export interface WebViewLoadRequest {
  url: string;
  /** Android: false for a frame inside the page. */
  isTopFrame?: boolean;
}

export interface WebViewProps {
  ref?: Ref<WebViewHandle>;
  /** A page of the web, or a page the app wrote, shown as if it came from `baseUrl`. */
  source: { uri: string } | { html: string; baseUrl: string };
  style?: StyleProp<ViewStyle>;
  javaScriptEnabled?: boolean;
  domStorageEnabled?: boolean;
  /** Android: a video may take the whole screen. */
  allowsFullscreenVideo?: boolean;
  mediaPlaybackRequiresUserAction?: boolean;
  scrollEnabled?: boolean;
  overScrollMode?: 'always' | 'content' | 'never';
  accessibilityLabel?: string;
  thirdPartyCookiesEnabled?: boolean;
  sharedCookiesEnabled?: boolean;
  incognito?: boolean;
  allowFileAccess?: boolean;
  allowFileAccessFromFileURLs?: boolean;
  allowUniversalAccessFromFileURLs?: boolean;
  setSupportMultipleWindows?: boolean;
  javaScriptCanOpenWindowsAutomatically?: boolean;
  mixedContentMode?: 'never' | 'always' | 'compatibility';
  originWhitelist?: string[];
  onShouldStartLoadWithRequest?: (request: WebViewLoadRequest) => boolean;
  onNavigationStateChange?: (state: WebViewNavigation) => void;
  onMessage?: (event: NativeSyntheticEvent<{ data: string }>) => void;
  onLoadStart?: () => void;
  /** The page finished loading, or gave up. */
  onLoadEnd?: () => void;
  onError?: (event: NativeSyntheticEvent<{ description: string }>) => void;
}

export const WebView = NativeWebView as unknown as ComponentType<WebViewProps>;
