import ctypes, ctypes.wintypes as wt, sys

k32 = ctypes.WinDLL('kernel32', use_last_error=True)
PROCESS_VM_READ = 0x0010
PROCESS_QUERY_INFORMATION = 0x0400
MEM_COMMIT = 0x1000
MEM_PRIVATE = 0x20000
PAGE_GUARD = 0x100
PAGE_NOACCESS = 0x01

class MBI(ctypes.Structure):
    _fields_ = [
        ('BaseAddress', ctypes.c_void_p), ('AllocationBase', ctypes.c_void_p),
        ('AllocationProtect', wt.DWORD), ('__alignment1', wt.DWORD),
        ('RegionSize', ctypes.c_size_t), ('State', wt.DWORD), ('Protect', wt.DWORD),
        ('Type', wt.DWORD), ('__alignment2', wt.DWORD),
    ]

def varint(b, i):
    v = 0; s = 0
    while i < len(b):
        c = b[i]; v |= (c & 0x7f) << s; i += 1
        if not (c & 0x80):
            return v, i
        s += 7
        if s > 35:
            break
    return None, i

def main():
    pid = int(sys.argv[1])
    keys = sys.argv[2:]
    h = k32.OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, False, pid)
    if not h:
        print('OpenProcess failed', ctypes.get_last_error()); return
    addr = 0
    hits = 0
    while addr < 0x7fffffffffff:
        mbi = MBI()
        if not k32.VirtualQueryEx(h, ctypes.c_void_p(addr), ctypes.byref(mbi), ctypes.sizeof(mbi)):
            break
        base = mbi.BaseAddress or 0
        size = mbi.RegionSize
        if (mbi.State == MEM_COMMIT and mbi.Type == MEM_PRIVATE
                and not (mbi.Protect & PAGE_GUARD) and (mbi.Protect & 0xff) != PAGE_NOACCESS):
            buf = ctypes.create_string_buffer(size)
            read = ctypes.c_size_t(0)
            if k32.ReadProcessMemory(h, ctypes.c_void_p(base), buf, size, ctypes.byref(read)):
                data = buf.raw[:read.value]
                for key in keys:
                    kb = key.encode()
                    pat = bytes([len(kb)]) + kb
                    start = 0
                    while True:
                        i = data.find(pat, start)
                        if i < 0:
                            break
                        j = i + len(pat)
                        vlen, j2 = varint(data, j)
                        if vlen is not None and 0 <= vlen <= 4096 and j2 + vlen <= len(data):
                            val = data[j2:j2 + vlen]
                            printable = sum(1 for c in val if 32 <= c < 127 or c >= 0x80) / max(1, len(val))
                            if printable > 0.85 and vlen > 0:
                                hits += 1
                                print(f'HIT key={key!r} addr=0x{base+i:x} vlen={vlen}')
                                print('  raw:', val[:400])
                                # following record preview
                                n = min(len(data), j2 + vlen + 80)
                                print('  next:', data[j2+vlen:n])
                                print('-' * 70)
                        start = i + 1
        addr = base + size
    print('hits', hits)

if __name__ == '__main__':
    main()
