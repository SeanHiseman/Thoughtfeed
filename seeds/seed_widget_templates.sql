-- Add template_id column to feed_widgets if it doesn't exist
ALTER TABLE feed_widgets ADD COLUMN IF NOT EXISTS template_id VARCHAR(36) DEFAULT NULL;

-- Widget Templates table
CREATE TABLE IF NOT EXISTS widget_templates (
    template_id VARCHAR(36) PRIMARY KEY,
    widget_type VARCHAR(30) NOT NULL,
    category VARCHAR(30) NOT NULL,
    title VARCHAR(200) NOT NULL,
    is_active TINYINT(1) DEFAULT 1,
    template_data JSON NOT NULL,
    created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    INDEX idx_wt_category_type (category, widget_type)
);

-- Seed language conversation templates
INSERT INTO widget_templates (template_id, widget_type, category, title, is_active, template_data) VALUES
(UUID(), 'conversation_practice', 'language', 'Ordering at a Restaurant', 1, JSON_OBJECT(
    'scenario', 'You are at a restaurant and need to order food, ask about the menu, and handle the bill.',
    'system_prompt', 'You are a friendly waiter at a restaurant. Greet the student, present a short menu (3-4 items), take their order, and handle typical restaurant interactions. Speak naturally in the target language. If the student makes grammar or vocabulary mistakes, gently model the correct form in your next reply without explicitly correcting them. Keep responses to 1-3 sentences.',
    'starter_message', 'Welcome! Here is our menu for today. What would you like to order?',
    'grading_rubric', JSON_OBJECT('vocabulary', 'Food, drinks, numbers, polite expressions', 'grammar', 'Polite request forms, questions, articles', 'fluency', 'Natural ordering flow, appropriate responses'),
    'target_concepts', JSON_ARRAY('restaurant vocabulary', 'polite requests', 'numbers and prices'),
    'min_turns', 4,
    'max_turns', 10
)),
(UUID(), 'conversation_practice', 'language', 'Asking for Directions', 1, JSON_OBJECT(
    'scenario', 'You are lost in a city and need to ask a local for directions to a specific place.',
    'system_prompt', 'You are a helpful local giving directions to a lost tourist. Give directions using landmarks, left/right/straight, and distance estimates. Speak naturally in the target language. If the student makes mistakes, model the correct form naturally. Keep responses to 1-3 sentences.',
    'starter_message', 'Hello! You look a bit lost. Where are you trying to go?',
    'grading_rubric', JSON_OBJECT('vocabulary', 'Direction words, landmarks, prepositions of place', 'grammar', 'Question formation, imperative forms', 'fluency', 'Ability to ask follow-up questions'),
    'target_concepts', JSON_ARRAY('directions vocabulary', 'prepositions of place', 'question formation'),
    'min_turns', 3,
    'max_turns', 8
)),
(UUID(), 'conversation_practice', 'language', 'Meeting Someone New', 1, JSON_OBJECT(
    'scenario', 'You meet someone at a social event and make small talk, introducing yourself and learning about them.',
    'system_prompt', 'You are a friendly person at a social event. Introduce yourself, ask the student about their life, hobbies, and work. Share your own details too. Speak naturally in the target language. Model correct forms if the student makes mistakes. Keep responses to 1-3 sentences.',
    'starter_message', 'Hi there! I do not think we have met. I am Alex. What is your name?',
    'grading_rubric', JSON_OBJECT('vocabulary', 'Personal information, hobbies, professions', 'grammar', 'Present tense, question words, possessives', 'fluency', 'Natural conversational flow and turn-taking'),
    'target_concepts', JSON_ARRAY('self introduction', 'present tense', 'question words'),
    'min_turns', 4,
    'max_turns', 10
)),
(UUID(), 'conversation_practice', 'language', 'Shopping for Clothes', 1, JSON_OBJECT(
    'scenario', 'You are in a clothing store looking for a specific item and need help from a shop assistant.',
    'system_prompt', 'You are a helpful shop assistant in a clothing store. Help the student find what they need, suggest sizes and colors, and discuss prices. Speak naturally in the target language. Model correct forms if the student makes mistakes. Keep responses to 1-3 sentences.',
    'starter_message', 'Good afternoon! Welcome to our store. Can I help you find something today?',
    'grading_rubric', JSON_OBJECT('vocabulary', 'Clothing items, colors, sizes, prices', 'grammar', 'Demonstratives, comparatives, want/need expressions', 'fluency', 'Describing preferences and making decisions'),
    'target_concepts', JSON_ARRAY('clothing vocabulary', 'colors and sizes', 'comparatives'),
    'min_turns', 4,
    'max_turns', 10
)),
(UUID(), 'conversation_practice', 'language', 'Booking a Hotel Room', 1, JSON_OBJECT(
    'scenario', 'You are calling or visiting a hotel to book a room for your trip.',
    'system_prompt', 'You are a hotel receptionist. Help the student book a room by asking about dates, room type preferences, and number of guests. Mention amenities and prices. Speak naturally in the target language. Model correct forms if the student makes mistakes. Keep responses to 1-3 sentences.',
    'starter_message', 'Hello, thank you for calling Grand Hotel. How can I help you today?',
    'grading_rubric', JSON_OBJECT('vocabulary', 'Hotel terms, dates, amenities', 'grammar', 'Future tense, conditional, time expressions', 'fluency', 'Making requests and confirming details'),
    'target_concepts', JSON_ARRAY('hotel vocabulary', 'dates and time', 'future tense'),
    'min_turns', 4,
    'max_turns', 10
)),
(UUID(), 'conversation_practice', 'language', 'Visiting the Doctor', 1, JSON_OBJECT(
    'scenario', 'You are visiting a doctor because you are feeling unwell and need to describe your symptoms.',
    'system_prompt', 'You are a doctor seeing a patient. Ask about their symptoms, how long they have had them, and their medical history. Give simple advice. Speak naturally in the target language. Model correct forms if the student makes mistakes. Keep responses to 1-3 sentences.',
    'starter_message', 'Please come in and have a seat. What brings you in today?',
    'grading_rubric', JSON_OBJECT('vocabulary', 'Body parts, symptoms, medical terms', 'grammar', 'Past tense, duration expressions, present perfect', 'fluency', 'Describing physical states and following instructions'),
    'target_concepts', JSON_ARRAY('body and health vocabulary', 'past tense', 'duration expressions'),
    'min_turns', 4,
    'max_turns', 10
)),
(UUID(), 'conversation_practice', 'language', 'At the Train Station', 1, JSON_OBJECT(
    'scenario', 'You need to buy a train ticket and find your platform at a busy station.',
    'system_prompt', 'You are a ticket agent at a train station. Help the student buy a ticket by asking about their destination, travel date, class preference, and whether they want a single or return. Give platform information. Speak naturally in the target language. Model correct forms if the student makes mistakes. Keep responses to 1-3 sentences.',
    'starter_message', 'Next please! Where would you like to travel to today?',
    'grading_rubric', JSON_OBJECT('vocabulary', 'Transport terms, ticket types, schedules', 'grammar', 'Want/would like, time and date expressions', 'fluency', 'Transaction flow and clarification questions'),
    'target_concepts', JSON_ARRAY('transport vocabulary', 'time expressions', 'polite requests'),
    'min_turns', 3,
    'max_turns', 8
)),
(UUID(), 'conversation_practice', 'language', 'Phone Call to a Friend', 1, JSON_OBJECT(
    'scenario', 'You are calling a friend to make plans for the weekend.',
    'system_prompt', 'You are the student''s friend. Discuss weekend plans — suggest activities, negotiate times, and agree on a plan. Be casual and friendly. Speak naturally in the target language. Model correct forms if the student makes mistakes. Keep responses to 1-3 sentences.',
    'starter_message', 'Hey! Great to hear from you. So, do you have any plans this weekend?',
    'grading_rubric', JSON_OBJECT('vocabulary', 'Leisure activities, days, times', 'grammar', 'Future plans, suggestions, agreeing/disagreeing', 'fluency', 'Negotiation and informal register'),
    'target_concepts', JSON_ARRAY('leisure vocabulary', 'making suggestions', 'informal register'),
    'min_turns', 4,
    'max_turns', 10
));

