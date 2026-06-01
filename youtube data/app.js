// YT-Connect Hub - Advanced Local Server-Powered YouTube Fetcher & Auto-Filter

// Default pre-seeded YouTube Channels
const DEFAULT_CHANNELS = [
    { id: 'UCG7J20LhUeLl6y_Emi7OJrA', name: 'Marques Brownlee', categoryOverride: 'Tech & Science' },
    { id: 'UCSJ4gkVC6NrvII8umztf0Ow', name: 'Lofi Girl', categoryOverride: 'Music & Audio' },
    { id: 'UC513PdAP2-jWkJunTh5kXRw', name: 'Mark Rober', categoryOverride: 'Tech & Science' },
    { id: 'UCYbK_tjZ2OrIZFBvU6CCMiA', name: 'Brackeys', categoryOverride: 'Tutorials' }
];

// State variables
let channels = [];
let allVideos = [];
let currentPage = 1;
let activeCategory = 'all';
let currentSearchQuery = '';
let channelContinuations = {};
let rssFallbackActive = false;
let isGlobalSearchActive = false;
let globalSearchQuery = '';

// Playlist & Autoplay Context Variables
let currentPlaylistVideos = null;
let currentPlayingIndex = null;
let autoplayTimer = null;
let autoplayCountdown = 5;
let autoplayInterval = null;
let ytPlayer = null;
let apiReady = false;
let progressTrackingInterval = null;

// Initialization
document.addEventListener('DOMContentLoaded', () => {
    loadChannels();
    fetchAndDisplayFeeds(false);
    loadYTIframeAPI();
    renderContinueLearning();
});

function loadYTIframeAPI() {
    if (window.YT) {
        apiReady = true;
        return;
    }
    const tag = document.createElement('script');
    tag.src = "https://www.youtube.com/iframe_api";
    const firstScriptTag = document.getElementsByTagName('script')[0];
    if (firstScriptTag) {
        firstScriptTag.parentNode.insertBefore(tag, firstScriptTag);
    } else {
        document.head.appendChild(tag);
    }
}

window.onYouTubeIframeAPIReady = function() {
    apiReady = true;
};

// 1. STORAGE & CONFIG
function loadChannels() {
    const saved = localStorage.getItem('yt_connect_channels');
    let useDefault = true;
    if (saved) {
        try {
            channels = JSON.parse(saved);
            // If the saved channels contain the old incorrect MKBHD ID, we force reset to defaults
            const hasOldMkbhd = channels.some(c => c.id === 'UCBJycsmduvYELgT1hjPhg8g');
            if (!hasOldMkbhd) {
                useDefault = false;
            }
        } catch (e) {
            console.error("Error parsing channels from localStorage", e);
        }
    }
    
    if (useDefault) {
        channels = [...DEFAULT_CHANNELS];
        saveChannels();
    }
    renderChannelList();
}

function saveChannels() {
    localStorage.setItem('yt_connect_channels', JSON.stringify(channels));
}

function renderChannelList() {
    const container = document.getElementById('channel-list-items-container');
    if (!container) return;

    container.innerHTML = '';
    
    if (channels.length === 0) {
        container.innerHTML = `
            <div style="text-align: center; padding: 2rem; color: var(--text-dim);" id="no-channels-msg">
                <i class="fa-solid fa-triangle-exclamation" style="font-size: 2rem; margin-bottom: 0.5rem;"></i>
                <p>No channels connected. Add channels above to begin loading videos.</p>
            </div>
        `;
        return;
    }

    channels.forEach((channel, index) => {
        const item = document.createElement('div');
        item.className = 'channel-item';
        item.id = `channel-item-${index}`;
        item.innerHTML = `
            <div class="channel-item-info">
                <span class="channel-item-title">${escapeHTML(channel.name || 'Unnamed Channel')}</span>
                <span class="channel-item-id">${escapeHTML(channel.id)} ${channel.categoryOverride ? `• Override: ${escapeHTML(channel.categoryOverride)}` : ''}</span>
            </div>
            <button class="btn-delete" title="Delete Channel" onclick="deleteChannel(${index})" id="btn-delete-channel-${index}">
                <i class="fa-solid fa-trash-can"></i>
            </button>
        `;
        container.appendChild(item);
    });
}

function handleAddChannel(event) {
    event.preventDefault();
    
    const idInput = document.getElementById('input-channel-id');
    const nameInput = document.getElementById('input-channel-alias');
    const catInput = document.getElementById('input-channel-default-cat');
    
    if (!idInput) return;
    
    const id = idInput.value.trim();
    let name = nameInput ? nameInput.value.trim() : '';
    const categoryOverride = catInput ? catInput.value.trim() : '';
    
    if (!id) return;
    
    if (!name) {
        name = 'Channel ' + id.substring(0, 6);
    }
    
    channels.push({ id, name, categoryOverride });
    saveChannels();
    renderChannelList();
    
    idInput.value = '';
    if (nameInput) nameInput.value = '';
    if (catInput) catInput.value = '';
    
    fetchAndDisplayFeeds(false);
}

function deleteChannel(index) {
    if (confirm(`Disconnect this channel and remove its videos?`)) {
        channels.splice(index, 1);
        saveChannels();
        renderChannelList();
        fetchAndDisplayFeeds(false);
    }
}

// 2. DATA LOAD ENGINE
async function fetchAndDisplayFeeds(isAppend = false) {
    const grid = document.getElementById('videos-gallery-grid');
    const loader = document.getElementById('gallery-loader');
    const emptyState = document.getElementById('gallery-empty-state');
    const loadMoreWrapper = document.getElementById('load-more-wrapper');
    
    if (!grid || !loader || !emptyState || !loadMoreWrapper) return;
    
    if (!isAppend) {
        allVideos = [];
        grid.innerHTML = '';
        loader.style.display = 'flex';
        emptyState.style.display = 'none';
        loadMoreWrapper.style.display = 'none';
        currentPage = 1;
        channelContinuations = {};
        rssFallbackActive = false;
    }

    if (channels.length === 0 && !isGlobalSearchActive) {
        loader.style.display = 'none';
        emptyState.style.display = 'block';
        return;
    }

    let fetchedBatch = [];
    if (isGlobalSearchActive) {
        fetchedBatch = await fetchGlobalSearchResults(globalSearchQuery, currentPage);
    } else {
        const fetchPromises = channels.map(async (channel) => {
            return await fetchChannelVideos(channel, currentPage);
        });

        const results = await Promise.all(fetchPromises);
        
        results.forEach(videoList => {
            if (videoList && Array.isArray(videoList)) {
                fetchedBatch = fetchedBatch.concat(videoList);
            }
        });

        // Sort chronologically (local feeds only, search keeps relevancy rank)
        fetchedBatch.sort((a, b) => b.publishedDate - a.publishedDate);
    }

    if (isAppend) {
        allVideos = allVideos.concat(fetchedBatch);
    } else {
        allVideos = fetchedBatch;
    }

    loader.style.display = 'none';
    
    generateFilters();
    renderVideoGallery();
    
    // Manage "Load More" button visibility
    if (rssFallbackActive) {
        loadMoreWrapper.style.display = 'none';
    } else if (fetchedBatch.length > 0) {
        loadMoreWrapper.style.display = 'block';
    } else {
        loadMoreWrapper.style.display = 'none';
    }
}

