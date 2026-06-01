import urllib.request
import re

channels = ['@MarkRober', '@Brackeys', '@mkbhd']

headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept-Language': 'en-US,en;q=0.9'
}

for channel in channels:
    url = f"https://www.youtube.com/{channel}"
    try:
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req) as response:
            html = response.read().decode('utf-8')
            # Look for browseId or channelId
            matches = re.findall(r'"channelId"\s*:\s*"(UC[^"]+)"', html)
            if not matches:
                matches = re.findall(r'"browseId"\s*:\s*"(UC[^"]+)"', html)
            if not matches:
                matches = re.findall(r'meta itemprop="channelId" content="(UC[^"]+)"', html)
            
            print(f"{channel} -> ID: {matches[0] if matches else 'Not Found'}")
    except Exception as e:
        print(f"Error fetching {channel}: {e}")
