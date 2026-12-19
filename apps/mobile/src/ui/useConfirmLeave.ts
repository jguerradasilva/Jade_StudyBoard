import { useNavigation, usePreventRemove } from 'expo-router';
import { Alert } from 'react-native';
import { useT } from '../i18n';

/** Asks before leaving a form with changes that are not saved. */
export function useConfirmLeave(dirty: boolean, what: 'profile' | 'card'): void {
  const navigation = useNavigation();
  const text = useT().leave;
  usePreventRemove(dirty, ({ data }) => {
    Alert.alert(text[what], text.notSaved, [
      { text: text.keepEditing, style: 'cancel' },
      {
        text: text.discard,
        style: 'destructive',
        onPress: () => {
          navigation.dispatch(data.action);
        },
      },
    ]);
  });
}
