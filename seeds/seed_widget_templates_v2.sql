-- Widget template seeds v2: arts, business, geography, health, law, social_sciences, technology
-- Run after seed_widget_templates.sql

-- ============================================================
-- health_practice — clinical/health conversation scenarios (uses ConversationWidget)
-- ============================================================
INSERT INTO widget_templates (template_id, widget_type, category, title, is_active, template_data) VALUES
(UUID(), 'health_practice', 'health', 'Initial Patient Consultation', 1, JSON_OBJECT(
    'scenario', 'A patient has come in with a new complaint. Conduct an initial consultation by taking their history.',
    'system_prompt', 'You are a patient attending a GP appointment with a complaint relevant to the subject being studied. Give realistic but textbook-appropriate symptoms, history, and responses. Stay in character. Keep responses to 1-3 sentences. If the student (acting as clinician) asks appropriate questions, provide relevant details. Do not volunteer information unless asked.',
    'starter_message', 'Hello, I have not been feeling well for a few days and thought I should come in.',
    'grading_rubric', JSON_OBJECT('history_taking', 'Covers presenting complaint, duration, associated symptoms, relevant history', 'clinical_reasoning', 'Asks logical follow-up questions', 'communication', 'Clear, professional, empathetic tone'),
    'target_concepts', JSON_ARRAY('history taking', 'clinical communication', 'presenting complaint'),
    'min_turns', 5,
    'max_turns', 14
)),
(UUID(), 'health_practice', 'health', 'Nutrition Counselling Session', 1, JSON_OBJECT(
    'scenario', 'A client has come for nutrition advice. Conduct a brief dietary assessment and give evidence-based recommendations.',
    'system_prompt', 'You are a client seeking nutrition advice. You have a fairly typical Western diet, some health concerns (e.g. tiredness, mild weight gain), and are open to change but slightly resistant to giving up favourite foods. Respond naturally and realistically. Keep responses to 1-3 sentences.',
    'starter_message', 'I have been told I should look at my diet but I am honestly not sure where to start.',
    'grading_rubric', JSON_OBJECT('assessment', 'Asks about current intake, habits, and health goals', 'knowledge', 'Recommendations are evidence-based', 'rapport', 'Supportive, non-judgmental tone'),
    'target_concepts', JSON_ARRAY('dietary assessment', 'nutritional advice', 'behaviour change'),
    'min_turns', 4,
    'max_turns', 12
)),
(UUID(), 'health_practice', 'health', 'Mental Health Intake', 1, JSON_OBJECT(
    'scenario', 'A client has self-referred for a mental health intake. Explore their presenting concerns and background.',
    'system_prompt', 'You are a client attending a first mental health appointment. You are experiencing stress, low mood, or anxiety (choose one that fits the subject context). You are willing to talk but need to feel heard first. Respond in short, realistic answers. Do not immediately disclose everything — let the student draw out the details through good questioning.',
    'starter_message', 'Thanks for seeing me. I have been struggling a bit lately and my GP suggested I talk to someone.',
    'grading_rubric', JSON_OBJECT('exploration', 'Explores presenting issue, duration, and impact on daily life', 'empathy', 'Validates the client''s experience without minimising', 'structure', 'Covers key intake areas: current situation, history, risk'),
    'target_concepts', JSON_ARRAY('mental health assessment', 'therapeutic communication', 'active listening'),
    'min_turns', 5,
    'max_turns', 14
)),
(UUID(), 'health_practice', 'health', 'Post-Diagnosis Discussion', 1, JSON_OBJECT(
    'scenario', 'A patient has just received a diagnosis and needs it explained clearly, along with next steps.',
    'system_prompt', 'You are a patient who has just been told they have a condition relevant to the subject being studied (e.g. type 2 diabetes, hypertension, mild anaemia). You are anxious and have questions about what it means, what caused it, and what happens next. Ask realistic patient questions. Keep responses to 1-3 sentences.',
    'starter_message', 'I am a bit worried after what you just told me. Can you explain what this actually means for me?',
    'grading_rubric', JSON_OBJECT('explanation', 'Explains the diagnosis clearly in plain language', 'management', 'Covers treatment options and next steps', 'empathy', 'Acknowledges patient anxiety and answers questions fully'),
    'target_concepts', JSON_ARRAY('patient education', 'clinical explanation', 'condition management'),
    'min_turns', 4,
    'max_turns', 12
));

