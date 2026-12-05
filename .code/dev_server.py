# 语桥 ChatSpark — 本地纯静态预览服务（完全模拟 GitHub Pages 环境，零代理后端）
import http.server
import os
import socket
import socketserver

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def get_lan_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


class StaticHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT_DIR, **kwargs)

    def end_headers(self):
        # Prevent stale caching during local preview
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def main():
    port = int(os.environ.get("PORT", "8080"))
    lan = get_lan_ip()
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("0.0.0.0", port), StaticHandler) as httpd:
        print("=" * 56)
        print("语桥 ChatSpark 纯静态本地预览已启动（与 GitHub Pages 一致）")
        print(f"电脑访问: http://127.0.0.1:{port}")
        print(f"iPhone 局域网访问: http://{lan}:{port}")
        print("=" * 56)
        httpd.serve_forever()


if __name__ == "__main__":
    main()
