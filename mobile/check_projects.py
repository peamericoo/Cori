"""Portable project-integrity checks. Native compilers and UI tests remain mandatory."""

import json
import plistlib
import re
import xml.etree.ElementTree as xml
from pathlib import Path

root = Path(__file__).resolve().parent
ios = root / "ios"
android = root / "android/app/src"
proj = ios / "Cori.xcodeproj"
pbx = (proj / "project.pbxproj").read_text()
objects = re.findall(r"^\s*([0-9A-F]{24}) = \{ isa =", pbx, re.M)
assert len(objects) == len(set(objects)) > 0
assert set(re.findall(r"\b[0-9A-F]{24}\b", pbx)) == set(objects)
for source in ios.rglob("*.swift"):
    if source.parts[len(ios.parts)] in ("Cori", "CoriTests", "CoriUITests"):
        assert f"path = {source.name};" in pbx, source
scheme = xml.parse(proj / "xcshareddata/xcschemes/Cori.xcscheme")
assert len(scheme.findall(".//TestableReference")) == 2
for ref in scheme.findall(".//BuildableReference"):
    assert ref.get("BlueprintIdentifier") in objects
plist = plistlib.loads((ios / "Cori/Info.plist").read_bytes())
assert not plist["NSAppTransportSecurity"].get("NSAllowsArbitraryLoads")
assert plist["CoriOrigin"] == "$(CORI_ORIGIN)"
assert "ENABLE_CORI_PUSH = YES" not in pbx
for descriptor in android.rglob("*.xml"):
    xml.parse(descriptor)
manifest = xml.parse(android / "main/AndroidManifest.xml").find("application")
ns = "{http://schemas.android.com/apk/res/android}"
assert manifest.get(ns + "allowBackup") == manifest.get(ns + "usesCleartextTraffic") == "false"
for name in ["firebase_messaging_auto_init_enabled", "firebase_analytics_collection_enabled"]:
    assert any(
        meta.get(ns + "name") == name and meta.get(ns + "value") == "false"
        for meta in manifest.findall("meta-data")
    )
for i in range(10):
    name = f"cori{i}"
    folder = ios / f"Cori/Assets.xcassets/{name}.imageset"
    images = json.loads((folder / "Contents.json").read_text())["images"]
    src = next(item["filename"] for item in images if "filename" in item)
    png = (folder / src).read_bytes()
    assert png.startswith(b"\x89PNG\r\n\x1a\n")
    assert png == (android / f"main/res/drawable-xxhdpi/{name}.png").read_bytes()
print(f"{len(objects)} Xcode objects, 2 test targets, Android XML and 10 paired PNG assets checked.")
