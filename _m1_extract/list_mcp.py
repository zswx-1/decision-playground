import json, struct

ASAR = r"C:\Users\c7353\AppData\Local\Programs\DeepSeek Harness\resources\app.asar"
with open(ASAR, "rb") as f:
    head = f.read(16)
    a, header_size, json_size = struct.unpack("<III", head[:12])
    f.seek(16)
    raw = f.read(json_size).decode("utf-8", "replace")
    index, end = json.JSONDecoder().raw_decode(raw)

hits = []
def walk(node, path):
    for name, entry in node.get("files", {}).items():
        p = path + name
        if "files" in entry:
            walk(entry, p + "/")
        elif "mcp-client" in p and p.endswith((".js", ".json")):
            hits.append(p)

walk(index, "")
for h in hits[:60]:
    print(h)
print("total", len(hits))
