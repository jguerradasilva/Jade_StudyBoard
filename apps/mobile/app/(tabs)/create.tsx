// New import (screen 03): a web page in the in-app browser or pasted text. The flow arrives with
// the import issue; the tab is here so the navigation is complete.
import { ScrollView, Text, View } from 'react-native';

import { ScreenHeader } from '../../src/ui/ScreenHeader';
import { common } from '../../src/ui/theme';

export default function NewImport() {
  return (
    <View style={common.screen}>
      <ScreenHeader title="New import" />
      <ScrollView contentContainerStyle={common.content}>
        <View style={common.card}>
          <Text style={common.heading}>Draft cards from a page or from text</Text>
          <Text style={common.muted}>
            Open a course page in the app's browser, or paste text, and get multiple-choice drafts
            to keep, edit or discard. Coming soon on the phone.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}
