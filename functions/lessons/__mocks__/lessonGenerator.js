export const generateLesson = jest.fn().mockResolvedValue({
  title: 'Mock Lesson',
  overview: 'A test lesson',
  sections: [
    { type: 'text', title: 'Introduction', content: 'Introduction content' }
  ],
  concepts: ['concept1', 'concept2']
});

export const generateLessonFromNode = jest.fn().mockResolvedValue({
  title: 'Mock Node Lesson',
  sections: []
});
