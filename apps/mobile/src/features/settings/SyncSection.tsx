// Sync (screen 10, F25, ADR 013): the folder of the cloud drive this phone syncs with, Sync now,
// and the devices that took part. The rules, sentences and device list are core's.
import { describeSyncTime, setSyncFolder, type SyncStatus } from '@jade/core';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useAppData } from '../../db/DatabaseProvider';
import { pickSyncFolder } from '../../platform/sync-folder';
import { Button } from '../../ui/controls';
import { COLORS, common, SPACING } from '../../ui/theme';

const PLATFORM_NAMES = { desktop: 'computer', android: 'Android phone' } as const;

/** The folder as the user knows it: the last part of the address the picker gave. */
function folderName(uri: string): string {
  const decoded = decodeURIComponent(uri);
  const last = decoded
    .split(/[/:]/)
    .filter((part) => part !== '')
    .at(-1);
  return last ?? decoded;
}

export function SyncSection() {
  const { context, syncer } = useAppData();
  const [status, setStatus] = useState<SyncStatus & { running: boolean }>(() => syncer.status());
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<SyncStatus & { running: boolean }>) => {
    setBusy(true);
    try {
      setStatus(await action());
    } finally {
      setBusy(false);
    }
  };

  const choose = () =>
    run(async () => {
      const folder = await pickSyncFolder();
      if (folder === null) return syncer.status();
      setSyncFolder(context, folder);
      return syncer.run();
    });

  const now = new Date();
  const others = status.devices.filter((device) => !device.isThisDevice);
  return (
    <View style={common.card}>
      <Text style={common.heading}>Sync</Text>
      <Text style={common.muted}>
        Choose the folder of your cloud drive (Google Drive, OneDrive, Dropbox) that your computer
        syncs with. Each device keeps its own file there and reads the others.
      </Text>
      <Text style={common.body}>
        Folder: {status.folder === null ? 'none chosen' : folderName(status.folder)}
      </Text>
      <View style={styles.actions}>
        <Button
          label={status.folder === null ? 'Choose folder' : 'Change folder'}
          kind={status.folder === null ? 'primary' : 'secondary'}
          disabled={busy}
          onPress={() => void choose()}
        />
        {status.folder !== null && (
          <Button
            label="Sync now"
            kind="primary"
            busy={busy}
            onPress={() => void run(() => syncer.run())}
          />
        )}
      </View>
      {status.lastSync && (
        <Text
          style={[common.body, !status.lastSync.ok && styles.problem]}
          accessibilityLiveRegion="polite"
        >
          Last sync {describeSyncTime(status.lastSync.at, now)}. {status.lastSync.message}
        </Text>
      )}
      {others.length > 0 && (
        <Text style={common.muted}>
          Other devices:{' '}
          {others
            .map(
              (device) =>
                `${device.name} (${PLATFORM_NAMES[device.platform]}${
                  device.lastSyncAt ? `, wrote ${describeSyncTime(device.lastSyncAt, now)}` : ''
                })`,
            )
            .join(', ')}
        </Text>
      )}
      {status.folder !== null && (
        <Button
          label="Stop syncing"
          disabled={busy}
          onPress={() => {
            setSyncFolder(context, null);
            setStatus(syncer.status());
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', gap: SPACING.small, flexWrap: 'wrap' },
  problem: { color: COLORS.wrong },
});
