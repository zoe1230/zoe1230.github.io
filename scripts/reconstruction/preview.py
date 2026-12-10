"""Local read-only preview. Maps assets separately, never copies them into the website."""
import argparse,http.server,json,pathlib,time,urllib.parse
p=argparse.ArgumentParser();p.add_argument('--site',type=pathlib.Path,required=True);p.add_argument('--assets',type=pathlib.Path,required=True);p.add_argument('--homepage',type=pathlib.Path,help='Optional built VitePress dist directory');p.add_argument('--port',type=int,default=8896);p.add_argument('--cloud-kibps',type=float,default=0,help='Optional cloud-only transfer limit for local testing');a=p.parse_args()
site=a.site.resolve();assets=a.assets.resolve();homepage=a.homepage.resolve() if a.homepage else None
release=json.loads((assets/'catalog.json').read_text(encoding='utf-8-sig'))['release']
asset_prefix='/__assets/releases/'+urllib.parse.quote(release,safe='')+'/'
if homepage and not (homepage/'index.html').is_file():p.error('Homepage must contain a built index.html')
class Handler(http.server.SimpleHTTPRequestHandler):
    def copyfile(self,source,outputfile):
        url=urllib.parse.urlsplit(self.path).path
        if a.cloud_kibps>0 and '/quick/' in url and url.endswith(('.bin','.cloud.gz')):
            try:
                while chunk:=source.read(4096):
                    time.sleep(len(chunk)/(a.cloud_kibps*1024));outputfile.write(chunk);outputfile.flush()
            except (BrokenPipeError,ConnectionResetError,ConnectionAbortedError):pass
        else:super().copyfile(source,outputfile)
    def translate_path(self,path):
        url=urllib.parse.unquote(urllib.parse.urlsplit(path).path)
        if url.startswith(asset_prefix):root=assets;rel=url[len(asset_prefix):]
        elif url.startswith('/__assets/'):return str(site/'__not_found__')
        elif url.startswith('/reconstruction/'):root=site;rel=url[len('/reconstruction/'):]
        elif url=='/' and not homepage:root=site;rel='index.html'
        elif homepage:root=homepage;rel=url.lstrip('/')
        else:return str(site/'__not_found__')
        result=(root/rel).resolve()
        if not result.is_relative_to(root):return str(site/'__not_found__')
        if root==homepage and not result.exists() and not result.suffix and result.with_suffix('.html').is_file():result=result.with_suffix('.html')
        return str(result)
    def do_GET(self):
        if urllib.parse.urlsplit(self.path).path=='/reconstruction':
            self.send_response(302);self.send_header('Location','/reconstruction/');self.end_headers();return
        if urllib.parse.urlsplit(self.path).path=='/reconstruction/config.json':
            config=json.loads((site/'config.json').read_text(encoding='utf-8-sig'));config['assetBaseUrl']=f'http://127.0.0.1:{a.port}'+asset_prefix
            body=json.dumps(config).encode();self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Cache-Control','no-store');self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
        else:super().do_GET()
    def end_headers(self):
        self.send_header('Cache-Control','no-store');self.send_header('X-Content-Type-Options','nosniff');super().end_headers()
    def log_message(self,*args):pass
print(f'Preview: http://127.0.0.1:{a.port}/reconstruction/',flush=True)
http.server.ThreadingHTTPServer(('127.0.0.1',a.port),Handler).serve_forever()
