'use strict';
// Hand-drawn vector versions of well-known TV app logos for the layout preview.
// They imitate the look of the originals (colours, shapes, lettering) but are not
// the official brand files. Users can import the official artwork as an own image.
(() => {
  const font = "font-family=\"'Helvetica Neue',Arial,sans-serif\"";
  const svg = (w, h, body) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${body}</svg>`;
  const text = (x, y, size, fill, str, extra = '') =>
    `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" ${font} text-anchor="middle" ${extra}>${str}</text>`;

  const brands = {
    netflix: {
      name: 'Netflix',
      bg: '#000000',
      logo: svg(
        300,
        80,
        `<text x="150" y="68" font-size="86" fill="#e50914" font-family="Impact,'Arial Narrow','Helvetica Neue',sans-serif" font-weight="900" text-anchor="middle" textLength="288" lengthAdjust="spacingAndGlyphs" letter-spacing="2">NETFLIX</text>`,
      ),
      mark: svg(
        64,
        100,
        `<rect x="0" y="0" width="20" height="100" fill="#b1060f"/><rect x="44" y="0" width="20" height="100" fill="#b1060f"/><polygon points="0,0 20,0 64,100 44,100" fill="#e50914"/>`,
      ),
    },
    youtube: {
      name: 'YouTube',
      bg: '#0f0f0f',
      logo: svg(
        250,
        60,
        `<rect x="0" y="6" width="68" height="48" rx="14" fill="#ff0000"/><polygon points="27,19 27,41 47,30" fill="#fff"/>` +
          `<text x="78" y="43" font-size="38" fill="#fff" ${font} font-weight="700" letter-spacing="-1.5" textLength="168" lengthAdjust="spacingAndGlyphs">YouTube</text>`,
      ),
    },
    prime: {
      name: 'Prime Video',
      bg: '#0f171e',
      bg2: '#00a8e1',
      logo: svg(
        240,
        100,
        `<text x="120" y="48" font-size="42" fill="#fff" ${font} font-weight="700" text-anchor="middle" letter-spacing="-1">prime</text>` +
          `<text x="120" y="80" font-size="30" fill="#1a98ff" ${font} font-weight="600" text-anchor="middle">video</text>` +
          `<path d="M60 90 Q 120 108 182 86" stroke="#1a98ff" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M174 78 L186 86 L172 92" stroke="#1a98ff" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
      ),
    },
    disney: {
      name: 'Disney+',
      bg: '#0b1b4a',
      bg2: '#1a3fc9',
      logo: svg(
        260,
        100,
        `<text x="125" y="64" font-size="62" fill="#fff" font-family="'Snell Roundhand','Zapfino','Brush Script MT',cursive" font-style="italic" font-weight="700" text-anchor="middle">Disney</text>` +
          `<text x="224" y="52" font-size="48" fill="#fff" ${font} font-weight="700" text-anchor="middle">+</text>` +
          `<path d="M36 84 Q 130 52 214 70" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" opacity=".85"/>`,
      ),
    },
    spotify: {
      name: 'Spotify',
      bg: '#121212',
      logo: svg(
        270,
        70,
        `<circle cx="35" cy="35" r="33" fill="#1ed760"/>` +
          `<path d="M16 24 Q 36 17 55 27" stroke="#000" stroke-width="5.5" fill="none" stroke-linecap="round"/>` +
          `<path d="M18 36 Q 36 30 52 38" stroke="#000" stroke-width="4.6" fill="none" stroke-linecap="round"/>` +
          `<path d="M20 47 Q 36 42 49 48" stroke="#000" stroke-width="3.8" fill="none" stroke-linecap="round"/>` +
          `<text x="78" y="49" font-size="40" fill="#fff" ${font} font-weight="700" letter-spacing="-1">Spotify</text>`,
      ),
    },
    appletv: {
      name: 'Apple TV+',
      bg: '#000000',
      logo: svg(
        240,
        80,
        `<path d="M40 20c-4 0-8 3-10 3s-6-3-9-3c-6 0-11 6-11 14 0 10 7 20 12 20 3 0 5-2 8-2s5 2 8 2c5 0 9-8 11-13-6-3-8-14 0-19-3-4-6-5-9-5z" fill="#fff" transform="translate(0 4)"/>` +
          `<path d="M36 12c1-4 4-7 8-8 0 4-2 8-6 10z" fill="#fff"/>` +
          `<text x="68" y="60" font-size="48" fill="#fff" ${font} font-weight="600" letter-spacing="-1">tv+</text>`,
      ),
    },
    twitch: {
      name: 'Twitch',
      bg: '#9146ff',
      logo: svg(
        230,
        80,
        `<path d="M6 0h56v40L46 56H34L20 70V56H6z" fill="#fff" transform="translate(4 4) scale(.95)"/><rect x="27" y="17" width="6" height="18" fill="#9146ff"/><rect x="43" y="17" width="6" height="18" fill="#9146ff"/>` +
          `<text x="78" y="55" font-size="44" fill="#fff" ${font} font-weight="800" letter-spacing="-1.5">twitch</text>`,
      ),
    },
    plex: {
      name: 'Plex',
      bg: '#1f2326',
      logo: svg(
        220,
        80,
        `<polygon points="4,6 26,6 50,40 26,74 4,74 28,40" fill="#e5a00d"/>` +
          `<text x="68" y="56" font-size="46" fill="#fff" ${font} font-weight="700" letter-spacing="-1">plex</text>`,
      ),
    },
    dazn: {
      name: 'DAZN',
      bg: '#f2ff3e',
      logo: svg(
        240,
        70,
        `<text x="120" y="58" font-size="62" fill="#0c0c0c" font-family="Impact,'Arial Narrow',sans-serif" font-weight="900" text-anchor="middle" textLength="224" lengthAdjust="spacingAndGlyphs">DAZN</text>`,
      ),
    },
    rtlplus: {
      name: 'RTL+',
      bg: '#0a1233',
      bg2: '#16337a',
      logo: svg(
        240,
        80,
        `<text x="120" y="62" font-size="64" fill="#fff" ${font} font-weight="900" text-anchor="middle" letter-spacing="-2">RTL</text><text x="205" y="44" font-size="46" fill="#ff5a5f" ${font} font-weight="900" text-anchor="middle">+</text>`,
      ),
    },
    joyn: {
      name: 'Joyn',
      bg: '#1b0f4f',
      bg2: '#6c2bd9',
      logo: svg(
        220,
        80,
        `<text x="110" y="62" font-size="66" fill="#fff" ${font} font-weight="800" text-anchor="middle" letter-spacing="-2">joyn</text>`,
      ),
    },
    paramount: {
      name: 'Paramount+',
      bg: '#0064ff',
      bg2: '#0a3fd0',
      logo: svg(
        280,
        90,
        `<path d="M104 30 L140 4 L176 30" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/><circle cx="140" cy="14" r="2.5" fill="#fff"/>` +
          `<text x="135" y="68" font-size="42" fill="#fff" ${font} font-weight="700" text-anchor="middle" letter-spacing="-1">Paramount</text><text x="252" y="60" font-size="40" fill="#fff" ${font} font-weight="700" text-anchor="middle">+</text>`,
      ),
    },
    max: {
      name: 'Max',
      bg: '#002be7',
      bg2: '#5822b4',
      logo: svg(
        200,
        90,
        `<text x="100" y="72" font-size="84" fill="#fff" ${font} font-weight="900" text-anchor="middle" letter-spacing="-4">max</text>`,
      ),
    },
    kodi: {
      name: 'Kodi',
      bg: '#0f1c2b',
      logo: svg(
        220,
        80,
        `<polygon points="12,40 26,12 52,12 66,40 52,68 26,68" fill="#17b2e7"/><polygon points="26,40 33,26 45,26 52,40 45,54 33,54" fill="#0f1c2b"/>` +
          `<text x="78" y="56" font-size="44" fill="#fff" ${font} font-weight="700" letter-spacing="1">KODI</text>`,
      ),
    },
    vlc: {
      name: 'VLC',
      bg: '#ffffff',
      logo: svg(
        220,
        90,
        `<polygon points="38,6 58,6 74,66 22,66" fill="#ff8800"/><rect x="14" y="66" width="68" height="12" rx="3" fill="#cc6d00"/><polygon points="30,30 66,30 70,44 26,44" fill="#fff" opacity=".85"/>` +
          `<text x="152" y="62" font-size="50" fill="#e85d00" ${font} font-weight="800" text-anchor="middle">VLC</text>`,
      ),
    },
    tagesschau: {
      name: 'tagesschau',
      bg: '#00235a',
      logo: svg(
        260,
        70,
        `<rect x="0" y="6" width="58" height="58" rx="8" fill="#fff"/><text x="29" y="50" font-size="40" fill="#00235a" ${font} font-weight="900" text-anchor="middle">t</text>` +
          `<text x="70" y="50" font-size="38" fill="#fff" ${font} font-weight="700" letter-spacing="-1">tagesschau</text>`,
      ),
    },
    sky: {
      name: 'Sky',
      bg: '#06142f',
      bg2: '#0b4aa8',
      logo: svg(
        200,
        90,
        `<text x="100" y="62" font-size="72" fill="#fff" ${font} font-weight="800" text-anchor="middle" letter-spacing="-3">sky</text>` +
          `<rect x="32" y="74" width="136" height="3" fill="#ff6f00"/><rect x="32" y="80" width="136" height="3" fill="#e5006e"/><rect x="32" y="86" width="136" height="3" fill="#6a2cd8"/>`,
      ),
    },
  };
  // Public broadcasters come as the artwork that already ships with the preview.
  const files = {
    ard: { name: 'ARD', bg: '#0b2a5e', src: 'ard-logo.png', cover: 'ard-cover.jpg' },
    zdf: { name: 'ZDF', bg: '#c5560a', src: 'zdf-logo.png', cover: 'zdf-cover.jpg' },
    arte: { name: 'ARTE', bg: '#1d1d1d', src: 'arte-logo.png', cover: 'arte-cover.jpg' },
  };
  const uri = (markup) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup);
  const api = {};
  for (const [key, b] of Object.entries(brands)) {
    api[key] = {
      key,
      name: b.name,
      bg: b.bg,
      bg2: b.bg2 || '',
      src: uri(b.logo),
    };
  }
  for (const [key, f] of Object.entries(files)) {
    api[key] = { key, name: f.name, bg: f.bg, bg2: '', src: f.src, cover: f.cover };
  }
  window.NavaBrands = api;
})();
