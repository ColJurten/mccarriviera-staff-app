#!/usr/bin/env python3
"""Independent OpenSSL CMS/RFC3161 verification; self-signed identity is NOT trust."""
import argparse
import hashlib
import json
import subprocess
import tempfile
from pathlib import Path

from asn1crypto import cms, pem, tsp  # registers RFC3161 and ESS attribute types
from pypdf import PdfReader


def signature(path):
    raw = path.read_bytes()
    reader = PdfReader(path, strict=True)
    fields = reader.trailer['/Root']['/AcroForm']['/Fields']
    signatures = []
    def visit(field):
        f = field.get_object()
        if '/Kids' in f:
            for child in f['/Kids']:
                visit(child)
        if '/V' in f and f.get('/FT') == '/Sig':
            signatures.append(f['/V'].get_object())
    for f in fields:
        visit(f)
    assert len(signatures) == 1, 'Exactly one seal required'
    sig = signatures[0]
    ranges = list(sig['/ByteRange'])
    assert len(ranges) == 4 and ranges[0] == 0 and ranges[1] > 0 and ranges[2] > ranges[1]
    assert ranges[2]+ranges[3] == len(raw), 'Seal must cover entire final file'
    assert raw[ranges[1]:ranges[1]+1] == b'<' and raw[ranges[2]-1:ranges[2]] == b'>'
    covered = raw[:ranges[1]] + raw[ranges[2]:]
    info = cms.ContentInfo.load(bytes(sig['/Contents']))
    return raw, reader, sig, ranges, covered, info


def run(args):
    return subprocess.run(['openssl', *args], capture_output=True, timeout=30).returncode == 0


def verify(path, root=None, expect_tampered=False, stamped=None):
    raw, reader, sig, ranges, covered, info = signature(path)
    assert str(sig['/SubFilter']) == '/ETSI.CAdES.detached', 'Not PAdES'
    sd = info['content']
    si = sd['signer_infos'][0]
    bindings = [a['values'][0] for a in si['signed_attrs'] if a['type'].native == 'signing_certificate_v2']
    assert len(bindings) == 1, 'Missing PAdES certificate binding'
    cert_id = bindings[0]['certs'][0]
    signer_cert = next(c.chosen for c in sd['certificates'] if c.chosen.serial_number == si['sid'].chosen['serial_number'].native)
    assert hashlib.new(cert_id['hash_algorithm']['algorithm'].native, signer_cert.dump()).digest() == cert_id['cert_hash'].native, 'PAdES certificate hash mismatch'
    assert signer_cert.issuer == signer_cert.subject, 'Expected synthetic self-signed signer'
    tokens = [a['values'][0] for a in si['unsigned_attrs'] if a['type'].native == 'signature_time_stamp_token']
    assert len(tokens) == 1, 'Missing signature timestamp (no fallback allowed)'
    token = tokens[0]
    tsd = token['content']
    tst = tsd['encap_content_info']['content'].parsed
    imprint = tst['message_imprint']
    assert hashlib.new(imprint['hash_algorithm']['algorithm'].native, si['signature'].native).digest() == imprint['hashed_message'].native, 'Timestamp imprint mismatch'
    with tempfile.TemporaryDirectory(prefix='us009-verify-') as temp:
        work = Path(temp)
        (work/'seal.der').write_bytes(info.dump())
        (work/'covered.bin').write_bytes(covered)
        (work/'timestamp.der').write_bytes(token.dump())
        (work/'signature.bin').write_bytes(si['signature'].native)
        (work/'chain.pem').write_bytes(b''.join(pem.armor('CERTIFICATE',c.chosen.dump()) for c in tsd['certificates']))
        integrity = run(['cms','-verify','-binary','-inform','DER','-in',str(work/'seal.der'),'-content',str(work/'covered.bin'),'-noverify','-out','/dev/null'])
        timestamp_signature = run(['cms','-verify','-binary','-inform','DER','-in',str(work/'timestamp.der'),'-noverify','-out','/dev/null'])
        assert timestamp_signature, 'Invalid timestamp CMS signature'
        chain = None
        if root:
            chain = run(['ts','-verify','-token_in','-in',str(work/'timestamp.der'),'-data',str(work/'signature.bin'),'-CAfile',str(root),'-untrusted',str(work/'chain.pem')])
            assert chain, 'Timestamp trust-chain verification failed against selected root'
    assert integrity != expect_tampered, 'Unexpected document integrity result'
    if stamped:
        import pymupdf
        with pymupdf.open(stamped) as before, pymupdf.open(path) as after:
            assert len(before) == len(after), 'Sealing changed page count'
            for a,b in zip(before,after):
                ap,bp = a.get_pixmap(),b.get_pixmap()
                assert (ap.width,ap.height,ap.samples) == (bp.width,bp.height,bp.samples), 'Sealing changed visible content'
    result = {'file':path.name,'sha256':hashlib.sha256(raw).hexdigest(),'pages':len(reader.pages),
        'byteRange':ranges,'coversWholeFile':True,'padesCertificateBinding':True,'documentIntegrity':integrity,
        'timestampSignature':timestamp_signature,'timestampImprint':True,'timestampChain':chain,
        'timestampTime':tst['gen_time'].native.isoformat(),
        'timestampPolicy':tst['policy'].dotted,'signerIdentityTrust':'Self-signed synthetic certificate; NOT system/Adobe trusted',
        'tsaTrust':'Explicit supplied root only; Adobe trust not tested' if root else 'Chain NOT checked (supply --tsa-root)',
        'expectedTampered':expect_tampered,'sealedPixelsMatchStamped':True if stamped else None}
    path.with_suffix('.verify.json').write_text(json.dumps(result,indent=2)+'\n')
    return result


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('file',type=Path)
    p.add_argument('--tsa-root',type=Path)
    p.add_argument('--expect-tampered',action='store_true')
    p.add_argument('--stamped',type=Path)
    a = p.parse_args([arg for arg in __import__('sys').argv[1:] if arg != '--'])
    print(json.dumps(verify(a.file,a.tsa_root,a.expect_tampered,a.stamped),indent=2))
