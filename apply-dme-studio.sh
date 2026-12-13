#!/usr/bin/env bash
# Ganti "Jurkon Studio" -> "DME Studio" (teks + logo DME oranye + gambar yang memuat teksnya).
# Jalankan dari root repo smartphone-empire:  bash apply-dme-studio.sh
# Aman dijalankan ulang (gambar hanya diproses bila masih versi asli).
set -euo pipefail
[ -f index.html ] && [ -f web.html ] || { echo "Jalankan dari root repo (yang berisi index.html dan web.html)."; exit 1; }
command -v python3 >/dev/null || { echo "python3 tidak ditemukan"; exit 1; }
python3 -c "import PIL" 2>/dev/null || { echo "Memasang Pillow..."; pip install --quiet --user pillow; }
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

cat > "$TMP/teks.py" <<'PY'
import os,re,sys
ROOT='.'
EXT=('.html','.js','.mjs','.json','.svg','.webmanifest','.xml','.css')
SKIP_FILES={'.well-known/assetlinks.json','game/src/core/Integrity.js'}
SKIP_DIRS={'node_modules','.git','.github'}

ORANGE='#E4501A'
MARK=('<svg viewBox="0 0 32 32" width="16" height="16" aria-hidden="true" focusable="false" '
      'style="vertical-align:-3px;margin-right:6px"><rect width="32" height="32" rx="7.5" fill="#0E5A46"/>'
      '<path d="M23.35 11.75A8.5 8.5 0 1 0 24.5 16" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/>'
      '<path d="M16.5 16H24.5" fill="none" stroke="%s" stroke-width="4" stroke-linecap="round"/></svg>')%ORANGE
WORD='<b style="color:%s;font-weight:inherit">DME</b> Studio'%ORANGE

changed={}
def sub(t,pat,rep,flags=0,tag=None):
    n=len(re.findall(pat,t,flags))
    if n: t=re.sub(pat,rep,t,flags=flags)
    return t,n

for root,dirs,files in os.walk(ROOT):
    dirs[:]=[d for d in dirs if d not in SKIP_DIRS]
    for f in files:
        p=os.path.join(root,f); rel=os.path.relpath(p,ROOT)
        if rel in SKIP_FILES or not f.lower().endswith(EXT): continue
        try: t=open(p,encoding='utf-8').read()
        except Exception: continue
        if not re.search('jurkon studio',t,re.I): continue
        o=t; log=[]
        # 1. footer / copyright dengan logo DME (HTML)
        t,n=sub(t,r'<span>© (\d{4}) Jurkon Studio</span>',lambda m:'<span>'+MARK+'© '+m.group(1)+' '+WORD+'</span>'); log.append(('footer-span',n))
        t,n=sub(t,r'(<p class="legal"[^>]*>)© (\d{4}) Jurkon Studio</p>',lambda m:m.group(1)+MARK+'© '+m.group(2)+' '+WORD+'</p>'); log.append(('legal-p',n))
        t,n=sub(t,r'<span>© \$\{new Date\(\)\.getFullYear\(\)\} Jurkon Studio</span>',lambda m:'<span>'+MARK+'© ${new Date().getFullYear()} '+WORD+'</span>'); log.append(('footer-tpl',n))
        # 2. kicker studio di web.html
        t,n=sub(t,r'<div class="kicker">Jurkon Studio</div>','<div class="kicker">'+MARK+WORD+'</div>'); log.append(('kicker',n))
        # 3. kartu studio di Settings game (JS string)
        t,n=sub(t,r"<div class=\"se-st-name\">Jurkon Studio</div>",'<div class="se-st-name">'+WORD+'</div>'); log.append(('se-st-name',n))
        # 4. sisanya: teks biasa
        t,n=sub(t,r'Jurkon Studio','DME Studio'); log.append(('plain',n))
        t,n=sub(t,r'JURKON STUDIO','DME STUDIO'); log.append(('PLAIN',n))
        if t!=o:
            open(p,'w',encoding='utf-8').write(t); changed[rel]=[x for x in log if x[1]]