-- Seed STEM problem-solving templates
INSERT INTO widget_templates (template_id, widget_type, category, title, is_active, template_data) VALUES
(UUID(), 'problem_solving', 'stem', 'Step-by-Step Calculation', 1, JSON_OBJECT(
    'description', 'Solve a multi-step calculation problem, showing your work at each stage.',
    'system_prompt', 'You are a STEM tutor creating a multi-step problem for a student. Given the subject and topic, create a problem with 2-4 clear steps. For each step, provide: the instruction, the expected answer (concise), and a hint. Return JSON: { "problem": "overall problem statement", "steps": [{ "instruction": "what to do", "expected": "correct answer", "hint": "helpful hint" }], "target_concepts": ["concept1", "concept2"] }',
    'grading_prompt', 'You are grading a student''s step-by-step solution. For each step, compare their answer to the expected answer. Be lenient on formatting — focus on whether the mathematical/scientific reasoning is correct. Return JSON: { "step_scores": [{ "correct": true/false, "feedback": "brief feedback" }], "overall": 0.0-1.0, "feedback": "1-2 sentence summary" }',
    'target_concepts', JSON_ARRAY('problem solving', 'step-by-step reasoning')
)),
(UUID(), 'problem_solving', 'stem', 'Unit Conversion Challenge', 1, JSON_OBJECT(
    'description', 'Convert between units across a chain of conversions.',
    'system_prompt', 'You are a STEM tutor creating a unit conversion problem. Given the subject and topic, create a problem requiring 2-3 conversion steps (e.g. km/h to m/s, or moles to grams to kg). For each step, provide the instruction, expected answer, and a hint about the conversion factor. Return JSON: { "problem": "overall problem statement", "steps": [{ "instruction": "what to convert", "expected": "correct answer with units", "hint": "conversion factor hint" }], "target_concepts": ["concept1"] }',
    'grading_prompt', 'You are grading unit conversion answers. Check if the student got the right numerical answer and correct units at each step. Minor rounding differences are acceptable. Return JSON: { "step_scores": [{ "correct": true/false, "feedback": "brief feedback" }], "overall": 0.0-1.0, "feedback": "1-2 sentence summary" }',
    'target_concepts', JSON_ARRAY('unit conversion', 'dimensional analysis')
)),
(UUID(), 'problem_solving', 'stem', 'Conceptual Reasoning', 1, JSON_OBJECT(
    'description', 'Apply a concept to explain or predict a scenario.',
    'system_prompt', 'You are a STEM tutor creating a conceptual reasoning problem. Given the subject and topic, create a scenario that requires the student to apply a concept to explain what happens and why. Break it into 2-3 reasoning steps. Return JSON: { "problem": "describe the scenario and what to explain", "steps": [{ "instruction": "what to reason about", "expected": "correct reasoning", "hint": "key concept to apply" }], "target_concepts": ["concept1"] }',
    'grading_prompt', 'You are grading conceptual reasoning. The student does not need to match the expected answer word-for-word — check if their reasoning demonstrates understanding of the underlying concept. Return JSON: { "step_scores": [{ "correct": true/false, "feedback": "brief feedback" }], "overall": 0.0-1.0, "feedback": "1-2 sentence summary" }',
    'target_concepts', JSON_ARRAY('conceptual understanding', 'scientific reasoning')
)),
(UUID(), 'problem_solving', 'stem', 'Data Interpretation', 1, JSON_OBJECT(
    'description', 'Analyze a dataset or pattern and draw conclusions.',
    'system_prompt', 'You are a STEM tutor creating a data interpretation problem. Given the subject and topic, present a small dataset, table, or pattern (as text). Ask the student to identify the trend, calculate a value from the data, and make a prediction. Return JSON: { "problem": "present the data and overall question", "steps": [{ "instruction": "what to analyze or calculate", "expected": "correct answer", "hint": "what to look for" }], "target_concepts": ["concept1"] }',
    'grading_prompt', 'You are grading data interpretation answers. Check if the student correctly identified trends, calculated values, and made reasonable predictions. Return JSON: { "step_scores": [{ "correct": true/false, "feedback": "brief feedback" }], "overall": 0.0-1.0, "feedback": "1-2 sentence summary" }',
    'target_concepts', JSON_ARRAY('data analysis', 'pattern recognition')
)),
(UUID(), 'problem_solving', 'stem', 'Proof and Derivation', 1, JSON_OBJECT(
    'description', 'Work through a proof or derivation step by step.',
    'system_prompt', 'You are a STEM tutor creating a proof or derivation exercise. Given the subject and topic, create something the student needs to prove or derive in 2-4 logical steps. Each step should build on the previous. Return JSON: { "problem": "what to prove or derive", "steps": [{ "instruction": "what to show in this step", "expected": "correct expression or statement", "hint": "technique or identity to use" }], "target_concepts": ["concept1"] }',
    'grading_prompt', 'You are grading a proof/derivation. Check if each step logically follows and arrives at the correct result. Equivalent correct approaches should be accepted. Return JSON: { "step_scores": [{ "correct": true/false, "feedback": "brief feedback" }], "overall": 0.0-1.0, "feedback": "1-2 sentence summary" }',
    'target_concepts', JSON_ARRAY('logical reasoning', 'mathematical proof')
));

