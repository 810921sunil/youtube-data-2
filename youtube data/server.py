# YT-Connect Hub - Advanced Local Server with Built-in CORS Proxy
import http.server
import socketserver
import urllib.request
import urllib.parse
import json

PORT = 8000

class YTProxyHandler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        # Parse request path
        parsed_url = urllib.parse.urlparse(self.path)
        
        # Endpoint: Fetch videos from Invidious JSON API with RSS XML backup
        if parsed_url.path == '/api/videos':
            query = urllib.parse.parse_qs(parsed_url.query)
            channel_id = query.get('channelId', [None])[0]
            page = query.get('page', ['1'])[0]
            continuation = query.get('continuation', [None])[0]
            
            if not channel_id:
                self.send_response(400)
                self.send_header('Content-Type', 'application/json')
                self.end_headers()
                self.wfile.write(json.dumps({'error': 'channelId parameter is required'}).encode('utf-8'))
                return
                
            # Public Invidious instances to loop through
            instances = [
                'https://inv.thepixora.com',
                'https://yewtu.be',
                'https://invidious.nerdvpn.de',
                'https://inv.nadeko.net',
                'https://invidious.no-logs.com',
                'https://invidious.flokinet.to',
                'https://iv.melmac.space'
            ]
            
            success = False
            for instance in instances:
                try:
                    if continuation:
                        api_url = f"{instance}/api/v1/channels/{channel_id}/videos?sort_by=newest&continuation={urllib.parse.quote(continuation)}"
                    else:
                        api_url = f"{instance}/api/v1/channels/{channel_id}/videos?sort_by=newest&page={page}"
                    
                    # Set standard browser user agent to prevent Cloudflare blocks
                    req = urllib.request.Request(
                        api_url, 
                        headers={
                            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                            'Accept': 'application/json'
                        }
                    )
                    
                    # Fetch server-side (ignores browser CORS restrictions)
                    with urllib.request.urlopen(req, timeout=8) as response:
                        if response.status == 200:
                            data = response.read()
                            try:
                                json_data = json.loads(data.decode('utf-8'))
                                # Validate structure: must be a list OR a dict with a 'videos' list
                                is_valid = isinstance(json_data, list) or (isinstance(json_data, dict) and isinstance(json_data.get('videos'), list))
                                if not is_valid:
                                    print(f"Invalid JSON schema returned by {instance}")
                                    continue
                                
                                # Check if it's a parse-error video array from Invidious
                                if isinstance(json_data, dict) and isinstance(json_data.get('videos'), list) and len(json_data['videos']) > 0:
                                    if json_data['videos'][0].get('type') == 'parse-error':
                                        print(f"Invidious instance {instance} returned parse error in videos list")
                                        continue
                            except Exception as e:
                                print(f"Response is not valid JSON from {instance}: {e}")
                                continue
                                
                            self.send_response(200)
                            self.send_header('Content-Type', 'application/json')
                            self.send_header('Access-Control-Allow-Origin', '*')
                            self.end_headers()
                            self.wfile.write(data)
                            success = True
                            print(f"Successfully fetched videos from Invidious instance: {instance}")
                            break
                except Exception as e:
                    print(f"Failed fetching from Invidious instance {instance}: {e}")
                    continue
            
            if not success:
                # Fallback to RSS XML feed if Invidious is entirely down
                print("Invidious failed. Running fallback server-side YouTube RSS fetch...")
                try:
                    rss_url = f"https://www.youtube.com/feeds/videos.xml?channel_id={channel_id}"
                    req = urllib.request.Request(
                        rss_url,
                        headers={'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'}
                    )
                    with urllib.request.urlopen(req, timeout=8) as response:
                        if response.status == 200:
                            xml_data = response.read()
                            self.send_response(200)
                            self.send_header('Content-Type', 'application/xml')
                            self.send_header('Access-Control-Allow-Origin', '*')
                            self.end_headers()
                            self.wfile.write(xml_data)
                            return
                except Exception as e:
                    print(f"RSS fallback failed: {e}")
                
                # All fail
                self.send_response(500)
                self.send_header('Content-Type', 'application/json')
                self.end_headers()
                self.wfile.write(json.dumps({'error': 'All video sources failed'}).encode('utf-8'))
                
        elif parsed_url.path == '/api/search':
            query = urllib.parse.parse_qs(parsed_url.query)
            q = query.get('q', [None])[0]
            page = query.get('page', ['1'])[0]
            
            if not q:
                self.send_response(400)
                self.send_header('Content-Type', 'application/json')
                self.end_headers()
                self.wfile.write(json.dumps({'error': 'q parameter is required'}).encode('utf-8'))
                return
                
            instances = [
                'https://inv.thepixora.com',
                'https://yewtu.be',
                'https://invidious.nerdvpn.de',
                'https://inv.nadeko.net',
                'https://invidious.no-logs.com',
                'https://invidious.flokinet.to',
                'https://iv.melmac.space'
            ]
            
            success = False
            for instance in instances:
                try:
                    api_url = f"{instance}/api/v1/search?q={urllib.parse.quote(q)}&page={page}"
                    req = urllib.request.Request(
                        api_url, 
                        headers={
                            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                            'Accept': 'application/json'
                        }
                    )
                    with urllib.request.urlopen(req, timeout=8) as response:
                        if response.status == 200:
                            data = response.read()
                            try:
                                json_data = json.loads(data.decode('utf-8'))
                                if isinstance(json_data, list) and len(json_data) > 0:
                                    if json_data[0].get('type') == 'parse-error':
                                        continue
                                elif isinstance(json_data, dict) and 'error' in json_data:
                                    continue
                            except:
                                pass
                                
                            self.send_response(200)
                            self.send_header('Content-Type', 'application/json')
                            self.send_header('Access-Control-Allow-Origin', '*')
                            self.end_headers()
                            self.wfile.write(data)
                            success = True
                            print(f"Successfully performed global search on instance: {instance}")
                            break
                except Exception as e:
                    print(f"Search failed on instance {instance}: {e}")
                    continue
            
            if not success:
                self.send_response(500)
                self.send_header('Content-Type', 'application/json')
                self.end_headers()
                self.wfile.write(json.dumps({'error': 'Search failed on all Invidious instances'}).encode('utf-8'))
                
        elif parsed_url.path == '/api/playlist':
            query = urllib.parse.parse_qs(parsed_url.query)
            playlist_id = query.get('playlistId', [None])[0]
            
            if not playlist_id:
                self.send_response(400)
                self.send_header('Content-Type', 'application/json')
                self.end_headers()
                self.wfile.write(json.dumps({'error': 'playlistId parameter is required'}).encode('utf-8'))
                return
                
            instances = [
                'https://inv.thepixora.com',
                'https://yewtu.be',
                'https://invidious.nerdvpn.de',
                'https://inv.nadeko.net',
                'https://invidious.no-logs.com',
                'https://invidious.flokinet.to',
                'https://iv.melmac.space'
            ]
            
            success = False
            for instance in instances:
                try:
                    api_url = f"{instance}/api/v1/playlists/{playlist_id}"
                    req = urllib.request.Request(
                        api_url, 
                        headers={
                            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                            'Accept': 'application/json'
                        }
                    )
                    with urllib.request.urlopen(req, timeout=8) as response:
                        if response.status == 200:
                            data = response.read()
                            try:
                                json_data = json.loads(data.decode('utf-8'))
                                if isinstance(json_data, dict) and 'error' in json_data:
                                    continue
                            except:
                                pass
                                
                            self.send_response(200)
                            self.send_header('Content-Type', 'application/json')
                            self.send_header('Access-Control-Allow-Origin', '*')
                            self.end_headers()
                            self.wfile.write(data)
                            success = True
                            print(f"Successfully fetched playlist: {playlist_id} from {instance}")
                            break
                except Exception as e:
                    print(f"Failed fetching playlist {playlist_id} from {instance}: {e}")
                    continue
            
            if not success:
                self.send_response(500)
                self.send_header('Content-Type', 'application/json')
                self.end_headers()
                self.wfile.write(json.dumps({'error': 'Failed to fetch playlist from all instances'}).encode('utf-8'))
                
        else:
            # Fallback to serving static html/css/js files
            super().do_GET()

if __name__ == '__main__':
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("", PORT), YTProxyHandler) as httpd:
        print(f"YT-Connect Proxy Server running at http://localhost:{PORT}")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nShutting down server.")
