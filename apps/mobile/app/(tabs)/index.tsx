// Review is the home screen of the Focus layout (screen 02). The review session itself arrives
// with the review issue; for now the screen says what is waiting today.
import { ScrollView, Text, View } from 'react-native';

import { readSummary } from '../../src/db/today';
import { useCoreQuery } from '../../src/db/useCoreQuery';
import { ScreenHeader } from '../../src/ui/ScreenHeader';
import { common } from '../../src/ui/theme';

function cards(count: number): string {
  return `${String(count)} ${count === 1 ? 'card' : 'cards'}`;
}

export default function ReviewHome() {
  const { value: summary } = useCoreQuery(readSummary);
  return (
    <View style={common.screen}>
      <ScreenHeader title="Review" detail={`${String(summary.reviewCount)} due`} />
      <ScrollView contentContainerStyle={common.content}>
        <View style={common.card}>
          {summary.reviewCount === 0 ? (
            <>
              <Text style={common.heading}>Nothing to review today</Text>
              <Text style={common.muted}>
                {summary.collections.length === 0
                  ? 'Create a collection, then add cards with the + button.'
                  : 'New cards and due reviews show up here.'}
              </Text>
            </>
          ) : (
            <>
              <Text style={common.heading}>{cards(summary.reviewCount)} to study today</Text>
              <Text style={common.muted}>Reviewing on the phone is on its way.</Text>
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}
