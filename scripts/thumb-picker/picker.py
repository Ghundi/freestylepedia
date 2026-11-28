#!/usr/bin/env python3
"""Maintainer tool: choose each trick thumbnail frame by frame from downloaded copies of the videos.

    python scripts/thumb-picker/picker.py download           download every video in src/data/tricks.json
    python scripts/thumb-picker/picker.py download -- ID ..  download only these (the -- lets an id start with -)
    python scripts/thumb-picker/picker.py download --max-height 720    smaller files (about half)
    python scripts/thumb-picker/picker.py                    open the picker on http://127.0.0.1:5180

In the picker, step to the frame you want and press Enter. The frame on screen is centre-cropped to 16:9 and
written as public/thumbs/<id>-960.webp and <id>-480.webp, the id is added to src/data/localThumbs.json when it is
new, and the frame's time is kept in picks.json next to this script.

Videos are stored picture-only, at most 1080p, in videos/ next to this script (git ignores that folder).
Needs ffmpeg and ffprobe on the PATH, and yt-dlp to download:  python -m pip install yt-dlp
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import traceback
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
TRICKS = ROOT / 'src' / 'data' / 'tricks.json'
LOCAL_THUMBS = ROOT / 'src' / 'data' / 'localThumbs.json'
THUMBS = ROOT / 'public' / 'thumbs'
VIDEOS = HERE / 'videos'
PICKS = HERE / 'picks.json'

WIDTHS = (960, 480)  # 16:9, the same widths as LOCAL_THUMB_WIDTHS in src/scripts/trickMedia.ts
WEBP_QUALITY = '80'
VIDEO_TYPES = {'.mp4': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska'}
ID = r'[\w-]{11}'
MAX_HEIGHT = 1080


def video_format(max_height: int) -> str:
    # H.264 first so any browser plays it; picture only (no sound needed)
    h = f'[height<={max_height}]'
    return f'bv*[vcodec^=avc1]{h}/bv*{h}/b{h}/b'
PNG_SIGNATURE = b'\x89PNG\r\n\x1a\n'

lock = threading.Lock()


class NotFound(Exception):
    pass


def read_json(path: Path, default):
    try:
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    except FileNotFoundError:
        return default


def write_json(path: Path, data, sort_keys: bool = False) -> None:
    # keep the file's own line endings (a Windows checkout may have CRLF)
    newline = '\r\n' if path.exists() and b'\r\n' in path.read_bytes()[:256] else '\n'
    tmp = path.with_name(path.name + '.tmp')
    with open(tmp, 'w', encoding='utf-8', newline=newline) as f:
        f.write(json.dumps(data, indent=2, ensure_ascii=False, sort_keys=sort_keys) + '\n')
    os.replace(tmp, path)


def videos() -> dict[str, dict]:
    """Every YouTube id in tricks.json, in order, with the tricks using it and whether it is a trick's first video
    (the one on the cards)."""
    out: dict[str, dict] = {}
    for trick in read_json(TRICKS, []):
        title = (trick.get('title') or [trick.get('trickID', '?')])[0]
        for i, vid in enumerate(trick.get('videoID', [])):
            if not re.fullmatch(ID, vid):
                continue  # placeholders such as "TMP"
            entry = out.setdefault(vid, {'tricks': [], 'main': False})
            entry['tricks'].append(title)
            entry['main'] = entry['main'] or i == 0
    return out


def video_file(vid: str) -> Path | None:
    for ext in VIDEO_TYPES:
        path = VIDEOS / f'{vid}{ext}'
        if path.exists():
            return path
    return None


def video_list() -> list[dict]:
    local = set(read_json(LOCAL_THUMBS, []))
    picks = read_json(PICKS, {})
    return [{'id': vid, **info, 'downloaded': video_file(vid) is not None, 'local': vid in local,
             'pick': picks.get(vid)} for vid, info in videos().items()]


def has_ytdlp() -> bool:
    return importlib.util.find_spec('yt_dlp') is not None


def download_one(vid: str, capture: bool = False, max_height: int = MAX_HEIGHT) -> tuple[bool, str]:
    VIDEOS.mkdir(exist_ok=True)
    cmd = [sys.executable, '-m', 'yt_dlp', '--no-playlist', '-f', video_format(max_height),
           '-o', str(VIDEOS / '%(id)s.%(ext)s'), f'https://www.youtube.com/watch?v={vid}']
    if capture:
        r = subprocess.run(cmd + ['--quiet', '--no-warnings'], capture_output=True, text=True,
                           encoding='utf-8', errors='replace')
        message = r.stderr.strip()[-800:]
    else:
        r = subprocess.run(cmd)
        message = ''
    return r.returncode == 0 and video_file(vid) is not None, message


def ratio(value: str | None) -> float:
    try:
        num, den = (value or '0/0').split('/')
        return float(num) / float(den) if float(den) else 0.0
    except ValueError:
        return 0.0


def probe(path: Path) -> dict:
    r = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0',
                        '-show_entries', 'stream=avg_frame_rate,r_frame_rate,width,height:format=duration',
                        '-of', 'json', str(path)], capture_output=True, text=True, check=True)
    data = json.loads(r.stdout)
    stream = data['streams'][0]
    fps = ratio(stream.get('avg_frame_rate')) or ratio(stream.get('r_frame_rate')) or 30.0
    return {'fps': fps, 'width': stream.get('width'), 'height': stream.get('height'),
            'duration': float(data.get('format', {}).get('duration') or 0)}


def save_thumb(vid: str, png: bytes, time: float, frame: int) -> None:
    """Centre-crops the frame to 16:9 and writes every width as WebP, then records the pick."""
    THUMBS.mkdir(parents=True, exist_ok=True)
    labels = ''.join(f'[s{w}]' for w in WIDTHS)
    graph = (f"[0:v]crop=w='min(iw,ih*16/9)':h='min(ih,iw*9/16)',split={len(WIDTHS)}{labels}"
             + ''.join(f';[s{w}]scale={w}:{w * 9 // 16}:flags=lanczos,format=yuv420p[o{w}]' for w in WIDTHS))
    tmp = {w: THUMBS / f'.{vid}-{w}.tmp.webp' for w in WIDTHS}
    cmd = ['ffmpeg', '-v', 'error', '-y', '-f', 'png_pipe', '-i', 'pipe:0', '-filter_complex', graph]
    for w in WIDTHS:
        cmd += ['-map', f'[o{w}]', '-frames:v', '1', '-c:v', 'libwebp', '-quality', WEBP_QUALITY,
                '-compression_level', '6', str(tmp[w])]
    with lock:
        try:
            r = subprocess.run(cmd, input=png, capture_output=True)
            if r.returncode:
                raise RuntimeError(r.stderr.decode(errors='replace').strip() or 'ffmpeg failed')
            for w in WIDTHS:
                os.replace(tmp[w], THUMBS / f'{vid}-{w}.webp')
        finally:
            for path in tmp.values():
                path.unlink(missing_ok=True)
        local = read_json(LOCAL_THUMBS, [])
        if vid not in local:
            local.append(vid)
            write_json(LOCAL_THUMBS, local)
        picks = read_json(PICKS, {})
        picks[vid] = {'time': round(time, 5), 'frame': frame}
        write_json(PICKS, picks, sort_keys=True)


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, format, *args):  # noqa: A002 - quiet; failures are printed where they happen
        pass

    def handle(self):
        try:
            super().handle()
        except ConnectionError:
            pass  # the browser closed a kept-alive connection or dropped a video range request

    def do_GET(self):
        self.route('GET')

    def do_POST(self):
        self.route('POST')

    def known(self, vid: str) -> str:
        if vid not in videos():
            raise NotFound(f'{vid} is not in tricks.json')
        return vid

    def known_file(self, vid: str) -> Path:
        path = video_file(self.known(vid))
        if not path:
            raise NotFound(f'{vid} is not downloaded')
        return path

    def route(self, method: str) -> None:
        url = urlparse(self.path)
        path = url.path
        body = self.rfile.read(int(self.headers.get('Content-Length') or 0)) if method == 'POST' else b''
        try:
            if method == 'GET':
                if path in ('/', '/index.html'):
                    return self.send_file(HERE / 'index.html', 'text/html; charset=utf-8')
                if path == '/api/videos':
                    return self.send_json(video_list())
                if m := re.fullmatch(f'/api/probe/({ID})', path):
                    return self.send_json(probe(self.known_file(m[1])))
                if m := re.fullmatch(f'/video/({ID})', path):
                    file = self.known_file(m[1])
                    return self.send_file(file, VIDEO_TYPES[file.suffix])
                if m := re.fullmatch(f'/thumbs/({ID})-(\\d+)\\.webp', path):
                    file = THUMBS / f'{self.known(m[1])}-{m[2]}.webp'
                    if not file.exists():
                        raise NotFound(file.name)
                    return self.send_file(file, 'image/webp')
            else:
                if m := re.fullmatch(f'/api/save/({ID})', path):
                    vid = self.known(m[1])
                    query = parse_qs(url.query)
                    if not body.startswith(PNG_SIGNATURE):
                        return self.send_json({'error': 'expected a PNG frame'}, 400)
                    save_thumb(vid, body, float(query['t'][0]), int(query['frame'][0]))
                    print(f'saved {vid} at {float(query["t"][0]):.3f}s (frame {query["frame"][0]})', flush=True)
                    return self.send_json({'ok': True})
                if m := re.fullmatch(f'/api/download/({ID})', path):
                    vid = self.known(m[1])
                    if not has_ytdlp():
                        return self.send_json({'error': 'yt-dlp is missing: python -m pip install yt-dlp'}, 500)
                    print(f'downloading {vid} ...', flush=True)
                    ok, message = download_one(vid, capture=True)
                    print(f'{vid}: {"done" if ok else "failed"}', flush=True)
                    return self.send_json({'ok': True} if ok else {'error': message or 'download failed'},
                                          200 if ok else 502)
            self.send_json({'error': 'not found'}, 404)
        except NotFound as e:
            self.send_json({'error': str(e)}, 404)
        except ConnectionError:
            pass  # the browser dropped a video range request it no longer needs
        except Exception as e:  # noqa: BLE001 - report anything to the page instead of hanging it
            traceback.print_exc()
            self.send_json({'error': str(e)}, 500)

    def send_json(self, data, status: int = 200) -> None:
        body = json.dumps(data).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def send_file(self, path: Path, content_type: str) -> None:
        """Serves a file, honouring a byte range: the video element needs that to seek."""
        size = path.stat().st_size
        start, end, status = 0, size - 1, 200
        if m := re.fullmatch(r'bytes=(\d*)-(\d*)', (self.headers.get('Range') or '').strip()):
            if m[1]:
                start, end = int(m[1]), min(int(m[2]) if m[2] else size - 1, size - 1)
            elif m[2]:
                start = max(0, size - int(m[2]))
            if start > end:
                self.send_response(416)
                self.send_header('Content-Range', f'bytes */{size}')
                self.send_header('Content-Length', '0')
                self.end_headers()
                return
            status = 206
        self.send_response(status)
        self.send_header('Content-Type', content_type)
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('Content-Length', str(end - start + 1))
        self.send_header('Cache-Control', 'no-cache')
        if status == 206:
            self.send_header('Content-Range', f'bytes {start}-{end}/{size}')
        self.end_headers()
        with open(path, 'rb') as f:
            f.seek(start)
            remaining = end - start + 1
            while remaining > 0:
                chunk = f.read(min(1 << 16, remaining))
                if not chunk:
                    break
                self.wfile.write(chunk)
                remaining -= len(chunk)


def require(tool: str) -> None:
    if not shutil.which(tool):
        sys.exit(f'{tool} was not found on the PATH')


def cmd_download(ids: list[str], max_height: int) -> None:
    if not has_ytdlp():
        sys.exit('yt-dlp is missing: python -m pip install yt-dlp')
    known = videos()
    for vid in ids:
        if vid not in known:
            sys.exit(f'{vid} is not a video in tricks.json')
    wanted = ids or list(known)
    todo = [vid for vid in wanted if not video_file(vid)]
    print(f'{len(todo)} to download, {len(wanted) - len(todo)} already in {VIDEOS}', flush=True)
    failed = []
    for n, vid in enumerate(todo, 1):
        print(f'\n[{n}/{len(todo)}] {vid}', flush=True)
        ok, _ = download_one(vid, max_height=max_height)
        if not ok:
            failed.append(vid)
    if failed:
        print(f'\n{len(failed)} failed: {" ".join(failed)}')
        sys.exit(1)
    print('\nall videos downloaded')


def cmd_serve(port: int, open_browser: bool) -> None:
    require('ffmpeg')
    require('ffprobe')
    server = ThreadingHTTPServer(('127.0.0.1', port), Handler)
    url = f'http://127.0.0.1:{port}/'
    known = videos()
    have = sum(1 for vid in known if video_file(vid))
    print(f'thumbnail picker on {url}  ({have} of {len(known)} videos downloaded)  Ctrl+C stops it', flush=True)
    if open_browser:
        threading.Timer(0.3, webbrowser.open, [url]).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--port', type=int, default=5180)
    parser.add_argument('--no-open', action='store_true', help='do not open the browser')
    sub = parser.add_subparsers(dest='command')
    dl = sub.add_parser('download', help='download the videos (all of them when no id is given)')
    dl.add_argument('ids', nargs='*', metavar='ID')
    dl.add_argument('--max-height', type=int, default=MAX_HEIGHT,
                    help=f'highest resolution to fetch (default {MAX_HEIGHT}; 720 roughly halves the size)')
    args = parser.parse_args()
    if args.command == 'download':
        cmd_download(args.ids, args.max_height)
    else:
        cmd_serve(args.port, not args.no_open)


if __name__ == '__main__':
    main()
