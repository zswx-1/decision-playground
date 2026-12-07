import json, os, struct, re
ASAR = r"C:\Users\c7353\AppData\Local\Programs\DeepSeek Harness\resources\app.asar"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
NAME_RE = re.compile(r"theme|token", re.I)
def walk(index, prefix=""):
    for name, entry in index.get("files", {}).items():
        rel = prefix + "/" + name if prefix else name
        if isinstance(entry, dict) and "files" in entry:
            yield from walk(entry, rel)
        elif isinstance(entry, dict):
            yield rel, entry
with open(ASAR, "rb") as f:
    head = f.read(16)
    a, hs, js = struct.unpack("<III", head[:12])
    f.seek(16)
    raw = f.read(js).decode("utf-8", "replace")
    index, _ = json.JSONDecoder().raw_decode(raw)
    base = 8 + hs
    pkgs = set()
    hits = []
    for rel, entry in walk(index):
        m = re.match(r"dsh/node_modules/@deepseek-ai/([^/]+)/", rel)
        if m and NAME_RE.search(m.group(1)):
            pkgs.add(m.group(1))
        if NAME_RE.search(rel) and re.search(r"\.(css|ts|md)$", rel) and "offset" in entry and "size" in entry:
            if int(entry["size"]) <= 400000 and "/lib/" not in rel:
                hits.append(rel)
    print("PACKAGES:", sorted(pkgs))
    n = 0
    for rel in hits[:80]:
        cur = index
        ok = True
        for p in rel.split("/"):
            cur = cur.get("files", {}).get(p)
            if cur is None:
                ok = False
                break
        if not ok or "offset" not in cur:
            continue
        f.seek(base + int(cur["offset"]))
        blob = f.read(int(cur["size"]))
        dst = os.path.join(OUT, *rel.split("/"))
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        open(dst, "wb").write(blob)
        n += 1
    print("extracted", n, "of", len(hits))