print('[teks+logo]',len(changed),'file diubah')
PY

cat > "$TMP/gambar.py" <<'PY'
import sys, numpy as np
from PIL import Image, ImageDraw, ImageFont
FONT='/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed-Oblique.ttf'
ORANGE=(228,80,26)
# (file, window(x0,y0,x1,y1), fill mode)
CFG=[('assets/img/loading-id.webp',(230,834,520,873),'light'),
     ('assets/img/loading-screen.jpg',(230,834,520,873),'light'),
     ('assets/img/loading-en.webp',(280,1098,510,1135),'below'),
     ('assets/img/cover-wide-2560x1440.png',(900,1100,1660,1170),'solid'),
     ('assets/img/cover-narrow-1440x2560.png',(360,1640,1080,1720),'solid'),
     ('assets/img/og-home.jpg',(420,495,780,530),'solid')]
SPEC={'assets/img/loading-id.webp':(295,482,281,494),'assets/img/loading-screen.jpg':(295,482,281,494),
 'assets/img/loading-en.webp':(313,452,305,461),'assets/img/cover-wide-2560x1440.png':(1059,1498,1013,1543),
 'assets/img/cover-narrow-1440x2560.png':(505,933,460,977),'assets/img/og-home.jpg':(497,702,474,723)}
def runs(mask,gap):
    cols=np.where(mask.any(axis=0))[0]
    if len(cols)==0: return []
    out=[[cols[0],cols[0]]]
    for c in cols[1:]:
        if c-out[-1][1]<=gap: out[-1][1]=c
        else: out.append([c,c])
    return out
