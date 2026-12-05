#!/usr/bin/env python3
"""Build the regional elevation and relief textures from open geodata.

Requires numpy and Pillow. Sources: Mapzen/Tilezen Terrain Tiles (SRTM, GMTED,
ETOPO1 among other sources; see terms), Natural Earth 1:50m physical vectors.
No political borders. These textures describe present-day physical geography.
"""
import concurrent.futures as futures
import io
from pathlib import Path
import json
import math
import urllib.request
import numpy as np
from PIL import Image, ImageDraw
from PIL import ImageFilter

WEST, EAST, SOUTH, NORTH = 88, 143, 16, 53
W, H, Z = 1464, 1152, 6
OUT = Path(__file__).parent
BASE = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium"
NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson"

def download(url):
    for i in range(3):
        try:
            with urllib.request.urlopen(url, timeout=28) as response:
                return response.read()
        except Exception:
            if i == 2: raise

def tile(task):
    x, y = task
    png = download(f"{BASE}/{Z}/{x}/{y}.png")
    rgb = np.asarray(Image.open(io.BytesIO(png)).convert("RGB"), dtype=np.float32)
    return x, y, rgb[:,:,0] * 256 + rgb[:,:,1] + rgb[:,:,2] / 256 - 32768

def project(points):
    return [(round((lon-WEST)/(EAST-WEST)*(W-1)), round((NORTH-lat)/(NORTH-SOUTH)*(H-1)))
            for lon, lat, *_ in points]

def onscreen(points):
    xs,ys = zip(*points)
    return min(xs)<W and max(xs)>=0 and min(ys)<H and max(ys)>=0

def fetch_geo(name):
    raw=json.loads(download(f"{NE}/ne_50m_{name}.geojson"))
    return [feature["geometry"] for feature in raw["features"] if feature["geometry"]]

def paint_polys(draw, geometries, fill, hole):
    for g in geometries:
        c=g["coordinates"]
        for polygon in c if g["type"]=="MultiPolygon" else [c]:
            coords=project(polygon[0])
            if onscreen(coords):
                draw.polygon(coords,fill=fill)
                for interior in polygon[1:]:
                    draw.polygon(project(interior),fill=hole)

def main():
    lon=np.linspace(WEST,EAST,W)
    lat=np.radians(np.linspace(NORTH,SOUTH,H))
    pp=256*(2**Z)
    xp=(lon+180)/360*pp
    yp=(1-np.arcsinh(np.tan(lat))/math.pi)/2*pp
    tx0, tx1=int(min(xp))//256,(int(max(xp))+1)//256
    ty0, ty1=int(min(yp))//256,(int(max(yp))+1)//256
    pixels=np.zeros(((ty1-ty0+1)*256,(tx1-tx0+1)*256),dtype="float32")
    with futures.ThreadPoolExecutor(max_workers=12) as pool:
        land=pool.submit(fetch_geo,"land")
        lakes=pool.submit(fetch_geo,"lakes")
        rivers=pool.submit(fetch_geo,"rivers_lake_centerlines")
        for x,y,d in pool.map(tile,[(x,y) for x in range(tx0,tx1+1) for y in range(ty0,ty1+1)]):
            x,y=(x-tx0)*256,(y-ty0)*256
            pixels[y:y+256,x:x+256]=d
        mask=Image.new("L",(W,H),0)
        draw=ImageDraw.Draw(mask)
        paint_polys(draw,land.result(),255,0)
        paint_polys(draw,lakes.result(),0,255)
        waterways=Image.new("L",(W,H),0)
        river_draw=ImageDraw.Draw(waterways)
        for g in rivers.result():
            lines=g["coordinates"] if g["type"]=="MultiLineString" else [g["coordinates"]]
            for src in lines:
                coords=project(src)
                if onscreen(coords): river_draw.line(coords,fill=155,width=1)
    xp=xp-tx0*256; yp=yp-ty0*256
    xi,yi=np.floor(xp).astype(int),np.floor(yp).astype(int)
    fx,fy=xp-xi,yp-yi
    raw=(pixels[np.ix_(yi,xi)]*(1-fx)[None,:]*(1-fy)[:,None] +
           pixels[np.ix_(yi,xi+1)]*fx[None,:]*(1-fy)[:,None] +
           pixels[np.ix_(yi+1,xi)]*(1-fx)[None,:]*fy[:,None] +
           pixels[np.ix_(yi+1,xi+1)]*fx[None,:]*fy[:,None])
    marine=np.asarray(mask) < 128
    height=np.round(np.maximum(0, raw)).astype(np.int32)
    height[marine]=0
    red=np.uint8(height//256); green=np.uint8(height%256)
    Image.fromarray(np.dstack((red,green,np.asarray(mask))),"RGB").save(OUT/"elevation.png",optimize=True)
    gradient=[(0,(65,88,73)),(120,(75,94,74)),(380,(83,94,69)),(850,(101,99,71)),(1450,(117,107,79)),
              (2300,(126,110,86)),(3400,(139,124,106)),(4800,(170,160,144)),(6400,(207,204,189))]
    rgb=np.dstack([np.interp(height,[x[0] for x in gradient],[x[1][i] for x in gradient]) for i in range(3)])
    dy,dx=np.gradient(raw)
    normals=np.sqrt(1+(dx/205)**2+(dy/205)**2)
    shade=(.63+(-dx*.62-dy*.53)/205)/normals
    mod=np.clip((shade-.54)*.55,-.33,.29)
    rgb*=1+mod[:,:,None]
    np.clip(rgb,0,255,out=rgb)
    coast=np.asarray(mask.filter(ImageFilter.GaussianBlur(3)),dtype=float)/255
    water=np.dstack((10+coast*28,23+coast*37,31+coast*38))
    rgb[marine]=water[marine]
    alpha=np.asarray(waterways,dtype=float)/360
    alpha[marine]=0
    rgb=rgb*(1-alpha[:,:,None])+np.array([71,138,151])*alpha[:,:,None]
    Image.fromarray(rgb.astype("uint8"),"RGB").save(OUT/"relief.jpg",quality=89,optimize=True,progressive=True)
    metadata={"bounds":{"west":WEST,"east":EAST,"south":SOUTH,"north":NORTH},"size":[W,H],"mapzenZoom":Z,
              "coordinateReference":"linear longitude/latitude image; network tiles sampled in Web Mercator",
              "heightEncoding":"red * 256 + green = integer metres above sea level; blue 255 = land",
              "elevationAttribution":"Mapzen/Tilezen Terrain Tiles, SRTM/GMTED/ETOPO1 where applicable",
              "elevationSource":"https://registry.opendata.aws/terrain-tiles/",
              "physicalFeatures":"Natural Earth, 1:50m physical vectors, public domain",
              "featuresSource":"https://www.naturalearthdata.com/about/terms-of-use/"}
    (OUT/"terrain.json").write_text(json.dumps(metadata,indent=2)+"\n")
    print(json.dumps({**metadata,"landMax":int(height.max()),"landPixels":int((~marine).sum())}))
if __name__=="__main__": main()
