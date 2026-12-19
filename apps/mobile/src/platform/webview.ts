// The WebView of the in-app browser, with the props and the methods the app uses. The package
// ships its sources, whose platform files the compiler cannot tell apart; this gives one type.
import type { ComponentType, Ref } from 'react';
import type { NativeSyntheticEvent, StyleProp, ViewStyle } from 'react-native';
import { WebView as NativeWebView } from 'react-native-webview';

export interface WebViewHandle {
  injectJavaScript: (code: string) => void;
  goBack: () => void;
  reload: () => void;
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
  source: { uri: string };
  style?: StyleProp<ViewStyle>;
  domStorageEnabled?: boolean;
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
}

export const WebView = NativeWebView as unknown as ComponentType<WebViewProps>;