def detect(im,win):
    a=np.asarray(im.convert('RGB')).astype(int)
    x0,y0,x1,y1=win; w=a[y0:y1,x0:x1]
    dark=(w.max(axis=2)<115)&(abs(w[:,:,0]-w[:,:,2])<60)   # tinta gelap netral, bukan biru
    gap=max(6,(x1-x0)//40)
    rs=runs(dark,gap)
    return dark,rs
def process(path,win,mode,out=None,preview=False):
    im=Image.open(path); fmt=im.format; im=im.convert('RGB')
    dark,rs=detect(im,win); x0,y0,x1,y1=win
    # buang goresan tipis (garis pendek di kiri/kanan) -> ambil run lebar terbesar sebagai teks
    rs2=[(a,b) for a,b in rs]
    print(path,'runs',[(a+x0,b+x0) for a,b in rs2])
    # teks = run terlebar; garis = run yang tinggi <= 5px
    def height(r):
        ys=np.where(dark[:,r[0]:r[1]+1].any(axis=1))[0]; return ys.min(),ys.max()
    sx0,sx1,dl,dr=SPEC[path]
    ta=sx0-x0; tb=sx1-x0; cand=[(ta,tb)]
    ys=np.where(dark[:,ta:tb+1].any(axis=1))[0]; ty0,ty1=ys.min(),ys.max()
    H=ty1-ty0+1; W=tb-ta+1
    pad=max(3,H//8)
    bx0,bx1=x0+ta-pad,x0+tb+pad+1; by0,by1=y0+ty0-pad,y0+ty1+pad+1
    arr=np.asarray(im).copy()
    if mode=='solid':
        ring=np.concatenate([arr[by0-6:by0-2,bx0:bx1].reshape(-1,3),arr[by1+2:by1+6,bx0:bx1].reshape(-1,3)])
        col=np.median(ring,axis=0); arr[by0:by1,bx0:bx1]=col
    elif mode=='light':
        reg=np.asarray(im)[y0:y1,x0:x1].reshape(-1,3).astype(int)
        lum=reg.mean(axis=1); ok=(lum>205)&((reg.max(axis=1)-reg.min(axis=1))<25)
        col=np.median(reg[ok],axis=0); arr[by0:by1,bx0:bx1]=col
    else:
        if mode=='above': strip=arr[by0-pad-4:by0-pad,bx0:bx1] if False else arr[by1+2:by1+8,bx0:bx1]
        else: strip=arr[by1+3:by1+9,bx0:bx1]
        col=np.median(strip,axis=0)           # per kolom
        # haluskan sedikit agar tidak bergaris
        arr[by0:by1,bx0:bx1]=col[None,:,:]
    base=Image.fromarray(arr.astype('uint8'))
    # warna tinta asli
    wpix=np.asarray(im)[y0:y1,x0:x1][dark]; ink=tuple(int(v) for v in np.median(wpix,axis=0)) if len(wpix) else (20,24,40)
    # render teks di kanvas 4x
    S=4
    def size_for(h):
        lo,hi=6,400
        while lo<hi:
            m=(lo+hi)//2; f=ImageFont.truetype(FONT,m*S)
            bb=f.getbbox('by DME Studio'); hh=(bb[3]-bb[1])/S
            if hh<h: lo=m+1
            else: hi=m
        return lo
    fs=size_for(H*0.98)
    left=dl-x0; right=dr-x0
    avail=(right-left)-2*max(10,H//3)
    while fs>6 and ImageFont.truetype(FONT,fs*S).getlength('by DME Studio')/S>avail: fs-=1
    f=ImageFont.truetype(FONT,fs*S)
    parts=[('by ',ink),('DME',ORANGE),(' Studio',ink)]
    widths=[f.getlength(t) for t,_ in parts]; tw=sum(widths)
    bb=f.getbbox('by DME Studio'); th=bb[3]-bb[1]
    cw=int(tw+4*S*4); chh=int(th+4*S*4)
    layer=Image.new('RGBA',(cw,chh),(0,0,0,0)); d=ImageDraw.Draw(layer)
    x=8*S
    for (t,c),w in zip(parts,widths):
        d.text((x,8*S-bb[1]),t,font=f,fill=c+(255,)); x+=w
    layer=layer.resize((cw//S,chh//S),Image.LANCZOS)
    cx=x0+(ta+tb)//2; cy=y0+(ty0+ty1)//2
    px=int(cx-layer.width/2); py=int(cy-layer.height/2)
    base=base.convert('RGBA'); base.alpha_composite(layer,(px,py)); base=base.convert('RGB')
    if out is None: out=path
    kw={}
    if path.endswith('.webp'): kw=dict(quality=92,method=6)
    elif path.endswith('.jpg'): kw=dict(quality=93,optimize=True,subsampling=0)
    elif path.endswith('.png'): kw=dict(optimize=True)
    base.save(out,**kw)
    print('  ->',out,'size',base.size,'fs',fs,'H',H)


import hashlib,os,shutil
ORIG={'assets/img/loading-id.webp':'a45fd107','assets/img/loading-screen.jpg':'0a127923','assets/img/loading-en.webp':'4badfe56',
 'assets/img/cover-wide-2560x1440.png':'c56076d5','assets/img/cover-narrow-1440x2560.png':'14d65ca0','assets/img/og-home.jpg':'e9d8f158'}
def md5(p): return hashlib.md5(open(p,'rb').read()).hexdigest()[:8]
done=0
for p,w,m in CFG:
    if not os.path.exists(p): print('  lewati (tidak ada):',p); continue
    if md5(p)!=ORIG[p]: print('  lewati (bukan gambar asli / sudah diubah):',p); continue
    gp='game/'+p; same=os.path.exists(gp) and md5(gp)==ORIG[p]
    process(p,w,m); done+=1
    if same: shutil.copyfile(p,gp)
print('[gambar]',done,'gambar diperbarui')
PY

python3 "$TMP/teks.py"
python3 "$TMP/gambar.py"
echo
echo "Selesai. Cek perubahan:  git status --short | head ; git diff --stat | tail -1"
echo "Sisa 'jurkon' yang sengaja dibiarkan (jurkon.my.id, repo GitHub, package Android, kunci Integrity):"
grep -rIil jurkon --include=*.html --include=*.js --include=*.mjs --include=*.json --include=*.svg --include=*.webmanifest . 2>/dev/null | grep -v node_modules | wc -l
