const feedNameFontSize = (name, vwAvail = 18, pxAvail = 0) => {
    const N = Math.max(1, name?.length || 1);
    const scaledVw = `${(vwAvail / (N * 0.65)).toFixed(2)}vw`;
    const scaledPx = pxAvail > 0 ? ` - ${(pxAvail / (N * 0.65)).toFixed(2)}px` : '';
    return { fontSize: `max(8px, min(var(--medium-text), calc(${scaledVw}${scaledPx})))` };
};

export default feedNameFontSize;
