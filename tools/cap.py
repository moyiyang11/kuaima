import json, time, os
from mitmproxy import http

LOG = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'docs', 'capture.jsonl')

def _write(rec):
    with open(LOG, 'a', encoding='utf-8') as f:
        f.write(json.dumps(rec, ensure_ascii=False) + '\n')

def request(flow: http.HTTPFlow):
    host = flow.request.pretty_host
    if 'kmrijie' not in host and 'weixin' not in host and 'qq.com' not in host:
        return
    try:
        body = flow.request.get_text(strict=False)[:3000]
    except Exception:
        body = ''
    rec = {
        't': time.strftime('%H:%M:%S'),
        'kind': 'req',
        'host': host,
        'method': flow.request.method,
        'path': flow.request.path,
        'headers': dict(flow.request.headers),
        'body': body,
    }
    _write(rec)

def response(flow: http.HTTPFlow):
    host = flow.request.pretty_host
    if 'kmrijie' not in host:
        return
    try:
        body = flow.response.get_text(strict=False)[:3000]
    except Exception:
        body = ''
    rec = {
        't': time.strftime('%H:%M:%S'),
        'kind': 'resp',
        'host': host,
        'path': flow.request.path,
        'status': flow.response.status_code,
        'headers': dict(flow.response.headers),
        'body': body,
    }
    _write(rec)
