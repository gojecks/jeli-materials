// plain-CJS package: load the ES module source instead of importing it
const { readFileSync } = require('fs');
const source = readFileSync(__dirname + '/video-source.js', 'utf8').replace(/^export /m, '');
const VideoSource = new Function(source + '; return VideoSource;')();

describe('VideoSource.parse', () => {
    const hosted = url => ({ kind: 'hosted', url });

    it.each([
        ['https://www.youtube.com/watch?v=abc123', 'https://www.youtube.com/embed/abc123'],
        ['https://youtube.com/watch?v=abc123&list=PL1', 'https://www.youtube.com/embed/abc123'],
        ['https://m.youtube.com/watch?v=abc123', 'https://www.youtube.com/embed/abc123'],
        ['https://youtu.be/abc123', 'https://www.youtube.com/embed/abc123'],
        ['https://youtu.be/abc123?t=90', 'https://www.youtube.com/embed/abc123?start=90'],
        ['https://www.youtube.com/watch?v=abc123&t=1m30s', 'https://www.youtube.com/embed/abc123?start=90'],
        ['https://www.youtube.com/shorts/abc123', 'https://www.youtube.com/embed/abc123'],
        ['https://www.youtube.com/live/abc123', 'https://www.youtube.com/embed/abc123'],
        ['https://www.youtube.com/embed/abc123', 'https://www.youtube.com/embed/abc123'],
        ['https://www.youtube.com/playlist?list=PL1', 'https://www.youtube.com/embed/videoseries?list=PL1'],
        ['https://vimeo.com/12345', 'https://player.vimeo.com/video/12345'],
        ['https://vimeo.com/12345/abcd', 'https://player.vimeo.com/video/12345?h=abcd'],
        ['https://player.vimeo.com/video/12345?h=abcd', 'https://player.vimeo.com/video/12345?h=abcd'],
        ['https://www.dailymotion.com/video/x8abc', 'https://www.dailymotion.com/embed/video/x8abc'],
        ['https://dai.ly/x8abc', 'https://www.dailymotion.com/embed/video/x8abc'],
        ['https://www.loom.com/share/abc', 'https://www.loom.com/embed/abc'],
        ['https://drive.google.com/file/d/abc/view?usp=sharing', 'https://drive.google.com/file/d/abc/preview'],
        ['www.youtube.com/watch?v=abc123', 'https://www.youtube.com/embed/abc123'],
        ['  https://youtu.be/abc123  ', 'https://www.youtube.com/embed/abc123']
    ])('converts %s for its player', (raw, url) => {
        expect(VideoSource.parse(raw)).toEqual(hosted(url));
    });

    it.each([
        ['https://cdn.example.com/tour.mp4', 'https://cdn.example.com/tour.mp4'],
        ['https://cdn.example.com/tour.WEBM?token=1', 'https://cdn.example.com/tour.WEBM?token=1'],
        ['https://cdn.example.com/live/stream.m3u8', 'https://cdn.example.com/live/stream.m3u8'],
        ['cdn.example.com/tour.mp4', 'https://cdn.example.com/tour.mp4'],
        ['/assets/tour.mp4', '/assets/tour.mp4'],
        ['assets/tour.mov', 'assets/tour.mov'],
        ['tour.mp4', 'tour.mp4']
    ])('plays %s as a file', (raw, url) => {
        expect(VideoSource.parse(raw)).toEqual({ kind: 'file', url });
    });

    it.each([
        ['https://player.example.com/embed/123', 'https://player.example.com/embed/123'],
        ['https://www.youtube.com/@channel', 'https://www.youtube.com/@channel'],
        ['/embed/tour', '/embed/tour']
    ])('embeds %s as given', (raw, url) => {
        expect(VideoSource.parse(raw)).toEqual({ kind: 'embed', url });
    });

    it.each([
        'javascript:alert(1)',
        'JaVaScRiPt:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'file:///etc/passwd',
        'https://'
    ])('refuses %s', raw => {
        expect(VideoSource.parse(raw).kind).toBe('invalid');
    });

    it.each(['', '   ', null, undefined])('has nothing to play for %s', raw => {
        expect(VideoSource.parse(raw)).toBeNull();
    });
});
