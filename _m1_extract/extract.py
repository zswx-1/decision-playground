import json, os, struct

ASAR = r"C:\Users\c7353\AppData\Local\Programs\DeepSeek Harness\resources\app.asar"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
SKILL = "dsh/node_modules/@deepseek-ai/dsh-agent-preset/skills/dsh-doc/"
PREFIXES = [SKILL + "references/", SKILL + "templates/decoration/"]

with open(ASAR, "rb") as f:
    head = f.read(16)
    a, header_size, json_size = struct.unpack("<III", head[:12])
    f.seek(16)
    raw = f.read(json_size).decode("utf-8", "replace")
    index, end = json.JSONDecoder().raw_decode(raw)
    base = 8 + header_size

    def walk(node, path):
        for name, entry in node.get("files", {}).items():
            p = path + name
            if "files" in entry:
                walk(entry, p + "/")
            elif "size" in entry and any(p.startswith(pre) for pre in PREFIXES):
                f.seek(base + int(entry["offset"]))
                blob = f.read(entry["size"])
                rel = p[len(SKILL):]
                dst = os.path.join(OUT, *rel.split("/"))
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                with open(dst, "wb") as g:
                    g.write(blob)
                print("OK", rel, entry["size"])

    walk(index, "")
print("done")
