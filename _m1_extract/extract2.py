import json, os, struct

ASAR = r"C:\Users\c7353\AppData\Local\Programs\DeepSeek Harness\resources\app.asar"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
WANT = [
    "dsh/node_modules/@deepseek-ai/dsh-mcp-client/lib/index.js",
    "dsh/node_modules/@deepseek-ai/dsh-mcp-client/package.json",
]

with open(ASAR, "rb") as f:
    head = f.read(16)
    a, header_size, json_size = struct.unpack("<III", head[:12])
    f.seek(16)
    raw = f.read(json_size).decode("utf-8", "replace")
    index, end = json.JSONDecoder().raw_decode(raw)
    base = 8 + header_size

    def find(node, parts):
        cur = node
        for p in parts:
            cur = cur.get("files", {}).get(p)
            if cur is None:
                return None
        return cur

    for rel in WANT:
        entry = find(index, rel.split("/"))
        if not entry or "size" not in entry:
            print("MISSING", rel)
            continue
        f.seek(base + int(entry["offset"]))
        blob = f.read(entry["size"])
        dst = os.path.join(OUT, "mcp-client", os.path.basename(rel))
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        with open(dst, "wb") as g:
            g.write(blob)
        print("OK", rel, entry["size"])
