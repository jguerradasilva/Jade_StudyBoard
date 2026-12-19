import { useNavigation, usePreventRemove } from 'expo-router';
import { Alert } from 'react-native';

/** Asks before leaving a form with changes that are not saved. */
export function useConfirmLeave(dirty: boolean, what: string): void {
  const navigation = useNavigation();
  usePreventRemove(dirty, ({ data }) => {
    Alert.alert(`Discard the changes to this ${what}?`, 'They are not saved.', [
      { text: 'Keep editing', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          navigation.dispatch(data.action);
        },
      },
    ]);
  });
}
