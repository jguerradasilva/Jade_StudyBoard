// Android Auto Backup rules for Jade StudyBoard (F24, ADR 011).
//
// Backed up: the database (expo-sqlite keeps it in files/SQLite) and ordinary preferences.
// The media files of the cards (files/media, ADR 030) go with a transfer from one phone to
// another, but stay out of the cloud backup: it holds 25 MB for the whole app, and a backup
// that passes that is not made at all, which would cost the database its copy. Media comes
// back by the sync folder or by an export package.
// Left out: expo-secure-store's preferences, which hold the Anthropic API key and the device id.
// Its values are encrypted with a Keystore key that never leaves the phone, so a restored copy
// could not be read anyway; leaving them out also means a restored phone gets a new device id.
//
// expo-secure-store's own rules include only preferences, and an Android rule file with any
// <include> backs up nothing else, so they would leave the database out. These rules replace them.
const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const BACKUP_RULES = 'jade_backup_rules';
const EXTRACTION_RULES = 'jade_data_extraction_rules';

const RULES = [
  '<include domain="file" path="SQLite/"/>',
  '<include domain="sharedpref" path="."/>',
  '<exclude domain="sharedpref" path="SecureStore.xml"/>',
];

const TRANSFER_RULES = [RULES[0], '<include domain="file" path="media/"/>', ...RULES.slice(1)];

const indent = (lines, spaces) => lines.map((line) => ' '.repeat(spaces) + line).join('\n');

const backupXml = `<?xml version="1.0" encoding="utf-8"?>
<!-- Android 11 and lower. Written by plugins/with-backup-rules.js. -->
<full-backup-content>
${indent(RULES, 2)}
</full-backup-content>
`;

const extractionXml = `<?xml version="1.0" encoding="utf-8"?>
<!-- Android 12 and higher. Written by plugins/with-backup-rules.js. -->
<data-extraction-rules>
  <cloud-backup>
${indent(RULES, 4)}
  </cloud-backup>
  <device-transfer>
${indent(TRANSFER_RULES, 4)}
  </device-transfer>
</data-extraction-rules>
`;

function withBackupRules(config) {
  config = withDangerousMod(config, [
    'android',
    (modConfig) => {
      const dir = join(modConfig.modRequest.platformProjectRoot, 'app/src/main/res/xml');
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${BACKUP_RULES}.xml`), backupXml);
      writeFileSync(join(dir, `${EXTRACTION_RULES}.xml`), extractionXml);
      return modConfig;
    },
  ]);
  return withAndroidManifest(config, (modConfig) => {
    const application = modConfig.modResults.manifest.application?.[0];
    if (!application) throw new Error('AndroidManifest.xml has no <application>');
    application.$['android:allowBackup'] = 'true';
    application.$['android:fullBackupContent'] = `@xml/${BACKUP_RULES}`;
    application.$['android:dataExtractionRules'] = `@xml/${EXTRACTION_RULES}`;
    return modConfig;
  });
}

module.exports = withBackupRules;
