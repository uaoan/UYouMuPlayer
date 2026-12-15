"""Static checks of removed Android installer/runtime paths. Not a malware scan."""
from pathlib import Path
import xml.etree.ElementTree as ET
r=Path(__file__).resolve().parents[1];a=r/'androidApp';root=ET.parse(a/'src/main/AndroidManifest.xml').getroot();ns='{http://schemas.android.com/apk/res/android}'
assert 'android.permission.REQUEST_INSTALL_PACKAGES' not in [p.get(ns+'name') for p in root.findall('uses-permission')]
assert root.find('application').get(ns+'allowBackup')=='false'
assert not list(a.rglob('liblogvar_node.so'))
s=(a/'src/main/java/com/umovie/app/MainActivity.kt').read_text();assert 'ACTION_MANAGE_UNKNOWN_APP_SOURCES' not in s and 'canRequestPackageInstalls' not in s and 'settings.safeBrowsingEnabled = true' in s
s=(r/'shared/src/main/kotlin/com/umovie/core/LogVarRuntime.kt').read_text();assert 'require(platform == "windows")' in s and 'require(platform != "android")' in s
print('PASS Android source no longer declares APK installer permission or packages LogVar launcher; local execution gated; Safe Browsing enabled. Static checks only.')
