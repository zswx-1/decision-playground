import json, os, struct, re, sys

ASAR = r"C:\Users\c7353\AppData\Local\Programs\DeepSeek Harness\resources\app.asar"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
NAME_RE = re.compile(r"forge|api-remotes|api-gateway|typert", re.I)
MAX_SIZE = 4_000_000

def walk(index, prefix=""):
    for name, entry in index.get("files", {}).items():
        rel = prefix + "/" + name if prefix else name
        if isinstance(entry, dict) and "files" in entry:
            yield from walk(entry, rel)
        elif isinstance(entry, dict):
            yield rel, entry

with open(ASAR, "rb") as f:
    head = f.read(16)
    a, header_size, json_size = struct.unpack("<III", head[:12])
    f.seek(16)
    raw = f.read(json_size).decode("utf-8", "replace")
    index, _ = json.JSONDecoder().raw_decode(raw)
    base = 8 + header_size
    pkgs = sorted({m.group(1) for _, _ in [("", {})] for rel, _ in walk(index)
                   for m in [re.match(r"dsh/node_modules/((?:@[^/]+/)?[^/]+)/", rel)] if m and NAME_RE.search(m.group(1))})
    print("PACKAGES:", *pkgs, sep="\n  ")
    count = 0
    for rel, entry in walk(index):
        m = re.match(r"dsh/node_modules/((?:@[^/]+/)?[^/]+)/", rel)
        if not m or not NAME_RE.search(m.group(1)):
            continue
        if "offset" not in entry or "size" not in entry:
            continue
        if int(entry["size"]) > MAX_SIZE:
            continue
        if not re.search(r"\.(ts|tsx|js|mjs|cjs|md)$", rel):
            continue
        # keep sources and READMEs, skip built lib bundles unless tiny
        if "/lib/" in rel and int(entry["size"]) > 120_000:
            continue
        f.seek(base + int(entry["offset"]))
        blob = f.read(int(entry["size"]))
        dst = os.path.join(OUT, *rel.split("/"))
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        with open(dst, "wb") as g:
            g.write(blob)
        count += 1
    print("extracted", count)
