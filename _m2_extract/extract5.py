import json, os, struct, re
ASAR = r"C:\Users\c7353\AppData\Local\Programs\DeepSeek Harness\resources\app.asar"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
PKGS = {"dsh-client-locale", "dsh-locale"}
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
    n = 0
    for rel, entry in walk(index):
        m = re.match(r"dsh/node_modules/@deepseek-ai/([^/]+)/", rel)
        if not m or m.group(1) not in PKGS:
            continue
        if "offset" not in entry or "size" not in entry or int(entry["size"]) > 4_000_000:
            continue
        if not re.search(r"\.(ts|tsx|md)$", rel) or "/lib/" in rel:
            continue
        f.seek(base + int(entry["offset"]))
        blob = f.read(int(entry["size"]))
        dst = os.path.join(OUT, *rel.split("/"))
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        open(dst, "wb").write(blob)
        n += 1
    print("extracted", n)
