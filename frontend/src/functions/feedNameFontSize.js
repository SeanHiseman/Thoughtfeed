const feedNameFontSize = (name, vwAvail = 15, pxAvail = 60) => {
    const N = Math.max(1, name?.length || 1);
    return { fontSize: `max(8px, min(var(--medium-text), calc(${(vwAvail / (N * 0.65)).toFixed(2)}vw - ${(pxAvail / (N * 0.65)).toFixed(2)}px)))` };
};

export default feedNameFontSize;
