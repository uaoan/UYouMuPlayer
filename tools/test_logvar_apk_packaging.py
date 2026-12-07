#!/usr/bin/env python3
"""Verify the actual supplied binaries, offline build audit, and simulated final APK checks."""
from pathlib import Path
from tempfile import TemporaryDirectory
import zipfile, subprocess, sys
from prepare_logvar_android import ABIS, SOURCE, verify_apk, verify_source, elf

def make_apk(apk, omit=None, mutate=None, swap=False):
    with zipfile.ZipFile(apk,'w') as z:
        for abi in ABIS:
            name=f'lib/{abi}/liblogvar_node.so'
            if name==omit:continue
            src_abi=next(a for a in ABIS if a!=abi) if swap else abi
            z.writestr(name,(SOURCE/src_abi/'liblogvar_node.so').read_bytes()+(b'changed' if name==mutate else b''))

def expect_fail(fn):
    try:fn()
    except (ValueError, FileNotFoundError):return
    raise AssertionError('incomplete or altered launcher was accepted')

with TemporaryDirectory() as td:
    root=Path(td); apk=root/'complete.apk'; bad=root/'bad.apk'
    subprocess.run([sys.executable,str(Path(__file__).with_name('prepare_logvar_android.py'))],check=True)
    make_apk(apk);verify_apk(apk)
    for abi in ABIS:
        member=f'lib/{abi}/liblogvar_node.so'
        assert elf((SOURCE/abi/'liblogvar_node.so').read_bytes(),abi)=='pie'
        make_apk(bad,omit=member);expect_fail(lambda:verify_apk(bad))
        make_apk(bad,mutate=member);expect_fail(lambda:verify_apk(bad))
    make_apk(bad,swap=True);expect_fail(lambda:verify_apk(bad))
    expect_fail(lambda:verify_source(root))
    print('Actual supplied ARM launchers: offline source validation, simulated APK validation, missing/modified/swapped binary rejection PASS')
