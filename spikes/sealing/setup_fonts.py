#!/usr/bin/env python3
"""Install the exact public fonts used for the spike into an external user directory."""
import hashlib
import io
import zipfile
from urllib.request import urlopen
from fixtures import FONT_DIR


def download(url, expected):
    with urlopen(url, timeout=60) as response:
        data = response.read()
    assert hashlib.sha256(data).hexdigest() == expected, 'Font download digest mismatch'
    return data


FONT_DIR.mkdir(parents=True, exist_ok=True)
archive = download('https://github.com/rsms/inter/releases/download/v4.0/Inter-4.0.zip',
                   'ff970a5d4561a04f102a7cb781adbd6ac4e9b6c460914c7a101f15acb7f7d1a4')
with zipfile.ZipFile(io.BytesIO(archive)) as fonts:
    for name in ('Inter-Regular.otf', 'Inter-SemiBold.otf'):
        (FONT_DIR / name).write_bytes(fonts.read('extras/otf/' + name))
(FONT_DIR / 'Lora.ttf').write_bytes(download(
    'https://raw.githubusercontent.com/google/fonts/5026800714d07231937d92eb4cceabf06e05d74e/ofl/lora/Lora%5Bwght%5D.ttf',
    '822a6621ccbe8d97d20ac88c1c41f5615c9c2c202eaa75f272cd452aac6475a7'))
print('Pinned Inter 4.0 and Lora fonts installed outside the checkout.')
