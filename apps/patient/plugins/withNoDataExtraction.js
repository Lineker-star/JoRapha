// Android 12+: nothing of this app goes to the cloud backup or to a new phone by device-to-device transfer.
// `allowBackup: false` alone does not stop the transfer there; `android:dataExtractionRules` does (threat model,
// top risk 1). The encryption keys live in the phone's keystore and never move anyway; this keeps even the
// encrypted files on the phone. Kept the same in apps/chw and apps/patient.
const { withAndroidManifest, withDangerousMod, AndroidConfig } = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');

const DOMAINS = ['root', 'file', 'database', 'sharedpref', 'external'];
const excludeAll = DOMAINS.map((d) => `    <exclude domain="${d}" path="." />`).join('\n');
const RULES = `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
  <cloud-backup>
${excludeAll}
  </cloud-backup>
  <device-transfer>
${excludeAll}
  </device-transfer>
</data-extraction-rules>
`;

module.exports = function withNoDataExtraction(config) {
  config = withAndroidManifest(config, (c) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    app.$['android:dataExtractionRules'] = '@xml/data_extraction_rules';
    app.$['android:allowBackup'] = 'false';
    return c;
  });
  return withDangerousMod(config, [
    'android',
    (c) => {
      const dir = path.join(c.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'data_extraction_rules.xml'), RULES);
      return c;
    },
  ]);
};