// Fetch Channel Videos using our Server-Side CORS Bypass Route
async function fetchChannelVideos(channel, page) {
    if (rssFallbackActive && page > 1) return [];

    const continuationToken = channelContinuations[channel.id];
    let url = `/api/videos?channelId=${channel.id}`;
    if (continuationToken) {
        url += `&continuation=${encodeURIComponent(continuationToken)}`;
    } else {
        url += `&page=${page}`;
    }

    try {
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`Server proxy error: ${response.status}`);
        }
        
        const contentType = response.headers.get('Content-Type') || '';
        
        if (contentType.includes('application/json')) {
            const data = await response.json();
            let videoList = [];
            
            if (Array.isArray(data)) {
                videoList = data;
            } else if (data.videos && Array.isArray(data.videos)) {
                videoList = data.videos;
            }
            
            // Save continuation
            if (data.continuation) {
                channelContinuations[channel.id] = data.continuation;
            } else {
                delete channelContinuations[channel.id];
            }
            
            return parseInvidiousVideos(videoList, channel);
        } else {
            // Server returned RSS XML because Invidious instances timed out
            const xmlText = await response.text();
            rssFallbackActive = true;
            return parseYouTubeRSSXML(xmlText, channel);
        }
    } catch (e) {
        console.error("Local proxy server request failed for", channel.name, e);
        return [];
    }
}

function parseInvidiousVideos(videoList, channel) {
    return videoList.map(video => {
        const videoId = video.videoId;
        const title = video.title || 'Untitled Video';
        const publishedDate = video.published ? new Date(video.published * 1000) : new Date();
        const thumbnail = `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;
        const category = autoCategorizeVideo(title, channel);

        return {
            id: videoId,
            title: title,
            publishedDate: publishedDate,
            thumbnail: thumbnail,
            category: category,
            channelName: video.author || channel.name || 'YouTube Creator',
            channelId: channel.id,
            viewCount: video.viewCount || 0,
            lengthSeconds: video.lengthSeconds || 0
        };
    });
}

function parseYouTubeRSSXML(xmlText, channel) {
    const videos = [];
    try {
        const parser = new DOMParser();
        const xmlDoc = parser.parseFromString(xmlText, "text/xml");
        const entries = xmlDoc.querySelectorAll('entry');
        
        entries.forEach(entry => {
            const videoIdNode = entry.querySelector('yt\\:videoId, videoId');
            const videoId = videoIdNode ? videoIdNode.textContent : extractIdFromLink(entry.querySelector('link')?.getAttribute('href'));
            
            if (!videoId) return;

            const title = entry.querySelector('title')?.textContent || 'Untitled Video';
            const publishedStr = entry.querySelector('published')?.textContent;
            const publishedDate = publishedStr ? new Date(publishedStr) : new Date();
            const thumbnail = `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;
            const category = autoCategorizeVideo(title, channel);
            const authorNode = entry.querySelector('author name');
            const channelName = authorNode ? authorNode.textContent : (channel.name || 'YouTube Creator');

            videos.push({
                id: videoId,
                title: title,
                publishedDate: publishedDate,
                thumbnail: thumbnail,
                category: category,
                channelName: channelName,
                channelId: channel.id,
                viewCount: 0,
                lengthSeconds: 0
            });
        });
    } catch (e) {
        console.error("XML parse failed:", e);
    }
    return videos;
}

