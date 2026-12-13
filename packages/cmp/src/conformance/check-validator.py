"""Compare this workbook with IAB Europe's published web-validator checklist.

Reads the distribution as a ZIP in memory. Does not install the extension, run
its code or transmit a site's choices. An optional local CRX supports offline use.
"""

import hashlib
import io
import json
from pathlib import Path
import re
import sys
from urllib.request import urlopen
from zipfile import ZipFile


STORE_UPDATE_URL = (
    "https://clients2.google.com/service/update2/crx?response=redirect"
    "&prodversion=150.0.0.0&acceptformat=crx3"
    "&x=id%3Dffhhjklgcfabkpholngojpkijlafjooc%26uc"
)
CHECKLIST_SHA256 = "12414c824899201f1defbcbb2df6cdd7594277bb49c365a2c809c61614522022"
MAX_BYTES = 8 * 1024 * 1024


def walk(value):
    if isinstance(value, dict):
        yield value
        for child in value.values():
            yield from walk(child)
    elif isinstance(value, list):
        for child in value:
            yield from walk(child)


def read_distribution(path):
    with (Path(path).open("rb") if path else urlopen(STORE_UPDATE_URL, timeout=20)) as stream:
        data = stream.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError("Distribution size changed; inspect the new release.")
    return data


def check(data):
    with ZipFile(io.BytesIO(data)) as archive:
        path = "src/utils/structure.json"
        if archive.getinfo(path).file_size > MAX_BYTES:
            raise ValueError("Checklist size changed; inspect the new release.")
        structure = archive.read(path)
        version = json.loads(archive.read("manifest.json"))["version"]
    checksum = hashlib.sha256(structure).hexdigest()
    ids = []
    automated = []
    for item in walk(json.loads(structure)):
        match = re.fullmatch(r"(technical|policy)ComplianceCheck_(\d+)", str(item.get("id")))
        if not match:
            continue
        group = "T" if match[1] == "technical" else "P"
        if item["number"] != int(match[2]) or not isinstance(item["automated"], bool):
            raise ValueError(f"Unexpected checklist metadata in {item['id']}")
        control = f"{group}{item['number']}"
        ids.append(control)
        if item["automated"]:
            automated.append(control)
    workbook = Path(__file__).with_name("web-controls.md").read_text()
    documented = re.findall(r"^\| ([TP]\d+) \|", workbook, re.M)
    print(f"Extension {version}, checklist SHA-256 {checksum}")
    print(f"Official tool definitions: {len(ids)} controls, {len(automated)} automatic, "
          f"{len(ids) - len(automated)} manual")
    if (version != "2.4.0" or checksum != CHECKLIST_SHA256 or documented != ids
            or len(set(ids)) != len(ids)):
        raise ValueError("Workbook or upstream release changed; reconcile by control and content.")
    print("Workbook rows match the 2.4.0 inventory. CMP behavior and official validation are untested.")


if __name__ == "__main__":
    if len(sys.argv) > 2:
        sys.exit("Usage: python3 check-validator.py [official-extension.crx]")
    try:
        check(read_distribution(sys.argv[1] if len(sys.argv) == 2 else None))
    except (OSError, ValueError, KeyError) as error:
        sys.exit(str(error))
