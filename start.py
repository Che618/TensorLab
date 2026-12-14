from pathlib import Path
import sys, os, webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
class Static(SimpleHTTPRequestHandler):
    extensions_map = dict(SimpleHTTPRequestHandler.extensions_map, **{'.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.f32':'application/octet-stream'})
    def list_directory(self, path):
        self.send_error(404)
if __name__=='__main__':
    os.chdir(Path(__file__).resolve().parent / 'dist')
    port=int(sys.argv[1]) if len(sys.argv)>1 else 8765
    url='http://127.0.0.1:%s/'%port
    try:
        with ThreadingHTTPServer(('127.0.0.1',port),Static) as server:
            print('TensorLab V3  '+url+'   Press Ctrl+C to stop.', flush=True)
            if '--no-browser' not in sys.argv: webbrowser.open(url)
            server.serve_forever()
    except KeyboardInterrupt: pass
    except OSError as e: sys.exit('Could not start. Try another port: python start.py 8766\n'+str(e))
