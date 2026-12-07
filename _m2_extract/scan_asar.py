import json, os, struct, re, sys

ASAR = r"C:\Users\c7353\AppData\Local\Programs\DeepSeek Harness\resources\app.asar"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
NEEDLES = [b"plugins.bundle.config", b"bundle.config"]

def walk(index, prefix=""):
    for name, entry in index.get("files", {}).items():
        rel = prefix + "/" + name if prefix else name
        if "files" in entry:
            yield from walk(entry, rel)
        else:
            yield rel, entry
    for name, entry in index.get("links", {}).items():
        rel = prefix + "/" + name if prefix else name
        # links point to other entries by path string
        yield ("LINK:" + rel, entry)

with open(ASAR, "rb") as f:
    head = f.read(16)
    a, header_size, json_size = struct.unpack("<III", head[:12])
    f.seek(16)
    raw = f.read(json_size).decode("utf-8", "replace")
    index, end = json.JSONDecoder().raw_decode(raw)
    base = 8 + header_size

    # 1) list candidate package dirs
    pkgs = set()
    for rel, entry in walk(index):
        m = re.match(r"dsh/node_modules/@deepseek-ai/([^/]+)/", rel)
        if m:
            pkgs.add(m.group(1))
    cand = sorted(p for p in pkgs if re.search(r"settings|plugin|config", p, re.I))
    print("CANDIDATE PACKAGES:")
    for p in cand:
        print("  ", p)

    hits = []
    for rel, entry in walk(index):
        if not isinstance(entry, dict) or "size" not in entry or "offset" not in entry:
            continue
        if not re.search(r"\.(js|mjs|cjs|ts|tsx)$", rel):
            continue
        if not re.search(r"settings|plugin|config", rel, re.I):
            continue
        if int(entry["size"]) > 20_000_000:
            continue
        f.seek(base + int(entry["offset"]))
        blob = f.read(int(entry["size"]))
        for nd in NEEDLES:
            if nd in blob:
                hits.append(rel)
                break
    print("HITS:")
    for h in hits:
        print("  ", h)
    os.makedirs(OUT, exist_ok=True)
    for rel in hits:
        # re-find entry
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
        with open(dst, "wb") as g:
            g.write(blob)
        print("EXTRACTED", rel, cur["size"])
