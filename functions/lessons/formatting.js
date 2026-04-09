const fixTakeawaysOrder = (sections) => {
    if (!Array.isArray(sections)) return sections;
    const takeaways = sections.filter(s => s.type === 'takeaways');
    const rest = sections.filter(s => s.type !== 'takeaways');
    return takeaways.length ? [...rest, ...takeaways] : rest;
};

export { fixTakeawaysOrder };