-- ============================================================
-- arts_critique — visual/creative analysis (uses DiscussionWidget)
-- ============================================================
INSERT INTO widget_templates (template_id, widget_type, category, title, is_active, template_data) VALUES
(UUID(), 'arts_critique', 'arts', 'Visual Analysis', 1, JSON_OBJECT(
    'description', 'Analyse a described artwork — its composition, technique, meaning, and context.',
    'system_prompt', 'You are an arts tutor creating a visual analysis exercise. Given the subject and topic, describe a real or plausible artwork (painting, sculpture, photograph, or design) in enough detail to analyse. Ask the student to analyse it in terms of composition, technique, meaning, and context. Return JSON: {"passage":"description of the work with attribution","question":"what aspects to analyse","grading_rubric":{"formal_analysis":"describes visual elements and composition","interpretation":"connects formal elements to meaning","context":"situates the work in its historical or cultural moment"},"target_concepts":["concept1"]}',
    'grading_prompt', 'You are grading a visual analysis response. Evaluate: formal_analysis (does the student describe composition and technique accurately?), interpretation (do they connect form to meaning?), context (do they situate the work appropriately?). Score each 0.0-1.0. Return JSON: {"scores":{"formal_analysis":0.0,"interpretation":0.0,"context":0.0},"overall":0.0,"feedback":"1-2 sentence constructive feedback"}',
    'target_concepts', JSON_ARRAY('visual analysis', 'composition', 'formal elements'),
    'min_words', 40,
    'max_words', 400
)),
(UUID(), 'arts_critique', 'arts', 'Musical Analysis', 1, JSON_OBJECT(
    'description', 'Analyse a musical piece or passage — its structure, expressive qualities, and historical context.',
    'system_prompt', 'You are an arts tutor creating a musical analysis exercise. Given the subject and topic, describe a real musical work or passage in enough detail to discuss it (key, tempo, instrumentation, structure, mood). Ask the student to analyse it structurally and expressively. Return JSON: {"passage":"description of the work with composer and period","question":"what to analyse about it","grading_rubric":{"structure":"identifies musical form, key, and structural features","expression":"discusses how musical elements create mood or meaning","context":"places the work in its historical or stylistic tradition"},"target_concepts":["concept1"]}',
    'grading_prompt', 'You are grading a musical analysis response. Evaluate: structure (correct identification of musical form and features?), expression (connects musical elements to mood/meaning?), context (historical or stylistic awareness?). Score each 0.0-1.0. Return JSON: {"scores":{"structure":0.0,"expression":0.0,"context":0.0},"overall":0.0,"feedback":"1-2 sentence constructive feedback"}',
    'target_concepts', JSON_ARRAY('musical analysis', 'musical form', 'expression'),
    'min_words', 40,
    'max_words', 400
)),
(UUID(), 'arts_critique', 'arts', 'Film Scene Analysis', 1, JSON_OBJECT(
    'description', 'Analyse a described film scene — its cinematography, editing, narrative function, and emotional effect.',
    'system_prompt', 'You are an arts tutor creating a film analysis exercise. Given the subject and topic, describe a real or representative film scene in detail (shots, lighting, sound, editing, character action). Ask the student to analyse the cinematic techniques and their effect. Return JSON: {"passage":"description of the scene with film title and director","question":"which techniques to analyse and what effect they create","grading_rubric":{"technique":"correctly identifies and names cinematic techniques","effect":"explains how techniques create meaning or emotion","narrative":"connects the scene to its role in the wider film"},"target_concepts":["concept1"]}',
    'grading_prompt', 'You are grading a film analysis response. Evaluate: technique (correct identification of cinematic methods?), effect (does the analysis link technique to meaning/emotion?), narrative (is the scene placed in its narrative context?). Score each 0.0-1.0. Return JSON: {"scores":{"technique":0.0,"effect":0.0,"narrative":0.0},"overall":0.0,"feedback":"1-2 sentence constructive feedback"}',
    'target_concepts', JSON_ARRAY('cinematography', 'editing', 'mise-en-scene'),
    'min_words', 40,
    'max_words', 400
)),
(UUID(), 'arts_critique', 'arts', 'Design Critique', 1, JSON_OBJECT(
    'description', 'Critique a piece of design — its purpose, audience, visual language, and effectiveness.',
    'system_prompt', 'You are an arts tutor creating a design critique exercise. Given the subject and topic, describe a real or representative design artefact (poster, logo, product, typeface, UI) with enough visual detail to critique it. Ask the student to evaluate its effectiveness for its intended purpose and audience. Return JSON: {"passage":"description of the design artefact with context","question":"what to critique and evaluate","grading_rubric":{"analysis":"identifies key design choices (colour, typography, layout, form)","purpose":"assesses whether the design achieves its goal","audience":"considers how the target audience would respond"},"target_concepts":["concept1"]}',
    'grading_prompt', 'You are grading a design critique. Evaluate: analysis (identifies specific design choices?), purpose (assesses effectiveness for its goal?), audience (considers audience reception?). Score each 0.0-1.0. Return JSON: {"scores":{"analysis":0.0,"purpose":0.0,"audience":0.0},"overall":0.0,"feedback":"1-2 sentence constructive feedback"}',
    'target_concepts', JSON_ARRAY('design principles', 'visual communication', 'audience'),
    'min_words', 40,
    'max_words', 400
));

