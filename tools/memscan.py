import ctypes, ctypes.wintypes as wt, sys, re

k32 = ctypes.WinDLL('kernel32', use_last_error=True)
PROCESS_VM_READ = 0x0010
PROCESS_QUERY_INFORMATION = 0x0400
MEM_COMMIT = 0x1000
MEM_PRIVATE = 0x20000
PAGE_GUARD = 0x100
PAGE_NOACCESS = 0x01

class MBI(ctypes.Structure):
    _fields_ = [
        ('BaseAddress', ctypes.c_void_p),
        ('AllocationBase', ctypes.c_void_p),
        ('AllocationProtect', wt.DWORD),
        ('__alignment1', wt.DWORD),
        ('RegionSize', ctypes.c_size_t),
        ('State', wt.DWORD),
        ('Protect', wt.DWORD),
        ('Type', wt.DWORD),
        ('__alignment2', wt.DWORD),
    ]

def main():
    pid = int(sys.argv[1])
    patterns = [p.encode() for p in sys.argv[2:]]
    h = k32.OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, False, pid)
    if not h:
        print('OpenProcess failed:', ctypes.get_last_error())
        return
    addr = 0
    maxaddr = 0x7fffffffffff
    total = 0
    hits = 0
    while addr < maxaddr:
        mbi = MBI()
        r = k32.VirtualQueryEx(h, ctypes.c_void_p(addr), ctypes.byref(mbi), ctypes.sizeof(mbi))
        if not r:
            break
        base = mbi.BaseAddress or 0
        size = mbi.RegionSize
        if (mbi.State == MEM_COMMIT and mbi.Type == MEM_PRIVATE
                and not (mbi.Protect & PAGE_GUARD) and (mbi.Protect & 0xff) != PAGE_NOACCESS):
            buf = ctypes.create_string_buffer(size)
            read = ctypes.c_size_t(0)
            if k32.ReadProcessMemory(h, ctypes.c_void_p(base), buf, size, ctypes.byref(read)):
                data = buf.raw[:read.value]
                total += len(data)
                for pat in patterns:
                    start = 0
                    while True:
                        i = data.find(pat, start)
                        if i < 0:
                            break
                        hits += 1
                        s = max(0, i - 160); e = min(len(data), i + len(pat) + 260)
                        chunk = data[s:e]
                        txt = re.sub(rb'[^\x20-\x7e]', b'.', chunk).decode('latin1')
                        print(f'HIT {pat!r} pid={pid} addr=0x{base + i:x}')
                        print(txt)
                        print('-' * 80)
                        start = i + len(pat)
                        if hits > 200:
                            print('too many hits, stop')
                            return
        addr = base + size
    print(f'scanned {total/1024/1024:.0f} MB, hits={hits}')

if __name__ == '__main__':
    main()
