#!/usr/bin/env python3
"""Raster comparison of EVERY stamped page against the saved preview (MuPDF, 72 dpi)."""
import argparse
import hashlib
import json
from pathlib import Path
import pymupdf
from PIL import Image, ImageChops


def verify(out):
    pymupdf.TOOLS.mupdf_warnings(reset=True)
    manifest=json.loads((out/'geometry.json').read_text())
    assert hashlib.sha256((out/'preview.pdf').read_bytes()).hexdigest()==manifest['previewSha256']
    preview=pymupdf.open(out/'preview.pdf')
    stamped=pymupdf.open(out/'stamped.pdf')
    assert len(stamped)==len(preview)+1
    differences=[]
    for i,box in enumerate(manifest['pages']):
        before=Image.frombytes('RGB', ((pix:=preview[i].get_pixmap()).width, pix.height), pix.samples)
        after=Image.frombytes('RGB', ((pix:=stamped[i].get_pixmap()).width, pix.height), pix.samples)
        r=box['departure'];h=box['height']
        bounds=(int(r['x'])-2,int(h-r['y']-r['height'])-2,int(r['x']+r['width'])+3,int(h-r['y'])+3)
        diff=ImageChops.difference(before,after)
        assert diff.crop(bounds).getbbox(), f'No drawing on page {i+1}'
        diff.paste((0,0,0),bounds)
        assert not diff.getbbox(), f'Changed content outside departure box, page {i+1}'
        ret=box['return'];rb=(int(ret['x']),int(h-ret['y']-ret['height']),int(ret['x']+ret['width']),int(h-ret['y']))
        assert before.crop(rb).tobytes()==after.crop(rb).tobytes(), 'Return box changed'
        differences.append(hashlib.sha256(after.crop(bounds).tobytes()).hexdigest())
    assert len(set(differences))==1, 'Departure drawing differs across pages'
    text=stamped[-1].get_text()
    evidence=json.loads((out/'stamp.json').read_text())
    for key in ('previewSha256','drawingSha256','snapshotSha256'):
        assert evidence[key] in text.replace('\n',''), f'Certificate missing {key}'
    stamped[-1].get_pixmap()  # Load and draw the embedded font, not only its ToUnicode map.
    warnings = pymupdf.TOOLS.mupdf_warnings(reset=True)
    assert not warnings, f'Rasterisation warnings (possible font fallback): {warnings}'
    result={'contractPages':len(preview),'certificatePages':1,'allDepartureCropsIdentical':True,'allReturnCropsUnchanged':True,'allOtherPixelsUnchanged':True,'dpi':72}
    (out/'stamp.verify.json').write_text(json.dumps(result,indent=2)+'\n')
    preview[0].get_pixmap().save(out/'page-1-preview.png')
    stamped[0].get_pixmap().save(out/'page-1-stamped.png')
    return result


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('directory',type=Path)
    a=p.parse_args([arg for arg in __import__('sys').argv[1:] if arg!='--'])
    print(json.dumps(verify(a.directory),indent=2))
