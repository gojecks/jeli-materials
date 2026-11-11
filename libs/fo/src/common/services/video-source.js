export class VideoSource {
    static get FILE_EXTENSIONS() {
        return /\.(mp4|m4v|webm|ogv|ogg|mov|m3u8)$/i;
    }

    // what a video link is and how to play it: { kind: 'hosted' | 'embed' | 'file' | 'invalid', url }
    static parse(raw) {
        var value = String(raw === undefined || raw === null ? '' : raw).trim();
        if (!value) return null;

        // a bare domain is what people often paste; anything else without a scheme is a path on this site
        var isBareFile = !value.includes('/') && VideoSource.FILE_EXTENSIONS.test(value.split('?')[0]);
        if (/^[\w-]+(\.[\w-]+)+(\/|\?|$)/.test(value) && !isBareFile) {
            value = 'https://' + value;
        }

        if (/^[a-z][a-z\d+.-]*:/i.test(value) && !/^https?:\/\//i.test(value)) {
            return { kind: 'invalid', url: value };
        }

        if (!/^https?:\/\//i.test(value)) {
            return { kind: VideoSource.FILE_EXTENSIONS.test(value.split(/[?#]/)[0]) ? 'file' : 'embed', url: value };
        }

        var link;
        try {
            link = new URL(value);
        } catch (e) {
            return { kind: 'invalid', url: value };
        }

        var hosted = VideoSource._hostedEmbed(link);
        if (hosted) return { kind: 'hosted', url: hosted };
        return { kind: VideoSource.FILE_EXTENSIONS.test(link.pathname) ? 'file' : 'embed', url: value };
    }

    static _hostedEmbed(link) {
        var host = link.hostname.replace(/^(www|m)\./, '');
        var segments = link.pathname.split('/').filter(Boolean);

        if (host === 'youtu.be') return VideoSource._youtube(segments[0], link);
        if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'music.youtube.com') {
            if (link.searchParams.get('v')) return VideoSource._youtube(link.searchParams.get('v'), link);
            if (['embed', 'shorts', 'live', 'v'].includes(segments[0]) && segments[1] && segments[1] !== 'videoseries') {
                return VideoSource._youtube(segments[1], link);
            }
            var list = link.searchParams.get('list');
            return list ? 'https://www.youtube.com/embed/videoseries?list=' + encodeURIComponent(list) : null;
        }

        if (host === 'vimeo.com' && /^\d+$/.test(segments[0] || '')) {
            var hash = segments[1] || link.searchParams.get('h');
            return 'https://player.vimeo.com/video/' + segments[0] + (hash ? '?h=' + encodeURIComponent(hash) : '');
        }
        if (host === 'player.vimeo.com') return link.href;

        if (host === 'dailymotion.com' && segments[0] === 'video' && segments[1]) {
            return 'https://www.dailymotion.com/embed/video/' + encodeURIComponent(segments[1]);
        }
        if (host === 'dai.ly' && segments[0]) {
            return 'https://www.dailymotion.com/embed/video/' + encodeURIComponent(segments[0]);
        }
        if (host === 'loom.com' && segments[0] === 'share' && segments[1]) {
            return 'https://www.loom.com/embed/' + encodeURIComponent(segments[1]);
        }
        if (host === 'drive.google.com' && segments[0] === 'file' && segments[1] === 'd' && segments[2]) {
            return 'https://drive.google.com/file/d/' + encodeURIComponent(segments[2]) + '/preview';
        }

        return null;
    }

    static _youtube(id, link) {
        if (!id) return null;
        var start = VideoSource._seconds(link.searchParams.get('t') || link.searchParams.get('start'));
        return 'https://www.youtube.com/embed/' + encodeURIComponent(id) + (start ? '?start=' + start : '');
    }

    // "90", "90s" or "1h2m3s"
    static _seconds(value) {
        var parts = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(value || '');
        if (!parts) return 0;
        return (+parts[1] || 0) * 3600 + (+parts[2] || 0) * 60 + (+parts[3] || 0);
    }
}