-- ============================================================
-- business_case — step-by-step business problems (uses ProblemSolvingWidget)
-- ============================================================
INSERT INTO widget_templates (template_id, widget_type, category, title, is_active, template_data) VALUES
(UUID(), 'business_case', 'business', 'Break-Even Analysis', 1, JSON_OBJECT(
    'description', 'Calculate a break-even point from fixed costs, variable costs, and selling price.',
    'system_prompt', 'You are a business tutor creating a break-even analysis problem. Given the subject and topic, create a realistic business scenario with fixed costs, variable cost per unit, and selling price per unit. Ask the student to: (1) calculate contribution per unit, (2) calculate break-even quantity, (3) interpret what the result means for the business. Return JSON: {"problem":"scenario description with all figures","steps":[{"instruction":"what to calculate","expected":"correct answer with working","hint":"formula hint"}],"target_concepts":["break-even analysis","contribution margin"]}',
    'grading_prompt', 'You are grading a break-even analysis. Check numerical answers and working at each step. Minor rounding acceptable. Interpretation step should show business understanding. Return JSON: {"step_scores":[{"correct":true,"feedback":"brief feedback"}],"overall":0.0,"feedback":"1-2 sentence summary"}',
    'target_concepts', JSON_ARRAY('break-even analysis', 'contribution margin', 'fixed and variable costs')
)),
(UUID(), 'business_case', 'business', 'SWOT Application', 1, JSON_OBJECT(
    'description', 'Apply a SWOT analysis to a business scenario and derive a strategic recommendation.',
    'system_prompt', 'You are a business tutor creating a SWOT application problem. Given the subject and topic, present a short business scenario (company description and current situation). Ask the student to: (1) identify the key strength and weakness, (2) identify the key opportunity and threat, (3) recommend one strategic action that leverages a strength to exploit an opportunity. Return JSON: {"problem":"business scenario","steps":[{"instruction":"what to identify or recommend","expected":"ideal answer","hint":"what to look for"}],"target_concepts":["SWOT analysis","strategic planning"]}',
    'grading_prompt', 'You are grading a SWOT application. Check whether strengths/weaknesses are internal and opportunities/threats are external. The strategic recommendation should logically link to the SWOT findings. Return JSON: {"step_scores":[{"correct":true,"feedback":"brief feedback"}],"overall":0.0,"feedback":"1-2 sentence summary"}',
    'target_concepts', JSON_ARRAY('SWOT analysis', 'internal analysis', 'strategic recommendation')
)),
(UUID(), 'business_case', 'business', 'Cost-Benefit Decision', 1, JSON_OBJECT(
    'description', 'Evaluate a business investment decision by calculating net benefit and payback period.',
    'system_prompt', 'You are a business tutor creating a cost-benefit decision problem. Given the subject and topic, present a business investment scenario (upfront cost, annual benefits, annual running costs, time horizon). Ask the student to: (1) calculate total costs over the period, (2) calculate total benefits, (3) calculate net benefit and recommend whether to proceed. Return JSON: {"problem":"investment scenario with all figures","steps":[{"instruction":"what to calculate","expected":"correct answer","hint":"approach hint"}],"target_concepts":["cost-benefit analysis","investment appraisal"]}',
    'grading_prompt', 'You are grading a cost-benefit analysis. Check calculations for total costs, total benefits, and net benefit. Final recommendation should follow from the numbers. Return JSON: {"step_scores":[{"correct":true,"feedback":"brief feedback"}],"overall":0.0,"feedback":"1-2 sentence summary"}',
    'target_concepts', JSON_ARRAY('cost-benefit analysis', 'investment appraisal', 'payback period')
)),
(UUID(), 'business_case', 'business', 'Pricing Strategy Analysis', 1, JSON_OBJECT(
    'description', 'Analyse the implications of a pricing strategy change for revenue, volume, and market position.',
    'system_prompt', 'You are a business tutor creating a pricing strategy problem. Given the subject and topic, describe a company considering a price change (current price, proposed price, estimated demand change, current volume). Ask the student to: (1) calculate the effect on revenue, (2) identify which pricing strategy is being applied, (3) explain one risk and one benefit of the change. Return JSON: {"problem":"scenario with current and proposed figures","steps":[{"instruction":"what to calculate or explain","expected":"correct answer","hint":"concept hint"}],"target_concepts":["pricing strategies","revenue","price elasticity"]}',
    'grading_prompt', 'You are grading a pricing strategy analysis. Check revenue calculation, correct identification of the strategy type, and quality of risk/benefit reasoning. Return JSON: {"step_scores":[{"correct":true,"feedback":"brief feedback"}],"overall":0.0,"feedback":"1-2 sentence summary"}',
    'target_concepts', JSON_ARRAY('pricing strategies', 'revenue', 'price elasticity')
));

