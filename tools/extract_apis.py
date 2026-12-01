import os, re, json, io

ROOT = os.path.join(os.path.dirname(__file__), '..', 'unpacked', 'app')
OUT = os.path.join(os.path.dirname(__file__), '..', 'docs')

url_re = re.compile(r'url\s*:\s*"([^"]+)"')
export_re = re.compile(r'exports\.([A-Za-z0-9_$]+)\s*=\s*(?:function|\()')
method_re = re.compile(r'method\s*:\s*"([a-zA-Z]+)"')

records = {}

for dirpath, dirnames, filenames in os.walk(ROOT):
    # skip static assets / plugin bundles that are not app code
    for fn in filenames:
        if not fn.endswith('.js'):
            continue
        p = os.path.join(dirpath, fn)
        try:
            with io.open(p, 'r', encoding='utf-8', errors='ignore') as f:
                data = f.read()
        except Exception:
            continue
        for m in url_re.finditer(data):
            url = m.group(1)
            if not url.startswith('/'):
                continue
            # 过滤页面路由（navigateTo/redirectTo 的 url），只保留接口
            if url == '/' or '/pages/' in url:
                continue
            if re.match(r'^/[A-Za-z0-9]+Package/', url):
                continue
            start = m.start()
            ctx = data[max(0, start - 400):start]
            exp = export_re.findall(ctx)
            name = exp[-1] if exp else ''
            near = data[max(0, start - 60):min(len(data), start + 320)]
            mm = method_re.search(near)
            method = (mm.group(1).upper() if mm else 'POST')
            key = (url, method)
            if key not in records:
                records[key] = {'url': url, 'method': method, 'names': set(), 'files': set()}
            if name:
                records[key]['names'].add(name)
            records[key]['files'].add(os.path.relpath(p, ROOT).replace('\\', '/'))

items = []
for (url, method), r in records.items():
    items.append({
        'url': url,
        'method': method,
        'names': sorted(r['names']),
        'files': sorted(r['files']),
    })
items.sort(key=lambda x: (x['url'], x['method']))

os.makedirs(OUT, exist_ok=True)
with io.open(os.path.join(OUT, 'apis.json'), 'w', encoding='utf-8') as f:
    json.dump(items, f, ensure_ascii=False, indent=2)

with io.open(os.path.join(OUT, 'apis.md'), 'w', encoding='utf-8') as f:
    f.write(f'# 接口清单（自动提取，共 {len(items)} 条）\n\n')
    f.write('| # | Method | Path | 函数名 | 定义文件 |\n|---|---|---|---|---|\n')
    for i, it in enumerate(items, 1):
        f.write(f"| {i} | {it['method']} | `{it['url']}` | {', '.join(it['names'])[:80]} | {', '.join(it['files'])[:80]} |\n")

print('total', len(items))
by_gw = {}
for it in items:
    parts = it['url'].split('/')
    gw = parts[2] if len(parts) > 2 and parts[1] == 'gateway' else 'root'
    by_gw[gw] = by_gw.get(gw, 0) + 1
for k, v in sorted(by_gw.items(), key=lambda x: -x[1]):
    print(f'{k}: {v}')
