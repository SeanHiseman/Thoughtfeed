function hslToHex(h, s, l) {
    s /= 100;
    l /= 100;
    const k = n => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return '#' + [f(0), f(8), f(4)].map(x => Math.round(255 * x).toString(16).padStart(2, '0')).join('');
}

// Generates a random vivid rainbow colour (red → purple) suitable for feed avatars.
// Hue 0–300°, saturation 55–80%, lightness 40–60% — naturally avoids the dark/desaturated
// theme palette colours defined in themeProvider.js.
function randomFeedColor() {
    const hue = Math.floor(Math.random() * 301);
    const saturation = 55 + Math.floor(Math.random() * 26);
    const lightness = 40 + Math.floor(Math.random() * 21);
    return hslToHex(hue, saturation, lightness);
}

export default randomFeedColor;