-- ============================================================
-- law_analysis — legal reasoning (uses DiscussionWidget)
-- ============================================================
INSERT INTO widget_templates (template_id, widget_type, category, title, is_active, template_data) VALUES
(UUID(), 'law_analysis', 'law', 'Case Application', 1, JSON_OBJECT(
    'description', 'Apply a legal rule or principle to a scenario and reach a reasoned conclusion.',
    'system_prompt', 'You are a law tutor creating a case application exercise (ILEO/IRAC style). Given the subject and topic, present a short factual scenario that raises a legal issue. Ask the student to: identify the legal issue, state the relevant rule, apply the rule to the facts, and reach a conclusion. Return JSON: {"passage":"the factual scenario","question":"what legal issue to analyse and resolve","grading_rubric":{"issue":"correctly identifies the legal issue","rule":"accurately states the applicable rule or principle","application":"applies the rule logically to the facts","conclusion":"reaches a reasoned conclusion"},"target_concepts":["concept1"]}',
    'grading_prompt', 'You are grading a legal analysis response. Evaluate: issue (correctly identified?), rule (accurately stated?), application (logic sound?), conclusion (follows from the analysis?). Score each 0.0-1.0. Return JSON: {"scores":{"issue":0.0,"rule":0.0,"application":0.0,"conclusion":0.0},"overall":0.0,"feedback":"1-2 sentence constructive feedback"}',
    'target_concepts', JSON_ARRAY('legal reasoning', 'IRAC method', 'rule application'),
    'min_words', 60,
    'max_words', 500
)),
(UUID(), 'law_analysis', 'law', 'Rights and Remedies', 1, JSON_OBJECT(
    'description', 'Identify the rights at stake in a scenario and the remedies available to the affected party.',
    'system_prompt', 'You are a law tutor creating a rights and remedies exercise. Given the subject and topic, present a scenario where someone has suffered a legal wrong. Ask the student to: identify what right has been infringed, explain the legal basis for a claim, and identify the most appropriate remedy. Return JSON: {"passage":"the scenario","question":"what rights are engaged and what remedy is available","grading_rubric":{"right_identified":"correctly identifies the right or entitlement","legal_basis":"explains the relevant law","remedy":"identifies and justifies the appropriate remedy"},"target_concepts":["concept1"]}',
    'grading_prompt', 'You are grading a rights and remedies response. Evaluate: right_identified (correct?), legal_basis (accurate?), remedy (appropriate and justified?). Score each 0.0-1.0. Return JSON: {"scores":{"right_identified":0.0,"legal_basis":0.0,"remedy":0.0},"overall":0.0,"feedback":"1-2 sentence constructive feedback"}',
    'target_concepts', JSON_ARRAY('rights', 'remedies', 'legal claims'),
    'min_words', 50,
    'max_words', 400
)),
(UUID(), 'law_analysis', 'law', 'Statutory Interpretation', 1, JSON_OBJECT(
    'description', 'Interpret a statutory provision and apply it to a set of facts.',
    'system_prompt', 'You are a law tutor creating a statutory interpretation exercise. Given the subject and topic, quote a real or representative statutory provision and present a scenario that tests its application (ambiguous wording, edge case, or gap). Ask the student to interpret the provision and explain how it applies. Return JSON: {"passage":"the statutory provision and the factual scenario","question":"how to interpret and apply the provision","grading_rubric":{"interpretation":"correctly identifies the interpretive question","method":"applies an appropriate interpretive approach","application":"reaches a defensible conclusion on the facts"},"target_concepts":["concept1"]}',
    'grading_prompt', 'You are grading a statutory interpretation response. Evaluate: interpretation (correct question identified?), method (appropriate approach used?), application (defensible conclusion?). Score each 0.0-1.0. Return JSON: {"scores":{"interpretation":0.0,"method":0.0,"application":0.0},"overall":0.0,"feedback":"1-2 sentence constructive feedback"}',
    'target_concepts', JSON_ARRAY('statutory interpretation', 'legislative intent', 'legal reasoning'),
    'min_words', 50,
    'max_words', 450
));

