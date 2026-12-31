"""Local SPA server for Expo's static export. Bind only to loopback."""

from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


class AppHandler(SimpleHTTPRequestHandler):
    def do_GET(self):
        path = urlsplit(self.path).path
        if not Path(path).suffix:
            self.path = "/index.html"
        if path == "/favicon.ico":
            self.path = "/cori.png"
        super().do_GET()

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    export = Path(__file__).resolve().parents[1] / "dist"
    handler = partial(AppHandler, directory=str(export))
    ThreadingHTTPServer(("127.0.0.1", 8090), handler).serve_forever()