function extractIdFromLink(url) {
    if (!url) return null;
    const match = url.match(/v=([^&#]{11})/);
    return match ? match[1] : null;
}

// 3. PAGINATION LOAD
async function loadMoreVideos() {
    const loadBtn = document.getElementById('btn-load-more');
    const loadIcon = document.getElementById('load-more-icon');
    
    if (!loadBtn || !loadIcon) return;

    loadBtn.disabled = true;
    loadIcon.className = 'fa-solid fa-circle-notch fa-spin';
    loadBtn.innerHTML = `<i class="fa-solid fa-circle-notch fa-spin"></i> Loading older uploads...`;

    currentPage++;
    
    try {
        await fetchAndDisplayFeeds(true);
    } catch (e) {
        console.error("Pagination load failed:", e);
    }

    loadBtn.disabled = false;
    loadIcon.className = 'fa-solid fa-angles-down';
    loadBtn.innerHTML = `<i class="fa-solid fa-angles-down" id="load-more-icon"></i> Load Older Videos`;
}

// 4. AUTO-CATEGORIZATION DICTIONARY
function autoCategorizeVideo(title, channel) {
    const titleLower = title.toLowerCase();
    
    const rules = [
        {
            category: 'Tech & Science',
            keywords: ['review', 'unboxing', 'tech', 'phone', 'macbook', 'ipad', 'iphone', 'cpu', 'gpu', 'science', 'experiment', 'nasa', 'robot', 'engineering', 'gadget', 'versus', 'vs', 'tesla', 'ai', 'intel', 'amd', 'nvidia', 'galaxy', 'quantum', 'space']
        },
        {
            category: 'Music & Audio',
            keywords: ['song', 'music', 'lofi', 'beats', 'track', 'remix', 'lyrics', 'live stream', 'soundtrack', 'singer', 'cover', 'acoustic', 'playlist', 'chill', 'relax', 'synthwave', 'instrumental', 'rap', 'hiphop']
        },
        {
            category: 'Gaming',
            keywords: ['gaming', 'gameplay', 'lets play', 'nintendo', 'ps5', 'xbox', 'playthrough', 'walkthrough', 'game', 'minecraft', 'gta', 'cyberpunk', 'stream', 'gamer', 'cod', 'roblox', 'fortnite', 'mods']
        },
        {
            category: 'Tutorials',
            keywords: ['tutorial', 'how to', 'guide', 'learn', 'code', 'development', 'programming', 'engine', 'unity', 'godot', 'c#', 'python', 'javascript', 'html', 'css', 'build', 'create', 'setup', 'course', 'advanced', 'crash course']
        },
        {
            category: 'Vlogs & Travel',
            keywords: ['vlog', 'day in the life', 'travel', 'trip', 'lifestyle', 'morning routine', 'behind the scenes', 'bts', 'cooking', 'story', 'journey', 'exploring', 'bought', 'spent', 'vlogger', 'house tour']
        }
    ];

    for (const rule of rules) {
        if (rule.keywords.some(keyword => titleLower.includes(keyword))) {
            return rule.category;
        }
    }

    if (channel.categoryOverride) {
        return channel.categoryOverride;
    }

    return 'Other';
}

// 5. RENDER CHIPS & GRID
function generateFilters() {
    const container = document.getElementById('category-filters-container');
    if (!container) return;

    container.innerHTML = `
        <button class="filter-chip ${activeCategory === 'all' ? 'active' : ''}" id="filter-all" onclick="filterCategory('all')">
            All Videos (${allVideos.length})
        </button>
    `;

    const categoriesMap = {};
    allVideos.forEach(v => {
        categoriesMap[v.category] = (categoriesMap[v.category] || 0) + 1;
    });

    Object.keys(categoriesMap).sort().forEach(category => {
        const count = categoriesMap[category];
        const btn = document.createElement('button');
        btn.className = `filter-chip ${activeCategory === category ? 'active' : ''}`;
        btn.id = `filter-${category.toLowerCase().replace(/[^a-z0-9]/g, '-')}`;
        btn.textContent = `${category} (${count})`;
        btn.onclick = () => filterCategory(category);
        container.appendChild(btn);
    });
}

function filterCategory(category) {
    activeCategory = category;
    const chips = document.querySelectorAll('.filter-chip');
    chips.forEach(chip => chip.classList.remove('active'));

    const targetId = category === 'all' ? 'filter-all' : `filter-${category.toLowerCase().replace(/[^a-z0-9]/g, '-')}`;
    const targetChip = document.getElementById(targetId);
    if (targetChip) targetChip.classList.add('active');

    renderVideoGallery();
}

async function fetchGlobalSearchResults(query, page) {
    let url = `/api/search?q=${encodeURIComponent(query)}&page=${page}`;
    try {
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`Global search proxy error: ${response.status}`);
        }
        const data = await response.json();
        let videoList = [];
        if (Array.isArray(data)) {
            videoList = data;
        } else if (data.videos && Array.isArray(data.videos)) {
            videoList = data.videos;
        } else if (typeof data === 'object' && data !== null) {
            videoList = data.videos || data.results || [];
        }
        
        return videoList.map(item => {
            const isPlaylist = item.type === 'playlist';
            
            if (isPlaylist) {
                const playlistId = item.playlistId;
                const title = item.title || 'Untitled Playlist';
                const thumbnail = item.playlistThumbnail || (item.videos && item.videos.length > 0 ? `https://img.youtube.com/vi/${item.videos[0].videoId}/hqdefault.jpg` : `https://img.youtube.com/vi/placeholder/hqdefault.jpg`);
                
                return {
                    type: 'playlist',
                    id: playlistId,
                    title: title,
                    thumbnail: thumbnail,
                    category: 'Playlist',
                    channelName: item.author || 'YouTube Creator',
                    videoCount: item.videoCount || 0
                };
            } else {
                const videoId = item.videoId;
                const title = item.title || 'Untitled Video';
                const publishedDate = item.published ? new Date(item.published * 1000) : new Date();
                const thumbnail = `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;
                const category = autoCategorizeVideo(title, {});

                return {
                    type: 'video',
                    id: videoId,
                    title: title,
                    publishedDate: publishedDate,
                    thumbnail: thumbnail,
                    category: category,
                    channelName: item.author || 'YouTube Creator',
                    channelId: item.authorId || '',
                    viewCount: item.viewCount || 0,
                    lengthSeconds: item.lengthSeconds || 0
                };
            }
        });
    } catch (e) {
        console.error("Global search request failed:", e);
        return [];
    }
}

function handleSearchInput(value) {
    const searchType = document.getElementById('search-type').value;
    if (searchType === 'local') {
        currentSearchQuery = value.toLowerCase().trim();
        renderVideoGallery();
    } else {
        if (value.trim() === '' && isGlobalSearchActive) {
            clearGlobalSearch();
        }
    }
}

function handleSearchTypeChange() {
    const searchType = document.getElementById('search-type').value;
    const searchInput = document.getElementById('gallery-search');
    
    if (searchType === 'local') {
        if (isGlobalSearchActive) {
            clearGlobalSearch();
        } else {
            currentSearchQuery = searchInput.value.toLowerCase().trim();
            renderVideoGallery();
        }
    } else {
        currentSearchQuery = '';
        renderVideoGallery();
    }
}

async function executeSearch() {
    const searchType = document.getElementById('search-type').value;
    const query = document.getElementById('gallery-search').value.trim();
    const indicator = document.getElementById('global-search-indicator');
    
    if (searchType === 'local') {
        currentSearchQuery = query.toLowerCase();
        renderVideoGallery();
    } else {
        if (!query) {
            alert("Please enter keywords to search YouTube globally!");
            return;
        }
        isGlobalSearchActive = true;
        globalSearchQuery = query;
        
        if (indicator) {
            indicator.style.display = 'flex';
            indicator.querySelector('span').innerHTML = `<i class="fa-solid fa-globe"></i> Global YouTube results for "${escapeHTML(query)}"`;
        }
        
        activeCategory = 'all';
        await fetchAndDisplayFeeds(false);
    }
}

function clearGlobalSearch() {
    isGlobalSearchActive = false;
    globalSearchQuery = '';
    
    const select = document.getElementById('search-type');
    const input = document.getElementById('gallery-search');
    const indicator = document.getElementById('global-search-indicator');
    
    if (select) select.value = 'local';
    if (input) input.value = '';
    if (indicator) indicator.style.display = 'none';
    
    currentSearchQuery = '';
    fetchAndDisplayFeeds(false);
}

function extractLessonNumber(title) {
    const patterns = [
        /\blesson\s*(?:#|-|:)?\s*(\d+)\b/i,
        /\bpart\s*(?:#|-|:)?\s*(\d+)\b/i,
        /\bep(?:isode)?\b\.?\s*(?:#|-|:)?\s*(\d+)\b/i,
        /\btutorial\s*(?:#|-|:)?\s*(\d+)\b/i,
        /\bclass\s*(?:#|-|:)?\s*(\d+)\b/i,
        /#\s*(\d+)\b/,
        /\bch(?:apter)?\s*(?:#|-|:)?\s*(\d+)\b/i,
        /\b(\d+)\s*(?:st|nd|rd|th)\s*lesson\b/i,
        /\b(\d+)\s*(?:st|nd|rd|th)\s*part\b/i,
        /\b(\d+)\s*(?:st|nd|rd|th)\s*ep(?:isode)?\b/i
    ];
    
    for (const pattern of patterns) {
        const match = title.match(pattern);
        if (match && match[1]) {
            return parseInt(match[1], 10);
        }
    }
    
    const bracketMatch = title.match(/[\[\(](\d+)[\]\)]/);
    if (bracketMatch && bracketMatch[1]) {
        return parseInt(bracketMatch[1], 10);
    }
    
    const leadingMatch = title.trim().match(/^(\d+)\b/);
    if (leadingMatch && leadingMatch[1]) {
        return parseInt(leadingMatch[1], 10);
    }
    
    return null;
}

function isVideoRelevantToSearch(videoTitle, searchQuery) {
    if (!searchQuery) return true;
    
    const stopwords = new Set([
        'the', 'a', 'an', 'and', 'or', 'but', 'is', 'are', 'was', 'were', 'to', 'for', 'in', 'on', 'at', 'by', 'of', 'with', 'from', 'about', 'how', 'what', 'why', 'who', 'where', 'when', 'video', 'playlist', 'channel', 'youtube',
        'se', 'ka', 'ki', 'ke', 'ko', 'me', 'par', 'bhi', 'hi', 'ho', 'h', 'hai', 'tha', 'thi', 'the', 'aur', 'ya', 'online', 'free', 'hd', 'full', 'latest'
    ]);
    
    const queryWords = searchQuery.toLowerCase()
        .replace(/[^\w\s]/g, ' ')
        .split(/\s+/)
        .filter(w => w.length > 1 && !stopwords.has(w));
        
    if (queryWords.length === 0) {
        return videoTitle.toLowerCase().includes(searchQuery.toLowerCase());
    }
    
    const titleLower = videoTitle.toLowerCase();
    const genericWords = new Set(['tutorial', 'course', 'programming', 'code', 'learn', 'introduction', 'basics', 'advanced', 'guide', 'full', 'complete', 'class', 'playlist', 'video', 'series', 'playlist']);
    
    const specificQueryWords = queryWords.filter(w => !genericWords.has(w));
    
    if (specificQueryWords.length > 0) {
        // Must match at least one specific topic keyword
        return specificQueryWords.some(word => titleLower.includes(word));
    }
    
    return queryWords.some(word => titleLower.includes(word));
}

function renderVideoGallery() {
    const grid = document.getElementById('videos-gallery-grid');
    const emptyState = document.getElementById('gallery-empty-state');
    
    if (!grid || !emptyState) return;

    grid.innerHTML = '';
    
    const activeQuery = isGlobalSearchActive ? globalSearchQuery : currentSearchQuery;
    
    let filtered = allVideos.filter(video => {
        const matchesCategory = (activeCategory === 'all' || video.category === activeCategory);
        
        let matchesSearch = true;
        if (activeQuery !== '') {
            matchesSearch = isVideoRelevantToSearch(video.title, activeQuery) || 
                            video.channelName.toLowerCase().includes(activeQuery.toLowerCase()) ||
                            video.category.toLowerCase().includes(activeQuery.toLowerCase());
        }
        
        return matchesCategory && matchesSearch;
    });

    // Auto-sort search results by lesson index if lesson indicators are present
    if (activeQuery !== '') {
        const hasLessons = filtered.some(v => extractLessonNumber(v.title) !== null);
        if (hasLessons) {
            filtered.sort((a, b) => {
                const aNum = extractLessonNumber(a.title);
                const bNum = extractLessonNumber(b.title);
                
                if (aNum !== null && bNum !== null) {
                    return aNum - bNum;
                }
                if (aNum !== null) return -1;
                if (bNum !== null) return 1;
                return 0; // maintain original search relevance order
            });
        }
    }

    if (filtered.length === 0) {
        emptyState.style.display = 'block';
        
        const searchType = document.getElementById('search-type').value;
        const emptyText = document.getElementById('empty-state-text');
        const query = document.getElementById('gallery-search').value.trim();
        
        if (searchType === 'local' && query !== '') {
            emptyText.innerHTML = `
                No videos found matching <strong>"${escapeHTML(query)}"</strong> in your loaded channels.<br><br>
                <button class="btn-primary" onclick="switchToGlobalAndSearch('${escapeHTML(query)}')" style="margin: 0.75rem auto 0 auto; padding: 0.5rem 1.5rem; font-size: 0.85rem; display: flex; gap: 0.5rem; align-items: center; border-radius: 9999px;">
                    <i class="fa-solid fa-globe"></i> Search YouTube Globally for "${escapeHTML(query)}"
                </button>
            `;
        } else {
            emptyText.textContent = "Try tweaking your search, selecting another category, or adding channels in the Channel Manager.";
        }
        return;
    }

    emptyState.style.display = 'none';

    filtered.forEach((video, index) => {
        const card = document.createElement('div');
        
        if (video.type === 'playlist') {
            card.className = 'video-card playlist-card';
            card.id = `playlist-card-${index}`;
            card.onclick = () => openPlaylistModal(video.id, video.title, video.channelName);
            
            card.innerHTML = `
                <div class="thumbnail-container">
                    <img class="thumbnail-img" src="${escapeHTML(video.thumbnail)}" alt="${escapeHTML(video.title)} Thumbnail" loading="lazy">
                    <span class="duration-badge" style="background: var(--secondary); border-color: rgba(139, 92, 246, 0.4);"><i class="fa-solid fa-list"></i> ${video.videoCount} Videos</span>
                    <div class="play-overlay">
                        <i class="fa-solid fa-folder-open play-icon"></i>
                    </div>
                </div>
                <div class="video-info">
                    <div class="video-meta">
                        <span class="badge" style="background: rgba(139, 92, 246, 0.15); color: var(--secondary); border: 1px solid rgba(139, 92, 246, 0.3);">Playlist</span>
                    </div>
                    <h3 class="video-title" title="${escapeHTML(video.title)}">${escapeHTML(video.title)}</h3>
                    <span class="channel-name">${escapeHTML(video.channelName)}</span>
                    <div class="upload-date">
                        <span><i class="fa-solid fa-list-check"></i> Click to view playlist videos</span>
                    </div>
                </div>
            `;
        } else {
            card.className = 'video-card';
            card.id = `video-card-${index}`;
            card.onclick = () => playVideo(video, filtered, index);

            const timeAgo = formatTimeAgo(video.publishedDate);
            const badgeClass = getBadgeCssClass(video.category);
            const viewsStr = video.viewCount > 0 ? ` &bull; ${formatViews(video.viewCount)}` : '';
            const durationBadge = video.lengthSeconds > 0 ? `<span class="duration-badge">${formatDuration(video.lengthSeconds)}</span>` : '';

            // Get progress details
            let progressHtml = '';
            try {
                const saved = localStorage.getItem('yt_connect_progress');
                if (saved) {
                    const progressMap = JSON.parse(saved);
                    if (progressMap[video.id]) {
                        const prog = progressMap[video.id];
                        if (prog.percentage >= 3 && prog.percentage <= 96) {
                            progressHtml = `
                                <div class="progress-bar-container">
                                    <div class="progress-bar-fill" style="width: ${prog.percentage}%;"></div>
                                </div>
                            `;
                        }
                    }
                }
            } catch (e) {}

            card.innerHTML = `
                <div class="thumbnail-container">
                    <img class="thumbnail-img" src="${escapeHTML(video.thumbnail)}" alt="${escapeHTML(video.title)} Thumbnail" loading="lazy">
                    ${durationBadge}
                    ${progressHtml}
                    <div class="play-overlay">
                        <i class="fa-solid fa-play play-icon"></i>
                    </div>
                </div>
                <div class="video-info">
                    <div class="video-meta">
                        <span class="badge ${badgeClass}">${escapeHTML(video.category)}</span>
                    </div>
                    <h3 class="video-title" title="${escapeHTML(video.title)}">${escapeHTML(video.title)}</h3>
                    <span class="channel-name">${escapeHTML(video.channelName)}</span>
                    <div class="upload-date">
                        <span><i class="fa-solid fa-clock"></i> ${timeAgo}${viewsStr}</span>
                    </div>
                </div>
            `;
        }
        grid.appendChild(card);
    });
}

function getBadgeCssClass(category) {
    const mapping = {
        'Tech & Science': 'tech',
        'Music & Audio': 'music',
        'Gaming': 'gaming',
        'Tutorials': 'tutorials',
        'Vlogs & Travel': 'vlogs',
        'Other': 'other'
    };
    return mapping[category] || 'other';
}

// 6. LIGHTBOX MODAL PLAYER
function playVideo(video, playlistContext = null, playingIndex = null) {
    const modal = document.getElementById('video-modal');
    const iframe = document.getElementById('video-iframe');
    const title = document.getElementById('modal-video-title');
    const channel = document.getElementById('modal-video-channel');
    const date = document.getElementById('modal-video-date');
    const badge = document.getElementById('modal-video-badge');

    if (!modal || !iframe) return;

    currentPlaylistVideos = playlistContext;
    currentPlayingIndex = playingIndex;
    activePlayingVideo = video;

    // Reset overlay
    const overlay = document.getElementById('autoplay-overlay');
    if (overlay) overlay.style.display = 'none';
    
    // Clear note input field
    const noteInput = document.getElementById('note-input');
    if (noteInput) noteInput.value = '';

    // Set src with enablejsapi=1 so we can track events via YT Player API
    iframe.src = `https://www.youtube.com/embed/${video.id}?autoplay=1&enablejsapi=1`;
    
    if (title) title.textContent = video.title;
    if (channel) channel.innerHTML = `<i class="fa-solid fa-user"></i> ${video.channelName}`;
    if (date) {
        const formattedDate = video.publishedDate instanceof Date ? 
            video.publishedDate.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : 
            new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
        const viewStr = video.viewCount > 0 ? ` (${video.viewCount.toLocaleString()} views)` : '';
        date.innerHTML = `<i class="fa-solid fa-calendar-days"></i> ${formattedDate}${viewStr}`;
    }
    
    if (badge) {
        badge.className = `badge ${getBadgeCssClass(video.category)}`;
        badge.textContent = video.category;
    }

    // Load Study Notes for this video
    loadVideoNotes(video.id);

    modal.classList.add('active');

    // Attach state change and ready listener once the player is loaded
    setTimeout(() => {
        try {
            if (window.YT && window.YT.Player) {
                ytPlayer = new YT.Player('video-iframe', {
                    events: {
                        'onStateChange': onPlayerStateChange,
                        'onReady': (event) => {
                            // Resume from saved progress
                            const savedTime = getVideoProgress(video.id);
                            if (savedTime && savedTime > 5) {
                                event.target.seekTo(savedTime, true);
                            }
                            // Start tracking progress
                            startProgressTracking(video);
                        }
                    }
                });
            }
        } catch (e) {
            console.error("Failed to attach YT Player API:", e);
        }
    }, 1000);
}

function startProgressTracking(video) {
    clearInterval(progressTrackingInterval);
    progressTrackingInterval = setInterval(() => {
        if (ytPlayer && typeof ytPlayer.getCurrentTime === 'function' && typeof ytPlayer.getDuration === 'function') {
            try {
                const currentTime = ytPlayer.getCurrentTime();
                const duration = ytPlayer.getDuration();
                if (duration > 0 && currentTime > 0) {
                    saveVideoProgress(video.id, currentTime, duration, video);
                    // Update notes highlighting synced with active playback seconds
                    updateActiveNoteHighlight(currentTime);
                }
            } catch (e) {
                // API might not be fully ready
            }
        }
    }, 2000);
}

function onPlayerStateChange(event) {
    // YT.PlayerState.ENDED is 0
    if (event.data === 0) {
        // Clear progress tracking on video end
        if (activePlayingVideo) {
            saveVideoProgress(activePlayingVideo.id, 0, 100, activePlayingVideo); // mark as 0/completed
        }
        clearInterval(progressTrackingInterval);
        startAutoplayCountdown();
    }
}

function startAutoplayCountdown() {
    if (!currentPlaylistVideos || currentPlayingIndex === null) return;
    if (currentPlayingIndex + 1 >= currentPlaylistVideos.length) return;
    
    const nextIndex = currentPlayingIndex + 1;
    const nextVideo = currentPlaylistVideos[nextIndex];
    
    const overlay = document.getElementById('autoplay-overlay');
    const titleElem = document.getElementById('autoplay-next-title');
    const countText = document.getElementById('autoplay-countdown-text');
    const circle = document.getElementById('autoplay-progress-circle');
    
    if (!overlay || !titleElem || !countText) return;
    
    titleElem.textContent = nextVideo.title;
    overlay.style.display = 'flex';
    
    autoplayCountdown = 5;
    countText.textContent = autoplayCountdown;
    
    const circumference = 188.5; // 2 * pi * r (r=30)
    if (circle) circle.style.strokeDashoffset = '0';
    
    clearInterval(autoplayInterval);
    clearTimeout(autoplayTimer);
    
    let elapsed = 0;
    const duration = 5000; // 5 seconds countdown
    const intervalTime = 50; // update circular progress every 50ms
    
    autoplayInterval = setInterval(() => {
        elapsed += intervalTime;
        const progress = elapsed / duration;
        
        if (circle) {
            circle.style.strokeDashoffset = circumference * progress;
        }
        
        const secondsLeft = Math.ceil((duration - elapsed) / 1000);
        countText.textContent = Math.max(0, secondsLeft);
        
        if (elapsed >= duration) {
            clearInterval(autoplayInterval);
            triggerNextVideoImmediately();
        }
    }, intervalTime);
}

function cancelAutoplay() {
    clearInterval(autoplayInterval);
    clearTimeout(autoplayTimer);
    
    const overlay = document.getElementById('autoplay-overlay');
    if (overlay) overlay.style.display = 'none';
}

function triggerNextVideoImmediately() {
    clearInterval(autoplayInterval);
    clearTimeout(autoplayTimer);
    
    const overlay = document.getElementById('autoplay-overlay');
    if (overlay) overlay.style.display = 'none';
    
    if (!currentPlaylistVideos || currentPlayingIndex === null) return;
    const nextIndex = currentPlayingIndex + 1;
    
    if (nextIndex < currentPlaylistVideos.length) {
        const rawVideo = currentPlaylistVideos[nextIndex];
        
        // Map fields if the raw video object is different
        const videoId = rawVideo.videoId || rawVideo.id;
        const title = rawVideo.title || 'Untitled Video';
        const channelName = rawVideo.author || rawVideo.channelName || 'YouTube Creator';
        const category = rawVideo.category || 'Playlist Video';
        const lengthSeconds = rawVideo.lengthSeconds || 0;
        const thumbnail = rawVideo.thumbnail || `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;
        
        playVideo({
            id: videoId,
            title: title,
            channelName: channelName,
            category: category,
            publishedDate: rawVideo.publishedDate || new Date(),
            viewCount: rawVideo.viewCount || 0,
            lengthSeconds: lengthSeconds,
            thumbnail: thumbnail
        }, currentPlaylistVideos, nextIndex);
    }
}

function closeVideoPlayer() {
    const modal = document.getElementById('video-modal');
    const iframe = document.getElementById('video-iframe');
    
    if (!modal || !iframe) return;
    
    modal.classList.remove('active');
    iframe.src = '';
    
    // Stop autoplay timers and tracking interval
    cancelAutoplay();
    clearInterval(progressTrackingInterval);
    
    // Refresh grids to update progress tracking visual lines
    renderVideoGallery();
    renderContinueLearning();
}

// 7. VIEW SWITCH & HELPERS
function switchTab(tab) {
    const btnGallery = document.getElementById('btn-tab-gallery');
    const btnChannels = document.getElementById('btn-tab-channels');
    const secGallery = document.getElementById('section-gallery');
    const secChannels = document.getElementById('section-channels');

    if (tab === 'gallery') {
        btnGallery.classList.add('active');
        btnChannels.classList.remove('active');
        secGallery.classList.add('active');
        secChannels.classList.remove('active');
    } else {
        btnGallery.classList.remove('active');
        btnChannels.classList.add('active');
        secGallery.classList.remove('active');
        secChannels.classList.add('active');
    }
}

function formatViews(views) {
    if (!views) return '0 views';
    if (views >= 1000000) {
        return (views / 1000000).toFixed(1).replace(/\.0$/, '') + 'M views';
    }
    if (views >= 1000) {
        return (views / 1000).toFixed(1).replace(/\.0$/, '') + 'K views';
    }
    return views + ' views';
}

function formatDuration(seconds) {
    if (!seconds) return '';
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function formatTimeAgo(date) {
    const seconds = Math.floor((new Date() - date) / 1000);
    let interval = seconds / 31536000;

    if (interval > 1) return Math.floor(interval) + " years ago";
    interval = seconds / 2592000;
    if (interval > 1) return Math.floor(interval) + " months ago";
    interval = seconds / 86400;
    if (interval > 1) return Math.floor(interval) + " days ago";
    interval = seconds / 3600;
    if (interval > 1) return Math.floor(interval) + " hours ago";
    interval = seconds / 60;
    if (interval > 1) return Math.floor(interval) + " minutes ago";
    return "just now";
}

function escapeHTML(str) {
    if (!str) return '';
    return str
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

async function switchToGlobalAndSearch(query) {
    const select = document.getElementById('search-type');
    const input = document.getElementById('gallery-search');
    
    if (select) select.value = 'global';
    if (input) input.value = query;
    
    await executeSearch();
}

async function openPlaylistModal(playlistId, playlistTitle, channelName) {
    const modal = document.getElementById('playlist-modal');
    const titleElem = document.getElementById('playlist-modal-title');
    const authorElem = document.getElementById('playlist-modal-author');
    const loader = document.getElementById('playlist-modal-loader');
    const listContainer = document.getElementById('playlist-videos-list');
    const countBadge = document.getElementById('playlist-count-badge');
    
    if (!modal || !titleElem || !authorElem || !loader || !listContainer) return;
    
    titleElem.textContent = playlistTitle;
    authorElem.textContent = `Created by ${channelName}`;
    countBadge.textContent = 'Loading...';
    
    listContainer.innerHTML = '';
    loader.style.display = 'flex';
    modal.classList.add('active');
    
    // Fetch related playlists in parallel
    fetchRelatedPlaylists(playlistId, playlistTitle, channelName);
    
    try {
        const response = await fetch(`/api/playlist?playlistId=${playlistId}`);
        if (!response.ok) {
            throw new Error(`Server returned HTTP status ${response.status}`);
        }
        const data = await response.json();
        
        loader.style.display = 'none';
        
        if (data && Array.isArray(data.videos)) {
            countBadge.textContent = `${data.videoCount || data.videos.length} Videos`;
            
            if (data.videos.length === 0) {
                listContainer.innerHTML = `<div style="text-align: center; padding: 2rem; color: var(--text-dim);">This playlist is empty.</div>`;
                return;
            }
            
            // Sort playlist videos strictly by playlist index or lesson number
            data.videos.sort((a, b) => {
                const aIdx = a.index !== undefined ? a.index : extractLessonNumber(a.title);
                const bIdx = b.index !== undefined ? b.index : extractLessonNumber(b.title);
                
                const aVal = aIdx !== null ? aIdx : 99999;
                const bVal = bIdx !== null ? bIdx : 99999;
                
                return aVal - bVal;
            });
            
            data.videos.forEach((video, index) => {
                const item = document.createElement('div');
                item.className = 'playlist-video-item';
                item.id = `playlist-video-${index}`;
                
                const durationStr = video.lengthSeconds ? formatDuration(video.lengthSeconds) : '';
                const thumbUrl = `https://img.youtube.com/vi/${video.videoId}/mqdefault.jpg`;
                
                item.onclick = () => {
                    closePlaylistModal();
                    playVideo({
                        id: video.videoId,
                        title: video.title,
                        channelName: video.author || channelName,
                        category: 'Playlist Video',
                        publishedDate: new Date(),
                        viewCount: 0,
                        lengthSeconds: video.lengthSeconds || 0,
                        thumbnail: thumbUrl
                    }, data.videos, index);
                };
                
                item.innerHTML = `
                    <img class="playlist-video-thumb" src="${escapeHTML(thumbUrl)}" alt="${escapeHTML(video.title)} Thumbnail">
                    <div class="playlist-video-details">
                        <div class="playlist-video-title">${escapeHTML(video.title)}</div>
                        <div class="playlist-video-meta">
                            ${durationStr ? `<span><i class="fa-solid fa-clock"></i> ${durationStr}</span>` : ''}
                        </div>
                    </div>
                    <i class="fa-solid fa-circle-play" style="font-size: 1.5rem; color: var(--secondary); margin-left: auto;"></i>
                `;
                listContainer.appendChild(item);
            });
        } else {
            listContainer.innerHTML = `<div style="text-align: center; padding: 2rem; color: var(--text-dim);">Failed to load playlist videos.</div>`;
        }
    } catch (e) {
        console.error("Failed to load playlist:", e);
        loader.style.display = 'none';
        listContainer.innerHTML = `<div style="text-align: center; padding: 2rem; color: var(--text-dim);">Error loading playlist: ${e.message}</div>`;
    }
}

async function fetchRelatedPlaylists(playlistId, playlistTitle, channelName) {
    const section = document.getElementById('related-playlists-section');
    const loader = document.getElementById('related-playlists-loader');
    const grid = document.getElementById('related-playlists-grid');
    
    if (!section || !loader || !grid) return;
    
    section.style.display = 'block';
    loader.style.display = 'block';
    grid.innerHTML = '';
    
    try {
        // Try searching by playlist title first
        let query = playlistTitle;
        // Clean title to remove brackets details, e.g. [Full Album], (Official Version), etc. to get better search matches
        query = query.replace(/[\[\(].*?[\]\)]/g, '').trim();
        if (!query) query = playlistTitle;
        
        let response = await fetch(`/api/search?q=${encodeURIComponent(query)}&page=1`);
        let data = [];
        if (response.ok) {
            data = await response.json();
        }
        
        let playlists = [];
        if (Array.isArray(data)) {
            playlists = data.filter(item => item.type === 'playlist' && item.playlistId !== playlistId);
        }
        
        // If not enough playlists found, fall back to author + "playlist" search
        if (playlists.length < 3 && channelName) {
            const fallbackResponse = await fetch(`/api/search?q=${encodeURIComponent(channelName + ' playlist')}&page=1`);
            if (fallbackResponse.ok) {
                const fallbackData = await fallbackResponse.json();
                if (Array.isArray(fallbackData)) {
                    const fallbackPlaylists = fallbackData.filter(item => 
                        item.type === 'playlist' && 
                        item.playlistId !== playlistId &&
                        !playlists.some(p => p.playlistId === item.playlistId)
                    );
                    playlists = playlists.concat(fallbackPlaylists);
                }
            }
        }
        
        loader.style.display = 'none';
        
        if (playlists.length === 0) {
            grid.innerHTML = `<div style="grid-column: 1 / -1; text-align: center; color: var(--text-dim); font-size: 0.9rem; padding: 1rem 0;">No related playlists found.</div>`;
            return;
        }
        
        // Render up to 6 unique related playlists
        playlists.slice(0, 6).forEach((playlist, index) => {
            const pId = playlist.playlistId;
            const pTitle = playlist.title || 'Untitled Playlist';
            const pAuthor = playlist.author || 'YouTube Creator';
            const pCount = playlist.videoCount || 0;
            const thumbUrl = playlist.playlistThumbnail || (playlist.videos && playlist.videos.length > 0 ? `https://img.youtube.com/vi/${playlist.videos[0].videoId}/hqdefault.jpg` : `https://img.youtube.com/vi/placeholder/hqdefault.jpg`);
            
            const card = document.createElement('div');
            card.className = 'related-playlist-card';
            card.id = `related-playlist-card-${index}`;
            card.onclick = () => {
                // Recursively load the new playlist and update related playlists
                openPlaylistModal(pId, pTitle, pAuthor);
            };
            
            card.innerHTML = `
                <div class="related-playlist-thumb-container">
                    <img src="${escapeHTML(thumbUrl)}" alt="${escapeHTML(pTitle)} Thumbnail" loading="lazy">
                    <span class="related-playlist-count"><i class="fa-solid fa-list"></i> ${pCount}</span>
                </div>
                <div class="related-playlist-info">
                    <div class="related-playlist-title" title="${escapeHTML(pTitle)}">${escapeHTML(pTitle)}</div>
                    <div class="related-playlist-author">${escapeHTML(pAuthor)}</div>
                </div>
            `;
            grid.appendChild(card);
        });
    } catch (e) {
        console.error("Error fetching related playlists:", e);
        loader.style.display = 'none';
        grid.innerHTML = `<div style="grid-column: 1 / -1; text-align: center; color: var(--text-dim); font-size: 0.9rem;">Failed to load related playlists.</div>`;
    }
}

function closePlaylistModal() {
    const modal = document.getElementById('playlist-modal');
    if (modal) modal.classList.remove('active');
}

// --- ADVANCED STUDY MODE CORE LOGIC ---

// 1. Progress Tracking (Continue Learning)
function saveVideoProgress(videoId, currentTime, duration, videoData) {
    if (!videoId) return;
    
    let progressMap = {};
    try {
        const saved = localStorage.getItem('yt_connect_progress');
        if (saved) progressMap = JSON.parse(saved);
    } catch (e) {
        console.error("Error loading progress map", e);
    }
    
    // Update active progress details
    progressMap[videoId] = {
        id: videoId,
        currentTime: currentTime,
        duration: duration,
        percentage: Math.floor((currentTime / duration) * 100),
        lastWatched: Date.now(),
        // Save minimal video details to render cards in Continue Learning section
        title: videoData.title,
        channelName: videoData.channelName,
        category: videoData.category,
        thumbnail: videoData.thumbnail
    };
    
    localStorage.setItem('yt_connect_progress', JSON.stringify(progressMap));
}

function getVideoProgress(videoId) {
    if (!videoId) return null;
    try {
        const saved = localStorage.getItem('yt_connect_progress');
        if (saved) {
            const progressMap = JSON.parse(saved);
            if (progressMap[videoId]) {
                return progressMap[videoId].currentTime;
            }
        }
    } catch (e) {}
    return null;
}

function renderContinueLearning() {
    const tray = document.getElementById('continue-learning-section');
    const grid = document.getElementById('continue-learning-grid');
    if (!tray || !grid) return;
    
    grid.innerHTML = '';
    
    let progressList = [];
    try {
        const saved = localStorage.getItem('yt_connect_progress');
        if (saved) {
            const progressMap = JSON.parse(saved);
            progressList = Object.values(progressMap).filter(item => {
                // Keep videos watched between 3% and 96% (partially watched)
                return item.percentage >= 3 && item.percentage <= 96;
            });
        }
    } catch (e) {
        console.error("Error reading progress list", e);
    }
    
    if (progressList.length === 0) {
        tray.style.display = 'none';
        return;
    }
    
    // Sort recently watched first
    progressList.sort((a, b) => b.lastWatched - a.lastWatched);
    
    // Limit to 4 cards in Continue Learning tray
    progressList.slice(0, 4).forEach((video, index) => {
        const card = document.createElement('div');
        card.className = 'video-card';
        card.id = `continue-card-${index}`;
        
        card.onclick = () => {
            playVideo({
                id: video.id,
                title: video.title,
                channelName: video.channelName,
                category: video.category,
                thumbnail: video.thumbnail,
                publishedDate: new Date(video.lastWatched),
                viewCount: 0
            });
        };
        
        const badgeClass = getBadgeCssClass(video.category);
        
        card.innerHTML = `
            <div class="thumbnail-container">
                <img class="thumbnail-img" src="${escapeHTML(video.thumbnail)}" alt="${escapeHTML(video.title)} Thumbnail" loading="lazy">
                
                <!-- Thin Progress Bar Tracker -->
                <div class="progress-bar-container">
                    <div class="progress-bar-fill" style="width: ${video.percentage}%;"></div>
                </div>
                
                <div class="play-overlay">
                    <i class="fa-solid fa-play play-icon"></i>
                </div>
            </div>
            <div class="video-info">
                <div class="video-meta">
                    <span class="badge ${badgeClass}">${escapeHTML(video.category)}</span>
                    <span style="font-size: 0.75rem; color: var(--primary); font-weight: 700;">${video.percentage}% watched</span>
                </div>
                <h3 class="video-title" title="${escapeHTML(video.title)}">${escapeHTML(video.title)}</h3>
                <span class="channel-name">${escapeHTML(video.channelName)}</span>
            </div>
        `;
        grid.appendChild(card);
    });
    
    tray.style.display = 'block';
}

// 2. Study Notepad Logic (Collapsible notes with Timestamp triggers)
let activePlayingVideo = null;

function loadVideoNotes(videoId) {
    const listContainer = document.getElementById('notes-list');
    if (!listContainer) return;
    
    listContainer.innerHTML = '';
    
    let notes = [];
    try {
        const saved = localStorage.getItem('yt_connect_notes');
        if (saved) {
            const notesMap = JSON.parse(saved);
            notes = notesMap[videoId] || [];
        }
    } catch (e) {}
    
    if (notes.length === 0) {
        listContainer.innerHTML = `<div style="text-align: center; font-size: 0.75rem; color: var(--text-dim); padding: 1rem 0;">No notes saved yet. Type above to add one!</div>`;
        return;
    }
    
    // Sort notes chronologically by timestamp
    notes.sort((a, b) => a.time - b.time);
    
    notes.forEach((note, index) => {
        const item = document.createElement('div');
        item.className = 'study-note-item';
        item.id = `note-item-${index}`;
        
        item.innerHTML = `
            <span class="note-timestamp" onclick="seekVideoTo(${note.time})" title="Click to seek player here">${escapeHTML(formatTime(note.time))}</span>
            <span class="note-text" title="${escapeHTML(note.text)}">${escapeHTML(note.text)}</span>
            <button class="btn-note-delete" onclick="deleteVideoNote('${escapeHTML(videoId)}', ${index})" title="Delete Note">
                <i class="fa-solid fa-trash"></i>
            </button>
        `;
        listContainer.appendChild(item);
    });
}

function saveCurrentVideoNote() {
    const input = document.getElementById('note-input');
    if (!input || !input.value.trim() || !activePlayingVideo) return;
    
    const text = input.value.trim();
    let time = 0;
    
    if (ytPlayer && typeof ytPlayer.getCurrentTime === 'function') {
        try {
            time = ytPlayer.getCurrentTime();
        } catch (e) {
            console.error("Error reading time for notes", e);
        }
    }
    
    let notesMap = {};
    try {
        const saved = localStorage.getItem('yt_connect_notes');
        if (saved) notesMap = JSON.parse(saved);
    } catch (e) {}
    
    const videoId = activePlayingVideo.id;
    if (!notesMap[videoId]) notesMap[videoId] = [];
    
    notesMap[videoId].push({
        time: time,
        text: text
    });
    
    localStorage.setItem('yt_connect_notes', JSON.stringify(notesMap));
    
    input.value = '';
    loadVideoNotes(videoId);
}

function deleteVideoNote(videoId, index) {
    let notesMap = {};
    try {
        const saved = localStorage.getItem('yt_connect_notes');
        if (saved) notesMap = JSON.parse(saved);
    } catch (e) {}
    
    if (notesMap[videoId] && notesMap[videoId][index] !== undefined) {
        notesMap[videoId].splice(index, 1);
        if (notesMap[videoId].length === 0) {
            delete notesMap[videoId];
        }
        localStorage.setItem('yt_connect_notes', JSON.stringify(notesMap));
        loadVideoNotes(videoId);
    }
}

function seekVideoTo(seconds) {
    if (ytPlayer && typeof ytPlayer.seekTo === 'function') {
        try {
            ytPlayer.seekTo(seconds, true);
        } catch (e) {
            console.error("Seeking failed", e);
        }
    }
}

function formatTime(seconds) {
    if (isNaN(seconds) || seconds === null) return '0:00';
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    
    if (hrs > 0) {
        return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function updateActiveNoteHighlight(currentTime) {
    if (!activePlayingVideo) return;
    
    let notes = [];
    try {
        const saved = localStorage.getItem('yt_connect_notes');
        if (saved) {
            const notesMap = JSON.parse(saved);
            notes = notesMap[activePlayingVideo.id] || [];
        }
    } catch (e) {}
    
    if (notes.length === 0) return;
    
    // Sort notes by timestamp ascending (chronological order)
    const sortedNotes = [...notes].sort((a, b) => a.time - b.time);
    
    // Find the note that matches the current playback time
    let activeIdx = -1;
    for (let i = 0; i < sortedNotes.length; i++) {
        if (sortedNotes[i].time <= currentTime) {
            activeIdx = i;
        } else {
            break;
        }
    }
    
    // Reset highlights on all study note elements
    const noteElements = document.querySelectorAll('.study-note-item');
    noteElements.forEach(elem => elem.classList.remove('active-note'));
    
    if (activeIdx !== -1) {
        const activeElem = document.getElementById(`note-item-${activeIdx}`);
        if (activeElem) {
            activeElem.classList.add('active-note');
            // Auto-scroll the active note into view smoothly inside notes wrapper
            activeElem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    }
}
