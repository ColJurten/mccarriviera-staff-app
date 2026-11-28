#!/usr/bin/env python3
"""Change exactly one signed byte in PDF metadata, keeping all offsets parseable."""
import argparse
import hashlib
import json
import re
from pathlib import Path
from verify import signature
from pypdf import PdfReader


def tamper(path):
    raw, _, _, ranges, _, _ = signature(path)
    # pdf-lib writes literal ASCII metadata; the seal preserves those bytes.
    match = re.search(rb'/Producer\s+(\(|<)', raw)
    assert match, 'No safe signed metadata marker'
    hexadecimal = match[1] == b'<'
    # Change a character nibble after the BOM in Node's UTF-16 hex string.
    offset = match.end() + (7 if hexadecimal else 0)
    assert offset < ranges[1] or ranges[2] <= offset < ranges[2]+ranges[3], 'Mutation must be in signed range'
    mutated = bytearray(raw)
    if hexadecimal:
        assert raw[offset] in b'0123456789ABCDEFabcdef', 'Unsafe hex metadata mutation'
        mutated[offset] = ord('0') if raw[offset] != ord('0') else ord('1')
    else:
        assert 32 <= raw[offset] < 127 and raw[offset] not in b'()\\', 'Unsafe metadata mutation'
        mutated[offset] = ord('X') if raw[offset] != ord('X') else ord('Y')
    assert len(mutated) == len(raw) and sum(a!=b for a,b in zip(raw,mutated)) == 1
    target = path.with_name(path.stem+'.tampered.pdf')
    target.write_bytes(mutated)
    assert len(PdfReader(target, strict=True).pages) == len(PdfReader(path, strict=True).pages)
    report = {'original':path.name,'copy':target.name,'offset':offset,'differentBytes':1,'bytes':len(raw),
        'originalSha256':hashlib.sha256(raw).hexdigest(),'tamperedSha256':hashlib.sha256(mutated).hexdigest()}
    target.with_suffix('.json').write_text(json.dumps(report,indent=2)+'\n')
    return report


if __name__ == '__main__':
    p=argparse.ArgumentParser(); p.add_argument('file',type=Path)
    a=p.parse_args([arg for arg in __import__('sys').argv[1:] if arg!='--'])
    print(json.dumps(tamper(a.file),indent=2))
