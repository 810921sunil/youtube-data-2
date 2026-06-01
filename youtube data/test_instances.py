import urllib.request
import json

headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'application/json'
}

# Fetch instances list
try:
    req = urllib.request.Request('https://api.invidious.io/instances.json', headers=headers)
    with urllib.request.urlopen(req) as res:
        instances = json.loads(res.read().decode('utf-8'))
except Exception as e:
    print(f"Failed to get instances: {e}")
    instances = []

# Filter HTTPS instances
https_instances = [x[0] for x in instances if x[1].get('type') == 'https' and not (x[1].get('monitor') or {}).get('down')]

print(f"Testing {len(https_instances)} active HTTPS instances...")

# Lofi girl channel ID (we know this channel is valid and popular)
channel_id = 'UCSJ4gkVC6NrvII8umztf0Ow'

for domain in https_instances:
    url = f"https://{domain}/api/v1/channels/{channel_id}/videos"
    try:
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=5) as res:
            if res.status == 200:
                data = res.read()
                # Try to parse JSON to make sure it's valid JSON
                json_data = json.loads(data.decode('utf-8'))
                if json_data:
                    print(f"SUCCESS: https://{domain} is working!")
    except Exception as e:
        print(f"FAILED: https://{domain} -> {e}")
