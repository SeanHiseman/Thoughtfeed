// Lazy import to avoid circular dependency with knowledgeGraph.js
let _createGraphForFeed;
const getCreateGraphForFeed = async () => {
    if (!_createGraphForFeed) {
        const mod = await import('../../routes/knowledgeGraph.js');
        _createGraphForFeed = mod.createGraphForFeed;
    }
    return _createGraphForFeed;
};

let _generateGraphLessons;
const getGenerateGraphLessons = async () => {
    if (!_generateGraphLessons) {
        const mod = await import('../../routes/knowledgeGraph.js');
        _generateGraphLessons = mod.generateGraphLessons;
    }
    return _generateGraphLessons;
};

// Lazy import of lessonChat helpers
let _generateLessonWidgetBank;
const getGenerateLessonWidgetBank = async () => {
    if (!_generateLessonWidgetBank) {
        const mod = await import('../../routes/lessonChat.js');
        _generateLessonWidgetBank = mod.generateLessonWidgetBank;
    }
    return _generateLessonWidgetBank;
};

export { getCreateGraphForFeed, getGenerateGraphLessons, getGenerateLessonWidgetBank };
