#!/usr/bin/env python3
# 개발용 정적 서버 — 캐시 완전 비활성 (Cache-Control: no-store).
# python3 -m http.server는 캐시 헤더를 안 보내서, 코드 수정 후 새로고침해도
# 브라우저가 옛 모듈(js)과 새 모듈을 섞어 로드하는 조용한 고장이 난다.
# README의 "수정 후 새로고침만 하면 반영"을 참으로 만드는 장치.
import errno
import hashlib
import http.client
import os
import sys
import webbrowser
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler


# 이미 떠 있는 서버가 같은 폴더의 것인지 알아보는 표시. 폴더 경로는 해시로만 내보낸다.
MARK = "X-Euclid-Server"
FOLDER = hashlib.sha256(os.path.realpath(os.getcwd()).encode()).hexdigest()[:16]


def running_mark(port):
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=0.5)
    try:
        connection.request("HEAD", "/")
        return connection.getresponse().getheader(MARK)
    except (OSError, http.client.HTTPException):
        return None
    finally:
        connection.close()


class NoCacheHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, must-revalidate")
        self.send_header("Expires", "0")
        self.send_header(MARK, FOLDER)
        super().end_headers()


class LocalServer(ThreadingHTTPServer):
    request_queue_size = 128


def main(args):
    open_browser = "--open" in args
    ports = [a for a in args if a != "--open"] or ["8642"]
    if len(ports) > 1 or not (ports[0].isascii() and ports[0].isdigit() and 1 <= int(ports[0]) <= 65535):
        sys.exit("사용법: python3 tools/serve.py [포트 1~65535, 기본 8642] [--open]")
    port = int(ports[0])
    url = f"http://localhost:{port}"
    try:
        # Browsers pre-open connections and load several generated images together.
        # A single idle connection must not block scripts or other image requests.
        server = LocalServer(("127.0.0.1", port), NoCacheHandler)
    except OSError as err:
        if err.errno == errno.EADDRINUSE:
            other = port + 1 if port < 65535 else port - 1
            mark = running_mark(port) if open_browser else None
            if mark == FOLDER:
                print(f"서버가 이미 켜져 있어 {url} 를 엽니다.")
                webbrowser.open(url)
                return
            if mark:
                sys.exit(f"포트 {port}에는 다른 폴더에서 켠 같은 게임이 떠 있습니다. 그 게임은 {url} 에서 열 수 있습니다.\n"
                         f"이 폴더의 게임은 다른 포트로 실행하세요: python3 tools/serve.py {other} --open")
            sys.exit(f"포트 {port}를 쓰는 프로그램이 이미 있습니다. 앞서 띄운 이 서버라면 브라우저에서 {url} 를 여세요.\n"
                     f"아니면 다른 포트로 실행하세요: python3 tools/serve.py {other}")
        sys.exit(f"포트 {port}에서 서버를 시작하지 못했습니다: {err}")
    print(f"{url} 에서 실행 중 (멈추려면 Ctrl+C)", flush=True)
    if open_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main(sys.argv[1:])
