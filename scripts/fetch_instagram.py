"""Fetch the latest Instagram posts from the Behold JSON feed and save them into the site.

Writes assets/ig/feed.json and one JPEG per post (assets/ig/<post id>.jpg).
Runs daily from .github/workflows/instagram.yml. Standard library only.

    python3 scripts/fetch_instagram.py                 # fetch from Behold
    python3 scripts/fetch_instagram.py --from feed.json  # use a saved feed (no Behold view used)
"""
import json
import pathlib
import sys
import urllib.request

FEED_ID = "xpUeKK6bkwXX1D4MB945"
FEED_URL = f"https://feeds.behold.so/{FEED_ID}"
OUT = pathlib.Path(__file__).resolve().parent.parent / "assets" / "ig"
UA = {"User-Agent": "portfolio-feed/1.0"}
TYPES = {"VIDEO": "video", "CAROUSEL_ALBUM": "carousel", "IMAGE": "image"}


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
        return r.read()


def main():
    if len(sys.argv) == 3 and sys.argv[1] == "--from":
        raw = json.loads(pathlib.Path(sys.argv[2]).read_text())
    else:
        raw = json.loads(get(FEED_URL))
    posts = raw.get("posts") or []
    if not posts:
        sys.exit("feed has no posts; keeping the current files")

    OUT.mkdir(parents=True, exist_ok=True)
    items, keep = [], {"feed.json"}
    for p in posts:
        size = (p.get("sizes") or {}).get("medium") or {}
        src = size.get("mediaUrl")
        if not src:
            continue
        name = f"{p['id']}.jpg"
        path = OUT / name
        if not path.exists():
            path.write_bytes(get(src))
        keep.add(name)
        rgb = (p.get("colorPalette") or {}).get("dominant", "")
        items.append({
            "id": p["id"],
            "url": p.get("permalink", ""),
            "type": TYPES.get(p.get("mediaType"), "image"),
            "caption": (p.get("prunedCaption") or p.get("caption") or "").strip(),
            "date": (p.get("timestamp") or "")[:10],
            "image": f"assets/ig/{name}",
            "width": size.get("width", 700),
            "height": size.get("height", 700),
            "color": f"rgb({rgb})" if rgb else "",
        })

    data = {
        "username": raw.get("username", ""),
        "profile": f"https://www.instagram.com/{raw.get('username', '')}/",
        "posts": items,
    }
    feed = OUT / "feed.json"
    text = json.dumps(data, ensure_ascii=False, indent=1) + "\n"
    if not feed.exists() or feed.read_text() != text:
        feed.write_text(text)
    for f in OUT.iterdir():
        if f.name not in keep:
            f.unlink()
    print(f"{len(items)} posts from @{data['username']}")


if __name__ == "__main__":
    main()
