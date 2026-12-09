"""Registers Hangul's automation object (HWPFrame.HwpObject) for the current Windows user only (HKCU), so test
tools can drive the installed Hangul (e.g. Hancom Office 2024) without administrator rights. Hancom installers
normally register it machine-wide; some installs leave it out.

    python tools/hangul-com/register-user.py            # register (records what it wrote)
    python tools/hangul-com/register-user.py --remove   # remove exactly what was recorded

The CLSID comes from Hangul's own type library (HwpObject.tlb). The keys written are listed in
%LOCALAPPDATA%/file-preview/hangul-com-user.json, and --remove deletes only those keys.
"""
import ctypes, glob, json, os, sys, winreg
import pythoncom

ROOT = r'Software\Classes'
RECORD = os.path.join(os.environ['LOCALAPPDATA'], 'file-preview', 'hangul-com-user.json')


def find_bin():
    for base in (r'C:\Program Files (x86)\HNC', r'C:\Program Files\HNC'):
        for exe in sorted(glob.glob(os.path.join(base, '**', 'Bin', 'Hwp.exe'), recursive=True), reverse=True):
            if os.path.exists(os.path.join(os.path.dirname(exe), 'HwpObject.tlb')):
                return os.path.dirname(exe)
    raise SystemExit('Hangul (Hwp.exe with HwpObject.tlb) not found')


def set_key(path, value=None, name=''):
    with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, path, 0, winreg.KEY_WRITE) as k:
        if value is not None:
            winreg.SetValueEx(k, name, 0, winreg.REG_SZ, value)


def delete_tree(path):
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, path, 0, winreg.KEY_ALL_ACCESS) as k:
            while True:
                try:
                    sub = winreg.EnumKey(k, 0)
                except OSError:
                    break
                delete_tree(path + '\\' + sub)
        winreg.DeleteKey(winreg.HKEY_CURRENT_USER, path)
    except FileNotFoundError:
        pass


def register_tlb(tlb, keys):
    lib = pythoncom.LoadTypeLib(tlb)
    libid, _, _, major, minor, *_ = lib.GetLibAttr()
    ptl = ctypes.c_void_p()
    if ctypes.windll.oleaut32.LoadTypeLibEx(ctypes.c_wchar_p(tlb), 0, ctypes.byref(ptl)) == 0:
        hr = ctypes.windll.oleaut32.RegisterTypeLibForUser(ptl, ctypes.c_wchar_p(tlb), None)
        print(os.path.basename(tlb), 'registered for this user' if hr == 0 else f'RegisterTypeLibForUser failed: {hr:#x}')
    # Hangul is a 32-bit server: RegisterTypeLibForUser writes only the win32 path, and a 64-bit client (64-bit
    # Python) cannot then marshal calls. The same .tlb serves both, so add the win64 path too (recorded and
    # removed with the rest).
    win64 = '\\'.join([ROOT, 'TypeLib', str(libid), f'{major}.{minor}', '0', 'win64'])
    set_key(win64, tlb)
    keys.append(win64)
    return [str(libid), major, minor]


def register():
    bin_dir = find_bin()
    tlb = os.path.join(bin_dir, 'HwpObject.tlb')
    lib = pythoncom.LoadTypeLib(tlb)
    libid, _, _, major, minor, *_ = lib.GetLibAttr()
    clsid = None
    for i in range(lib.GetTypeInfoCount()):
        if lib.GetTypeInfo(i).GetTypeAttr().typekind == pythoncom.TKIND_COCLASS and lib.GetDocumentation(i)[0] == 'HwpObject':
            clsid = str(lib.GetTypeInfo(i).GetTypeAttr().iid)
    if not clsid:
        raise SystemExit('HwpObject coclass not found in ' + tlb)
    exe = os.path.join(bin_dir, 'Hwp.exe')
    keys = [
        f'{ROOT}\\HWPFrame.HwpObject',
        f'{ROOT}\\HWPFrame.HwpObject.1',
        f'{ROOT}\\CLSID\\{clsid}',
    ]
    set_key(keys[0], 'HwpObject')
    set_key(keys[0] + '\\CLSID', clsid)
    set_key(keys[0] + '\\CurVer', 'HWPFrame.HwpObject.1')
    set_key(keys[1], 'HwpObject')
    set_key(keys[1] + '\\CLSID', clsid)
    set_key(keys[2], 'HwpObject')
    set_key(keys[2] + '\\ProgID', 'HWPFrame.HwpObject.1')
    set_key(keys[2] + '\\VersionIndependentProgID', 'HWPFrame.HwpObject')
    set_key(keys[2] + '\\LocalServer32', f'"{exe}" -Automation')
    set_key(keys[2] + '\\TypeLib', str(libid))
    # The type libraries, for this user only (oleaut32 RegisterTypeLibForUser): HwpObject.tlb describes the
    # object itself, HwpAutomation.tlb the sub-objects it hands out (HAction, HParameterSet, ...); without the
    # second, every call on a sub-object fails with "library not registered".
    typelibs = [register_tlb(os.path.join(bin_dir, f), keys) for f in ('HwpObject.tlb', 'HwpAutomation.tlb')]
    os.makedirs(os.path.dirname(RECORD), exist_ok=True)
    json.dump({'keys': keys, 'typelibs': typelibs, 'tlb': tlb}, open(RECORD, 'w'), indent=2)
    print('registered', clsid, '->', exe)
    print('record:', RECORD)


def remove():
    if not os.path.exists(RECORD):
        raise SystemExit('nothing recorded')
    rec = json.load(open(RECORD))
    for k in rec['keys']:
        delete_tree(k)
    import uuid
    for libid, major, minor in rec.get('typelibs') or [[rec['libid'], *rec['version']]]:
        try:
            guid = (ctypes.c_byte * 16).from_buffer_copy(uuid.UUID(libid).bytes_le)
            ctypes.windll.oleaut32.UnRegisterTypeLibForUser(ctypes.byref(guid), major, minor, 0, 1)
        except Exception as e:
            print('type library:', e)
    os.remove(RECORD)
    print('removed', len(rec['keys']), 'keys and the per-user type libraries')


if __name__ == '__main__':
    remove() if '--remove' in sys.argv else register()
