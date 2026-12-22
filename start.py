from pathlib import Path
import sys, os, webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json,threading,supply,resources,rsi
lock=threading.Lock()
class Static(SimpleHTTPRequestHandler):
    def do_POST(self):
        if self.headers.get('Origin')!=url.rstrip('/') or not self.path.startswith('/api/task-supply/'):
            return self.send_error(403)
        try:
            n=int(self.headers['Content-Length'])
            route=self.path.split('/')[-1]
            if not 0<n<=(96000000 if route in ('archive','ocr','embeddings') else 10000000):raise ValueError('提交过大，请减小输入')
            d=json.loads(self.rfile.read(n))
            with lock:
                if route.startswith('v8-'):
                    import v8
                    res=v8.handle(route[3:],d)
                elif route.startswith('rsi-'):res=rsi.handle(route,d)
                elif route in ('assets','archive','restore','ocr','embeddings'):res=resources.handle(route,d)
                else:res=supply.handle(route,d)
        except Exception as e:res=dict(error=str(e))
        self.send_response(200)
        self.send_header('Content-Type','application/json')
        self.end_headers()
        self.wfile.write(json.dumps(res).encode())
    def end_headers(self):
        self.send_header('Cache-Control','no-cache')
        super().end_headers()
    extensions_map = dict(SimpleHTTPRequestHandler.extensions_map, **{'.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.f32':'application/octet-stream'})
    def list_directory(self, path):
        self.send_error(404)
if __name__=='__main__':
    os.chdir(Path(__file__).resolve().parent / 'dist')
    port=int(sys.argv[1]) if len(sys.argv)>1 else 8765
    url='http://127.0.0.1:%s/'%port
    try:
        with ThreadingHTTPServer(('127.0.0.1',port),Static) as server:
            print('TensorLab V8  '+url+'   Press Ctrl+C to stop.', flush=True)
            if '--no-browser' not in sys.argv: webbrowser.open(url)
            server.serve_forever()
    except KeyboardInterrupt: pass
    except OSError as e: sys.exit('Could not start. Try another port: python start.py 8766\n'+str(e))
