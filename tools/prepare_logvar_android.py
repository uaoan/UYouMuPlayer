#!/usr/bin/env python3
"""Offline integrity audit of the supplied Android Node launchers and final APK.
The actual libnode.so is downloaded by the app, not at APK build time.
"""
import argparse
import hashlib
import struct
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ABIS = {'arm64-v8a': (2, 183, b'/system/bin/linker64'), 'armeabi-v7a': (1, 40, b'/system/bin/linker')}
SOURCE = ROOT / 'androidApp/src/main/jniLibs'
HASHES = {
    'arm64-v8a': 'feff0fdc92be54355b9696e100171e136ed510ef04070a23853fae040b75060c',
    'armeabi-v7a': 'c920e9839e42a417f2a9a9073c0bf52c8899764cdf519cd7c623522f36d85d22',
}

def elf(data, abi):
    cls, machine, linker = ABIS[abi]
    if len(data) < 64 or data[:6] != b'\x7fELF' + bytes([cls, 1]):
        return None
    if struct.unpack_from('<HH', data, 16) != (3, machine):
        return None
    if cls == 2:
        phoff = struct.unpack_from('<Q', data, 32)[0]
        entsize, num = struct.unpack_from('<HH', data, 54)
        offset_field, size_field, fmt = 8, 32, '<Q'
    else:
        phoff = struct.unpack_from('<I', data, 28)[0]
        entsize, num = struct.unpack_from('<HH', data, 42)
        offset_field, size_field, fmt = 4, 16, '<I'
    if entsize < (56 if cls == 2 else 32) or phoff + entsize * num > len(data):
        return None
    for i in range(num):
        off = phoff + i * entsize
        if struct.unpack_from('<I', data, off)[0] == 3:
            start = struct.unpack_from(fmt, data, off + offset_field)[0]
            size = struct.unpack_from(fmt, data, off + size_field)[0]
            return 'pie' if data[start:start + size].rstrip(b'\0') == linker else None
    return 'library'

def verify_binary(data, abi):
    if elf(data, abi) != 'pie' or hashlib.sha256(data).hexdigest() != HASHES[abi]:
        raise ValueError(f'Invalid or altered supplied Android Node launcher: {abi}')

def verify_source(source):
    for abi in ABIS:
        verify_binary((source / abi / 'liblogvar_node.so').read_bytes(), abi)
    print('Bundled Android Node launchers verification PASS (offline)', flush=True)

def verify_apk(apk, source=SOURCE):
    verify_source(source)
    with zipfile.ZipFile(apk) as z:
        for abi in ABIS:
            member = f'lib/{abi}/liblogvar_node.so'
            if z.namelist().count(member) != 1:
                raise ValueError(f'APK missing or duplicates Node launcher: {abi}')
            verify_binary(z.read(member), abi)
    print('APK Node verification PASS:', apk, flush=True)

if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--source', type=Path, default=SOURCE)
    p.add_argument('--verify-apk', type=Path)
    a = p.parse_args()
    if a.verify_apk:
        verify_apk(a.verify_apk, a.source)
    else:
        verify_source(a.source)
