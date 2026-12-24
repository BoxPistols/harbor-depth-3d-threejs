"""高さの基準の確かめ：測量の陸の部分を、国土地理院の5m標高（DEM5A。T.P. 基準）と、平らな所だけで比べる。

  python3 -I tools/site/check_datum.py        … core_shape.py grids のあと
2026年12月の結果：差の中央値は、海の測量（2025年）で +0.13m、陸の測量（2021年）で +0.16m。
最低水面が基準なら 1m 近くずれるので、どちらも T.P. とみてよい。比べるだけに使い、標高のデータは配らない。
"""
import json, os, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
import numpy as np
from PIL import Image
from scipy import ndimage as nd
g=json.load(open(os.path.join(HERE, '../../public/data/sites/fukude/site.json')))['geo']
W=os.path.join(CACHE,'work'); T=os.path.join(CACHE,'dem5'); Z=15; os.makedirs(T,exist_ok=True)
xs=np.arange(-810,811,5.0); X,Zz=np.meshgrid(xs,xs)
lon=g['lon0']+X*g['lonX']+Zz*g['lonZ']; lat=g['lat0']+X*g['latX']+Zz*g['latZ']
n=2**Z*256; px=(lon+180)/360*n; la=np.radians(lat); py=(0.5-np.arcsinh(np.tan(la))/(2*np.pi))*n
dem=np.full(X.shape,np.nan); ix,iy=px.astype(int),py.astype(int)
for tx in range(ix.min()//256,ix.max()//256+1):
  for ty in range(iy.min()//256,iy.max()//256+1):
    f=f"{T}/{tx}_{ty}.png"
    if not os.path.exists(f): subprocess.run(["curl","-sSf","-m","20","-o",f,f"https://cyberjapandata.gsi.go.jp/xyz/dem5a_png/{Z}/{tx}/{ty}.png"])
    if not os.path.exists(f): continue
    a=np.asarray(Image.open(f).convert("RGB")).astype(int); v=a[...,0]*65536+a[...,1]*256+a[...,2]; h=np.where(v<2**23,v*.01,(v-2**24)*.01); h[v==2**23]=np.nan
    m=(ix//256==tx)&(iy//256==ty); dem[m]=h[iy[m]%256,ix[m]%256]
print("DEMのある点",np.isfinite(dem).mean().round(2))
for t in ("LP","ALB"):
  d=np.load(f"{W}/grid_{t}.npz"); z=np.where(d["t"]>0,d["z"],np.nan)
  iz=((Zz+820)*2).astype(int); jx=((X+820)*2).astype(int)
  s=np.stack([z[np.clip(iz+a,0,3279),np.clip(jx+b,0,3279)] for a in range(-3,4) for b in range(-3,4)])
  ok=np.isfinite(s).all(0); med=np.median(s,0); flat=ok&(np.ptp(np.where(np.isfinite(s),s,0),0)<0.15)&np.isfinite(dem)
  # DEM の側も平らな所だけ
  dv=nd.generic_filter(dem,np.ptp,3); flat&=dv<0.3
  r=(med-dem)[flat]; q=np.percentile(r,[10,25,50,75,90]).round(2) if r.size else None
  print(t,"平らな陸の点",r.size,"差の分位(10,25,50,75,90%) m",q)
