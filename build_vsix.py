#!/usr/bin/env python3
"""Build a .vsix package for the KeyQL extension without Node/vsce.

A .vsix is an OPC (Open Packaging Conventions) zip: the extension files live
under an `extension/` folder, alongside an `extension.vsixmanifest` and a
`[Content_Types].xml` at the archive root. This mirrors what `vsce package`
produces so the result installs identically via `code --install-extension`.
"""

import json
import os
import zipfile
from xml.sax.saxutils import escape

ROOT = os.path.dirname(os.path.abspath(__file__))

# Runtime + documentation files that belong in the package.
FILES = [
    "package.json",
    "language-configuration.json",
    "extension.js",
    "formatter.js",
    "syntaxes/keql.tmLanguage.json",
    "examples/sample.keql",
    "README.md",
    "CHANGELOG.md",
    "LICENSE",
]

with open(os.path.join(ROOT, "package.json"), encoding="utf-8") as f:
    pkg = json.load(f)

pub = pkg["publisher"]
name = pkg["name"]
version = pkg["version"]
display = pkg.get("displayName", name)
desc = pkg.get("description", "")
tags = ",".join(pkg.get("keywords", []))
cats = ",".join(pkg.get("categories", []))

manifest = f"""<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="{escape(name)}" Version="{escape(version)}" Publisher="{escape(pub)}" />
    <DisplayName>{escape(display)}</DisplayName>
    <Description xml:space="preserve">{escape(desc)}</Description>
    <Tags>{escape(tags)}</Tags>
    <Categories>{escape(cats)}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="{escape(pkg['engines']['vscode'])}" />
    </Properties>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code" />
  </Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Changelog" Path="extension/CHANGELOG.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE" Addressable="true" />
  </Assets>
</PackageManifest>
"""

content_types = """<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="json" ContentType="application/json" />
  <Default Extension="js" ContentType="application/javascript" />
  <Default Extension="md" ContentType="text/markdown" />
  <Default Extension="keql" ContentType="text/plain" />
  <Default Extension="txt" ContentType="text/plain" />
  <Default Extension="vsixmanifest" ContentType="text/xml" />
  <Default Extension="LICENSE" ContentType="text/plain" />
</Types>
"""

out_path = os.path.join(ROOT, f"{name}-{version}.vsix")
with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("extension.vsixmanifest", manifest)
    z.writestr("[Content_Types].xml", content_types)
    for rel in FILES:
        src = os.path.join(ROOT, rel)
        if not os.path.exists(src):
            raise SystemExit(f"missing file: {rel}")
        z.write(src, f"extension/{rel}")

print(f"Built {os.path.basename(out_path)}")
print(f"Extension id: {pub}.{name}  v{version}")