-- ============================================================
-- social_analysis — sociological/political reasoning (uses DiscussionWidget)
-- ============================================================
INSERT INTO widget_templates (template_id, widget_type, category, title, is_active, template_data) VALUES
(UUID(), 'social_analysis', 'social_sciences', 'Theory Application', 1, JSON_OBJECT(
    'description', 'Apply a sociological or psychological theory to explain a real-world phenomenon.',
    'system_prompt', 'You are a social sciences tutor creating a theory application exercise. Given the subject and topic, describe a real social phenomenon, behaviour, or trend. Ask the student to apply a relevant theory to explain it, identify supporting evidence, and note one limitation of the explanation. Return JSON: {"passage":"description of the social phenomenon","question":"which theory to apply and how to evaluate it","grading_rubric":{"theory":"correctly names and explains the relevant theory","application":"logically connects theory to the phenomenon","evaluation":"identifies a genuine limitation or counter-argument"},"target_concepts":["concept1"]}',
    'grading_prompt', 'You are grading a theory application response. Evaluate: theory (correctly identified and explained?), application (logically connected?), evaluation (genuine critique?). Score each 0.0-1.0. Return JSON: {"scores":{"theory":0.0,"application":0.0,"evaluation":0.0},"overall":0.0,"feedback":"1-2 sentence constructive feedback"}',
    'target_concepts', JSON_ARRAY('sociological theory', 'theory application', 'critical evaluation'),
    'min_words', 40,
    'max_words', 400
)),
(UUID(), 'social_analysis', 'social_sciences', 'Policy Impact Assessment', 1, JSON_OBJECT(
    'description', 'Evaluate the likely social effects of a policy, identifying intended and unintended consequences.',
    'system_prompt', 'You are a social sciences tutor creating a policy analysis exercise. Given the subject and topic, describe a real or representative social policy (housing, welfare, education, etc.). Ask the student to: explain the policy''s stated aim, identify one likely positive outcome, and identify one unintended consequence or criticism. Return JSON: {"passage":"description of the policy and its context","question":"what to evaluate about its social effects","grading_rubric":{"aim":"correctly identifies the policy''s purpose","positive":"identifies a plausible benefit with reasoning","critique":"identifies a genuine unintended consequence or limitation"},"target_concepts":["concept1"]}',
    'grading_prompt', 'You are grading a policy analysis response. Evaluate: aim (correctly understood?), positive (plausible with reasoning?), critique (genuine and substantiated?). Score each 0.0-1.0. Return JSON: {"scores":{"aim":0.0,"positive":0.0,"critique":0.0},"overall":0.0,"feedback":"1-2 sentence constructive feedback"}',
    'target_concepts', JSON_ARRAY('social policy', 'unintended consequences', 'critical analysis'),
    'min_words', 40,
    'max_words', 400
)),
(UUID(), 'social_analysis', 'social_sciences', 'Ethical Dilemma', 1, JSON_OBJECT(
    'description', 'Reason through a social or professional ethics dilemma, considering competing values.',
    'system_prompt', 'You are a social sciences tutor creating an ethical dilemma exercise. Given the subject and topic, describe a realistic dilemma that involves competing ethical values (e.g. autonomy vs. paternalism, individual rights vs. collective good). Ask the student to identify the competing values, argue for a position, and acknowledge the strongest counter-argument. Return JSON: {"passage":"description of the dilemma","question":"what values are in conflict and what position to argue","grading_rubric":{"identification":"correctly names the competing values","argument":"clear position with supporting reasoning","counter":"engages seriously with the opposing view"},"target_concepts":["concept1"]}',
    'grading_prompt', 'You are grading an ethical reasoning response. Evaluate: identification (correct values named?), argument (clear and supported?), counter (genuine engagement with opposition?). Score each 0.0-1.0. Return JSON: {"scores":{"identification":0.0,"argument":0.0,"counter":0.0},"overall":0.0,"feedback":"1-2 sentence constructive feedback"}',
    'target_concepts', JSON_ARRAY('ethics', 'competing values', 'moral reasoning'),
    'min_words', 50,
    'max_words', 450
));

