import sys, io

path = sys.argv[1]
terms = sys.argv[2:]
win = int(sys.argv[2].split('=')[1]) if False else 300
if terms and terms[0].startswith('--win='):
    win = int(terms[0][6:])
    terms = terms[1:]
with io.open(path, 'r', encoding='utf-8', errors='ignore') as f:
    data = f.read()
print(f'file={path} size={len(data)}')
for term in terms:
    start = 0
    n = 0
    print(f'\n===== {term} =====')
    while True:
        i = data.find(term, start)
        if i < 0:
            break
        n += 1
        if n > 6:
            print('... more occurrences omitted')
            break
        s = max(0, i - win)
        e = min(len(data), i + len(term) + win)
        print(f'--- occ#{n} at {i} ---')
        print(data[s:e].replace('\n', '\\n'))
        start = i + len(term)