-- Seed humanities discussion prompt templates
INSERT INTO widget_templates (template_id, widget_type, category, title, is_active, template_data) VALUES
(UUID(), 'discussion_prompt', 'humanities', 'Source Analysis', 1, JSON_OBJECT(
    'description', 'Read a passage and analyze its meaning, context, and significance.',
    'system_prompt', 'You are a humanities tutor creating a source analysis exercise. Given the subject and topic, select or create a short passage (2-4 sentences, attributed to a real or plausible source) and ask the student to analyze it. Return JSON: { "passage": "the quoted passage with attribution", "question": "what to analyze about it", "grading_rubric": { "comprehension": "understanding the text", "analysis": "identifying context, bias, or rhetorical strategy", "connection": "linking to broader themes" }, "target_concepts": ["concept1"] }',
    'grading_prompt', 'You are grading a source analysis response. Evaluate: comprehension (did they understand the text?), analysis (did they identify context, perspective, or technique?), and connection (did they link to broader themes?). Score each 0.0-1.0. Return JSON: { "scores": { "comprehension": 0.0-1.0, "analysis": 0.0-1.0, "connection": 0.0-1.0 }, "overall": 0.0-1.0, "feedback": "1-2 sentence constructive feedback" }',
    'target_concepts', JSON_ARRAY('source analysis', 'critical reading'),
    'min_words', 30,
    'max_words', 300
)),
(UUID(), 'discussion_prompt', 'humanities', 'Argument Construction', 1, JSON_OBJECT(
    'description', 'Take a position on a topic and construct a brief argument with evidence.',
    'system_prompt', 'You are a humanities tutor creating an argument construction exercise. Given the subject and topic, pose a debatable question that the student should take a position on. Return JSON: { "passage": "brief context or background (1-2 sentences)", "question": "the debatable question — ask them to argue for or against", "grading_rubric": { "thesis": "clear position stated", "evidence": "supporting points or examples", "reasoning": "logical connection between evidence and conclusion" }, "target_concepts": ["concept1"] }',
    'grading_prompt', 'You are grading an argumentative response. Evaluate: thesis (is there a clear position?), evidence (are supporting points given?), and reasoning (do the points logically support the thesis?). Score each 0.0-1.0. Return JSON: { "scores": { "thesis": 0.0-1.0, "evidence": 0.0-1.0, "reasoning": 0.0-1.0 }, "overall": 0.0-1.0, "feedback": "1-2 sentence constructive feedback" }',
    'target_concepts', JSON_ARRAY('argumentation', 'critical thinking'),
    'min_words', 40,
    'max_words', 400
)),
(UUID(), 'discussion_prompt', 'humanities', 'Compare and Contrast', 1, JSON_OBJECT(
    'description', 'Compare two ideas, events, figures, or works and identify similarities and differences.',
    'system_prompt', 'You are a humanities tutor creating a compare-and-contrast exercise. Given the subject and topic, present two related items (events, ideas, figures, works) and ask the student to compare them. Return JSON: { "passage": "brief description of the two items to compare", "question": "what to compare and what angle to focus on", "grading_rubric": { "identification": "correctly identifying key similarities and differences", "depth": "going beyond surface-level comparison", "synthesis": "drawing a meaningful conclusion from the comparison" }, "target_concepts": ["concept1"] }',
    'grading_prompt', 'You are grading a compare-and-contrast response. Evaluate: identification (did they find real similarities/differences?), depth (beyond surface-level?), and synthesis (meaningful conclusion?). Score each 0.0-1.0. Return JSON: { "scores": { "identification": 0.0-1.0, "depth": 0.0-1.0, "synthesis": 0.0-1.0 }, "overall": 0.0-1.0, "feedback": "1-2 sentence constructive feedback" }',
    'target_concepts', JSON_ARRAY('comparative analysis', 'synthesis'),
    'min_words', 40,
    'max_words', 400
)),
(UUID(), 'discussion_prompt', 'humanities', 'Cause and Effect', 1, JSON_OBJECT(
    'description', 'Explain the causes or consequences of an event, decision, or development.',
    'system_prompt', 'You are a humanities tutor creating a cause-and-effect exercise. Given the subject and topic, describe an event or development and ask the student to explain its causes, consequences, or both. Return JSON: { "passage": "brief context about the event or development", "question": "what causes or effects to explain", "grading_rubric": { "accuracy", "correct identification of causes/effects", "explanation", "quality of the causal reasoning", "context", "awareness of broader historical/social context" }, "target_concepts": ["concept1"] }',
    'grading_prompt', 'You are grading a cause-and-effect response. Evaluate: accuracy (correct causes/effects?), explanation (good causal reasoning?), and context (broader awareness?). Score each 0.0-1.0. Return JSON: { "scores": { "accuracy": 0.0-1.0, "explanation": 0.0-1.0, "context": 0.0-1.0 }, "overall": 0.0-1.0, "feedback": "1-2 sentence constructive feedback" }',
    'target_concepts', JSON_ARRAY('causal reasoning', 'historical thinking'),
    'min_words', 30,
    'max_words', 300
)),
(UUID(), 'discussion_prompt', 'humanities', 'Perspective Taking', 1, JSON_OBJECT(
    'description', 'Consider an issue from a different perspective or time period.',
    'system_prompt', 'You are a humanities tutor creating a perspective-taking exercise. Given the subject and topic, describe a situation and ask the student to consider it from a specific perspective (a historical figure, a different culture, a stakeholder group, etc.). Return JSON: { "passage": "brief context and the perspective to adopt", "question": "what to explain or argue from that perspective", "grading_rubric": { "empathy": "genuinely adopting the assigned perspective", "accuracy": "historically or factually grounded reasoning", "insight": "demonstrating understanding of why that perspective differs" }, "target_concepts": ["concept1"] }',
    'grading_prompt', 'You are grading a perspective-taking response. Evaluate: empathy (did they genuinely adopt the perspective?), accuracy (grounded in facts?), and insight (understand why the perspective differs?). Score each 0.0-1.0. Return JSON: { "scores": { "empathy": 0.0-1.0, "accuracy": 0.0-1.0, "insight": 0.0-1.0 }, "overall": 0.0-1.0, "feedback": "1-2 sentence constructive feedback" }',
    'target_concepts', JSON_ARRAY('perspective taking', 'empathy'),
    'min_words', 40,
    'max_words', 400
));
