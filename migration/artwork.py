#!/usr/bin/env python3
"""Copy only known public artwork, validating Supabase single-part multipart ETags."""
import hashlib, pathlib, tempfile, urllib.request, os
base = "https://mklrocckfuoymqvunsmr.supabase.co/storage/v1/object/public/mathlore-assets/"
assets = [[".emptyFolderPlaceholder",0,"d41d8cd98f00b204e9800998ecf8427e"],["bg-1.webp",184202,"2d4e6bd580d6a21e09aed6edb3952d36-1"],["bg-2.webp",184620,"ea97bafa42f06130c51a5c73efd1c56c-1"],["bg-3.webp",202478,"6707dfe38c00de2ae1b41fc7c20ba469-1"],["bg-4.webp",183998,"0c0e96c3a7bc8da9b8b8b0aaa87c9ef6-1"],["bg-7.jpg",650098,"b08c42e0f6e7104e58d7796b0d3b8645-1"],["bg-8.jpg",910343,"581cde3a8a888642902b4ba3bcb6480e-1"],["bg-9.jpg",774964,"93b29aaf7be56c9ff65f134eb1bc5297-1"],["map.webp",92114,"de64a3a1b449610b56369dd8321d6f8e-1"]]
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args): return None
client=urllib.request.build_opener(NoRedirect)
target=pathlib.Path(__file__).resolve().parents[1]/"public"/"mathlore-assets"
if target.exists(): raise SystemExit("destination exists")
with tempfile.TemporaryDirectory(dir=target.parent) as tmp:
    for name,size,etag in assets:
        if size:
            with client.open(base+name,timeout=30) as r:
                body=r.read(size+1)
        else: body=b""
        digest=hashlib.md5(body).digest()
        actual=hashlib.md5(digest).hexdigest()+"-1" if etag.endswith("-1") else digest.hex()
        if len(body)!=size or actual!=etag: raise SystemExit("asset verification failed")
        path=pathlib.Path(tmp)/name
        path.write_bytes(body)
        path.chmod(0o644)
    os.chmod(tmp,0o755)
    os.rename(tmp,target)
print("Verified objects:",len(assets),"bytes:",sum(a[1] for a in assets))
