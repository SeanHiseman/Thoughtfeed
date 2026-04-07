const SourcesToggle = ({ sources, open, onToggle }) => {
    if (!sources?.length) return null;
    return (
        <button className="lesson-sources-toggle" onClick={onToggle}>
            <span>Sources</span>
            <span className="lesson-sources-chevron">{open ? '▲' : '▼'}</span>
        </button>
    );
};

const SourcesPanel = ({ sources, open }) => {
    if (!sources?.length || !open) return null;
    return (
        <ol className="lesson-sources-list">
            {sources.map((src, i) => (
                <li key={i}>
                    <a href={src.url} target="_blank" rel="noopener noreferrer">{src.title}</a>
                </li>
            ))}
        </ol>
    );
};

export { SourcesPanel, SourcesToggle };