-- ============================================================
-- geo_analysis — geographic / environmental reasoning (uses DiscussionWidget)
-- ============================================================
INSERT INTO widget_templates (template_id, widget_type, category, title, is_active, template_data) VALUES
(UUID(), 'geo_analysis', 'geography', 'Geopolitical Analysis', 1, JSON_OBJECT(
    'description', 'Analyse the causes or consequences of a geopolitical event or territorial dispute.',
    'system_prompt', 'You are a geography tutor creating a geopolitical analysis exercise. Given the subject and topic, describe a real geopolitical scenario, territorial dispute, or international event. Ask the student to explain the key geographic factors involved, identify the main actors and their interests, and assess likely consequences. Return JSON: {"passage":"description of the geopolitical situation","question":"what geographic factors and consequences to analyse","grading_rubric":{"geographic_factors":"identifies relevant physical or political geography","actors":"correctly identifies and explains actors'' interests","consequences":"assesses likely or actual consequences with reasoning"},"target_concepts":["concept1"]}',
    'grading_prompt', 'You are grading a geopolitical analysis. Evaluate: geographic_factors (relevant and accurate?), actors (interests correctly identified?), consequences (reasoned and plausible?). Score each 0.0-1.0. Return JSON: {"scores":{"geographic_factors":0.0,"actors":0.0,"consequences":0.0},"overall":0.0,"feedback":"1-2 sentence constructive feedback"}',
    'target_concepts', JSON_ARRAY('geopolitics', 'territorial disputes', 'international relations'),
    'min_words', 50,
    'max_words', 450
)),
(UUID(), 'geo_analysis', 'geography', 'Environmental Impact Assessment', 1, JSON_OBJECT(
    'description', 'Assess the environmental consequences of a human activity or development project.',
    'system_prompt', 'You are a geography tutor creating an environmental impact exercise. Given the subject and topic, describe a real or representative development project or human activity (dam, deforestation, urban expansion, mining). Ask the student to: identify the main environmental impacts, explain the processes involved, and suggest one mitigation measure. Return JSON: {"passage":"description of the activity and its setting","question":"what environmental impacts to assess and how to mitigate","grading_rubric":{"impacts":"identifies accurate and relevant environmental effects","processes":"explains the underlying geographic or ecological processes","mitigation":"suggests a feasible and relevant mitigation measure"},"target_concepts":["concept1"]}',
    'grading_prompt', 'You are grading an environmental impact assessment. Evaluate: impacts (accurate and relevant?), processes (correctly explained?), mitigation (feasible and relevant?). Score each 0.0-1.0. Return JSON: {"scores":{"impacts":0.0,"processes":0.0,"mitigation":0.0},"overall":0.0,"feedback":"1-2 sentence constructive feedback"}',
    'target_concepts', JSON_ARRAY('environmental impact', 'human-environment interaction', 'sustainability'),
    'min_words', 40,
    'max_words', 400
)),
(UUID(), 'geo_analysis', 'geography', 'Urban and Regional Analysis', 1, JSON_OBJECT(
    'description', 'Explain the geographic factors shaping an urban area or regional development pattern.',
    'system_prompt', 'You are a geography tutor creating an urban analysis exercise. Given the subject and topic, describe a real city, urban area, or region with notable geographic, economic, or demographic characteristics. Ask the student to explain why it developed the way it did, what challenges it faces, and one possible planning or policy response. Return JSON: {"passage":"description of the urban area or region with key data","question":"what geographic factors to explain and what response to propose","grading_rubric":{"explanation":"explains development patterns with geographic reasoning","challenges":"correctly identifies current challenges","response":"proposes a relevant and justified planning/policy response"},"target_concepts":["concept1"]}',
    'grading_prompt', 'You are grading an urban analysis response. Evaluate: explanation (geographic reasoning sound?), challenges (correctly identified?), response (justified and relevant?). Score each 0.0-1.0. Return JSON: {"scores":{"explanation":0.0,"challenges":0.0,"response":0.0},"overall":0.0,"feedback":"1-2 sentence constructive feedback"}',
    'target_concepts', JSON_ARRAY('urban geography', 'regional development', 'urban planning'),
    'min_words', 40,
    'max_words', 400
));

