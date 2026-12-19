// Android opens jade://expo-sharing when another app shares with this one (F18). The shared
// content is read here, held for New import, and the route hands over to that tab at once.
import { readSharedContent } from '@jade/core';
import { router } from 'expo-router';
import { clearSharedPayloads, getSharedPayloads } from 'expo-sharing';
import { useEffect } from 'react';

import { holdShared } from '../src/features/import/shared';

export default function SharedIntoApp() {
  useEffect(() => {
    let content;
    try {
      content = readSharedContent(getSharedPayloads());
    } finally {
      clearSharedPayloads();
    }
    if (content.kind !== 'none') holdShared(content);
    router.replace('/create');
  }, []);
  return null;
}