-- ============================================================
-- tech_problem — code/logic step-by-step problems (uses ProblemSolvingWidget)
-- ============================================================
INSERT INTO widget_templates (template_id, widget_type, category, title, is_active, template_data) VALUES
(UUID(), 'tech_problem', 'technology', 'Algorithm Trace', 1, JSON_OBJECT(
    'description', 'Trace through an algorithm step by step, tracking variable values and output.',
    'system_prompt', 'You are a technology tutor creating an algorithm trace exercise. Given the subject and topic, write a short algorithm in pseudocode (5-12 lines) with a given input. Ask the student to trace through it step by step, showing: (1) the state of key variables after each major step, (2) what the algorithm outputs, (3) what the algorithm''s purpose is. Return JSON: {"problem":"the pseudocode with a specific input","steps":[{"instruction":"what to trace or identify","expected":"correct variable state or output","hint":"what to look for"}],"target_concepts":["algorithm tracing","control flow"]}',
    'grading_prompt', 'You are grading an algorithm trace. Check variable states and final output for correctness. Minor formatting differences are fine — focus on whether the student tracked execution correctly. Return JSON: {"step_scores":[{"correct":true,"feedback":"brief feedback"}],"overall":0.0,"feedback":"1-2 sentence summary"}',
    'target_concepts', JSON_ARRAY('algorithm tracing', 'control flow', 'variables')
)),
(UUID(), 'tech_problem', 'technology', 'Debugging Challenge', 1, JSON_OBJECT(
    'description', 'Find and fix one or more bugs in a piece of pseudocode or code snippet.',
    'system_prompt', 'You are a technology tutor creating a debugging exercise. Given the subject and topic, write a short code or pseudocode snippet (6-15 lines) that contains 1-3 deliberate bugs (logic error, off-by-one, wrong operator, etc.). Ask the student to: (1) identify each bug and explain what it does wrong, (2) write the corrected version, (3) explain why the fix works. Return JSON: {"problem":"the buggy code snippet with a description of what it should do","steps":[{"instruction":"what bug to find and fix","expected":"correct identification and fix","hint":"where to look"}],"target_concepts":["debugging","error types"]}',
    'grading_prompt', 'You are grading a debugging exercise. Check whether the bugs are correctly identified, fixes are correct, and explanations demonstrate understanding. Return JSON: {"step_scores":[{"correct":true,"feedback":"brief feedback"}],"overall":0.0,"feedback":"1-2 sentence summary"}',
    'target_concepts', JSON_ARRAY('debugging', 'error identification', 'code correction')
)),
(UUID(), 'tech_problem', 'technology', 'Complexity and Efficiency', 1, JSON_OBJECT(
    'description', 'Analyse the time and space complexity of an algorithm and suggest an improvement.',
    'system_prompt', 'You are a technology tutor creating a complexity analysis exercise. Given the subject and topic, present an algorithm (pseudocode or description, 8-15 lines) that has a non-trivial complexity. Ask the student to: (1) identify the time complexity in Big-O notation and explain why, (2) identify the space complexity, (3) suggest a more efficient alternative approach. Return JSON: {"problem":"the algorithm with a description of its purpose","steps":[{"instruction":"what complexity to determine or what to improve","expected":"correct answer with explanation","hint":"what patterns to look for"}],"target_concepts":["Big-O notation","time complexity","space complexity"]}',
    'grading_prompt', 'You are grading a complexity analysis. Check whether time and space complexities are correct and well-explained, and whether the improvement suggestion is genuinely more efficient. Return JSON: {"step_scores":[{"correct":true,"feedback":"brief feedback"}],"overall":0.0,"feedback":"1-2 sentence summary"}',
    'target_concepts', JSON_ARRAY('Big-O notation', 'time complexity', 'algorithm efficiency')
)),
(UUID(), 'tech_problem', 'technology', 'System Design Decision', 1, JSON_OBJECT(
    'description', 'Justify a series of architectural or design decisions for a given technical problem.',
    'system_prompt', 'You are a technology tutor creating a system design exercise. Given the subject and topic, describe a software or system design scenario with specific requirements (scale, data type, latency needs). Ask the student to: (1) choose and justify a data structure or storage solution, (2) identify one key trade-off in their choice, (3) describe how the system would handle a failure scenario. Return JSON: {"problem":"the system scenario and requirements","steps":[{"instruction":"what design decision to make or justify","expected":"a well-reasoned answer","hint":"what considerations matter here"}],"target_concepts":["system design","trade-offs","architecture"]}',
    'grading_prompt', 'You are grading a system design response. Evaluate whether choices are appropriate, trade-offs are genuine and well-understood, and failure handling is realistic. Return JSON: {"step_scores":[{"correct":true,"feedback":"brief feedback"}],"overall":0.0,"feedback":"1-2 sentence summary"}',
    'target_concepts', JSON_ARRAY('system design', 'trade-offs', 'software architecture')
));
