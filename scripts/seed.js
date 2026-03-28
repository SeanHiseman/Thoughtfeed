/**
 * Seed script — ~300 Subjects × 10 Topics
 *
 * Usage: node scripts/seed.js
 *
 * Phase 1 — Image search + feed/channel/follower DB creation (sequential)
 * Phase 2 — Submit all 300 knowledge graph requests as a single xAI batch
 * Phase 3 — Poll until batch completes
 * Phase 4 — Save graph + node records to DB
 */

import dotenv from 'dotenv';
dotenv.config();
import fs from 'fs';
import OpenAI, { toFile } from 'openai';
import path from 'path';
import { fileURLToPath } from 'url';
import { v4 } from 'uuid';
import { Feeds, FeedChannels, Followers, KnowledgeGraphs, KnowledgeNodes } from '../models/relationships.js';
import { Op } from 'sequelize';
import { fetchOpenverseImage } from '../routes/lessons.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const grok = new OpenAI({ apiKey: process.env.XAI_API_KEY, baseURL: 'https://api.x.ai/v1' });
const GRAPH_SYSTEM_PROMPT = `You are an expert curriculum designer. Given a subject and its topics, generate a knowledge graph — a structured learning map that spans the entire subject.

Return JSON with this exact structure:
{
  "title": "Short title for the knowledge graph",
  "description": "1-2 sentence summary of what this graph covers",
  "nodes": [
    { "id": "temp_1", "title": "Node Name", "description": "Brief description", "topic": "Topic Name", "prerequisites": [], "depth": 0 },
    { "id": "temp_2", "title": "Another Node", "description": "Brief description", "topic": "Topic Name", "prerequisites": ["temp_1"], "depth": 1 }
  ]
}

Rules:
- Generate 15-25 nodes spread across all topics
- Each node's "topic" field MUST exactly match one of the provided topic names
- Distribute nodes roughly evenly across topics, with more for broader topics
- Cross-topic prerequisites are encouraged — learning in one topic can unlock nodes in another
- Each node must have a unique temporary id (temp_1, temp_2, etc.)
- Prerequisites array contains ids of nodes that must be learned first
- Depth is the longest path from a root node (nodes with no prerequisites have depth 0)
- The graph must be a valid DAG — no circular dependencies
- Order from foundational to advanced
- Make descriptions concise but informative (1-2 sentences)
- Title should be clear and descriptive (max 200 chars)`;

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/** Replicate the DB-save portion of createGraphForFeed, given already-parsed AI output. */
async function saveGraph(feedId, feedName, topicChannels, parsed) {
    if (!parsed.nodes || !Array.isArray(parsed.nodes) || parsed.nodes.length === 0) {
        throw new Error('Invalid graph structure — no nodes');
    }
    const topicNameToId = {};
    for (const t of topicChannels) {
        topicNameToId[t.channel_name.toLowerCase()] = t.channel_id;
    }
    const idMap = {};
    for (const node of parsed.nodes) { idMap[node.id] = v4(); }
    const depthGroups = {};
    for (const node of parsed.nodes) {
        const d = node.depth || 0;
        if (!depthGroups[d]) depthGroups[d] = [];
        depthGroups[d].push(node);
    }
    const graphId = v4();
    const nodeRecords = parsed.nodes.map(node => {
        const d = node.depth || 0;
        const group = depthGroups[d];
        const indexInGroup = group.indexOf(node);
        const totalInGroup = group.length;
        const topicId = node.topic ? (topicNameToId[node.topic.toLowerCase()] || null) : null;
        return {
            node_id: idMap[node.id],
            graph_id: graphId,
            title: (node.title || 'Untitled').slice(0, 200),
            description: (node.description || '').slice(0, 1000),
            topic_id: topicId,
            position_x: (indexInGroup - (totalInGroup - 1) / 2) * 250,
            position_y: d * 150,
            depth: d,
            prerequisites: (node.prerequisites || []).map(pid => idMap[pid]).filter(Boolean),
            is_generating: false,
        };
    });
    await KnowledgeGraphs.create({
        graph_id: graphId,
        title: (parsed.title || feedName).slice(0, 200),
        description: parsed.description || null,
        subject: feedName.slice(0, 500),
        creator_id: null,
        feed_id: feedId,
        node_count: nodeRecords.length,
        is_public: true,
    });
    await KnowledgeNodes.bulkCreate(nodeRecords);
    return nodeRecords.length;
}

// ============================================================
// Subject data (alphabetical) — excludes: AI, Calculus, French,
// Polish, Quantum Mechanics (already exist)
// ============================================================

const SUBJECTS = [
    { name: 'Abstract Algebra', topics: ['Groups', 'Rings', 'Fields', 'Modules', 'Galois Theory', 'Homomorphisms', 'Quotient Structures', 'Ideals', 'Permutation Groups', 'Category Theory Basics'] },
    { name: 'Accounting', topics: ['Financial Statements', 'Double-Entry Bookkeeping', 'Cost Accounting', 'Auditing', 'Tax Accounting', 'Managerial Accounting', 'Cash Flow Analysis', 'Depreciation', 'Financial Ratios', 'Accounting Standards'] },
    { name: 'Acoustics', topics: ['Sound Waves', 'Resonance', 'Psychoacoustics', 'Architectural Acoustics', 'Ultrasonics', 'Decibels and Loudness', 'Musical Acoustics', 'Room Acoustics', 'Noise Pollution', 'Sonar'] },
    { name: 'Advertising', topics: ['Consumer Psychology', 'Brand Identity', 'Campaign Strategy', 'Digital Advertising', 'Print and Broadcast', 'Market Research', 'Ethics in Advertising', 'Copywriting', 'Media Planning', 'Influencer Marketing'] },
    { name: 'Aerospace Engineering', topics: ['Aerodynamics', 'Propulsion Systems', 'Structural Analysis', 'Flight Mechanics', 'Avionics', 'Rocket Science', 'Orbital Mechanics', 'Aircraft Design', 'Materials in Aerospace', 'Space Systems'] },
    { name: 'African History', topics: ['Ancient Kingdoms', 'Trans-Saharan Trade', 'Colonial Era', 'Slave Trade', 'Independence Movements', 'African Nationalism', 'Post-Colonial Africa', 'Cultural Heritage', 'Great Zimbabwe', 'Horn of Africa'] },
    { name: 'Agricultural Science', topics: ['Crop Science', 'Soil Fertility', 'Irrigation', 'Pest Management', 'Animal Husbandry', 'Agricultural Economics', 'Precision Farming', 'Agroecology', 'Food Systems', 'Sustainable Agriculture'] },
    { name: 'Algebra', topics: ['Linear Equations', 'Quadratic Equations', 'Polynomials', 'Matrices', 'Systems of Equations', 'Inequalities', 'Functions', 'Logarithms', 'Complex Numbers', 'Sequences and Series'] },
    { name: 'American Civil War', topics: ['Causes of the War', 'Key Battles', 'Union Strategy', 'Confederate Strategy', 'Abraham Lincoln', 'Slavery and Abolition', 'The Home Front', 'African Americans in the War', 'Reconstruction', 'Legacy and Memory'] },
    { name: 'American Literature', topics: ['Colonial Writing', 'Transcendentalism', 'American Romanticism', 'Realism and Naturalism', 'Harlem Renaissance', 'Modernism', 'The Beat Generation', 'Postwar Fiction', 'Postmodernism', 'Contemporary Voices'] },
    { name: 'Anatomy', topics: ['Skeletal System', 'Muscular System', 'Nervous System', 'Cardiovascular System', 'Respiratory System', 'Digestive System', 'Endocrine System', 'Lymphatic System', 'Reproductive System', 'Integumentary System'] },
    { name: 'Ancient Egypt', topics: ['Pharaohs', 'Pyramids', 'Hieroglyphics', 'Mummification', 'Daily Life', 'Egyptian Gods', 'Ancient Egyptian Medicine', 'Nile Civilisation', 'New Kingdom', 'Cleopatra and Late Period'] },
    { name: 'Ancient Greece', topics: ['City-States', 'Philosophy', 'Mythology', 'Democracy', 'Art and Architecture', 'Persian Wars', 'Peloponnesian War', 'Alexander the Great', 'Theatre and Drama', 'Olympic Games'] },
    { name: 'Ancient India', topics: ['Indus Valley Civilisation', 'Vedic Period', 'Maurya Empire', 'Gupta Empire', 'Buddhism and Jainism', 'Hindu Philosophy', 'Sanskrit Literature', 'Ancient Trade', 'Science and Mathematics', 'Caste System Origins'] },
    { name: 'Ancient Mesopotamia', topics: ['Sumer', 'Akkadian Empire', 'Babylon', 'Assyria', 'Cuneiform Writing', 'Hammurabi\'s Code', 'Ziggurats', 'Mesopotamian Religion', 'Agriculture and Irrigation', 'Epic of Gilgamesh'] },
    { name: 'Animal Behaviour', topics: ['Instinct vs Learning', 'Social Structures', 'Migration', 'Animal Communication', 'Mating Rituals', 'Predator-Prey Dynamics', 'Imprinting', 'Tool Use in Animals', 'Altruism', 'Territoriality'] },
    { name: 'Animal Rights', topics: ['Philosophical Foundations', 'Factory Farming', 'Animal Experimentation', 'Wildlife Rights', 'Zoos and Captivity', 'Veganism Ethics', 'Legal Protections', 'Animal Cognition', 'Conservation Ethics', 'Activism and Advocacy'] },
    { name: 'Anthropology', topics: ['Cultural Anthropology', 'Physical Anthropology', 'Linguistic Anthropology', 'Archaeology', 'Ethnography', 'Kinship and Family', 'Ritual and Belief', 'Fieldwork Methods', 'Human Origins', 'Applied Anthropology'] },
    { name: 'Arabic', topics: ['Arabic Script', 'Pronunciation', 'Basic Grammar', 'Verb Conjugation', 'Vocabulary Building', 'Modern Standard Arabic', 'Dialects', 'Reading Comprehension', 'Conversation Practice', 'Arabic Literature Introduction'] },
    { name: 'Arabic Literature', topics: ['Pre-Islamic Poetry', 'Quran as Literature', 'Abbasid Golden Age', '1001 Nights', 'Classical Prose', 'Nahda Renaissance', 'Modern Arabic Novel', 'Poetry Traditions', 'Naguib Mahfouz', 'Contemporary Writers'] },
    { name: 'Architecture', topics: ['Architectural History', 'Structural Systems', 'Architectural Drawing', 'Modernism', 'Vernacular Architecture', 'Urban Design', 'Sustainable Design', 'Interior Architecture', 'Digital Tools', 'Iconic Buildings'] },
    { name: 'Art History', topics: ['Prehistoric Art', 'Classical Antiquity', 'Medieval Art', 'Renaissance', 'Baroque', 'Neoclassicism', 'Romanticism', 'Impressionism', 'Modernism', 'Contemporary Art'] },
    { name: 'Astrobiology', topics: ['Origins of Life', 'Extremophiles', 'Habitable Zones', 'Planetary Atmospheres', 'SETI', 'Biosignatures', 'Mars Exploration', 'Europa and Enceladus', 'Panspermia', 'Exoplanet Habitability'] },
    { name: 'Astrophysics', topics: ['Stellar Evolution', 'Black Holes', 'Cosmology', 'Dark Matter', 'Neutron Stars', 'Supernovae', 'Accretion Discs', 'Gravitational Waves', 'Active Galactic Nuclei', 'Galaxy Formation'] },
    { name: 'Atmospheric Science', topics: ['Atmosphere Structure', 'Tropospheric Chemistry', 'Stratospheric Ozone', 'Atmospheric Circulation', 'Clouds and Precipitation', 'Air Pollution', 'Climate Feedbacks', 'Atmospheric Modelling', 'Jet Streams', 'Greenhouse Gases'] },
    { name: 'Aztec Civilisation', topics: ['Tenochtitlan', 'Aztec Religion', 'Human Sacrifice', 'Social Hierarchy', 'Agriculture and Chinampas', 'Aztec Calendar', 'Trade and Economy', 'Spanish Conquest', 'Aztec Art', 'Legacy and Descendants'] },
    { name: 'Behavioural Economics', topics: ['Bounded Rationality', 'Prospect Theory', 'Heuristics and Biases', 'Nudge Theory', 'Loss Aversion', 'Mental Accounting', 'Intertemporal Choice', 'Social Preferences', 'Market Anomalies', 'Policy Applications'] },
    { name: 'Behavioural Neuroscience', topics: ['Brain-Behaviour Relationships', 'Learning and Memory', 'Reward Systems', 'Fear and Anxiety', 'Sleep and Circadian Rhythms', 'Addiction', 'Stress Response', 'Social Behaviour', 'Sensory Processing', 'Research Methods'] },
    { name: 'Biochemistry', topics: ['Proteins', 'Enzymes', 'Carbohydrates', 'Lipids', 'Metabolism', 'DNA Replication', 'Signal Transduction', 'Vitamins and Cofactors', 'Oxidative Phosphorylation', 'Hormones'] },
    { name: 'Bioethics', topics: ['Informed Consent', 'Genetic Engineering Ethics', 'End-of-Life Care', 'Clinical Trials Ethics', 'Resource Allocation', 'Reproductive Ethics', 'Enhancement Technologies', 'Privacy and Genetics', 'Global Health Justice', 'Animal Research Ethics'] },
    { name: 'Bioinformatics', topics: ['Sequence Alignment', 'Genomic Databases', 'Protein Structure Prediction', 'Phylogenetic Analysis', 'RNA-Seq Analysis', 'Genome Assembly', 'Functional Annotation', 'Metagenomics', 'Drug Discovery', 'Machine Learning in Biology'] },
    { name: 'Biomedical Engineering', topics: ['Medical Imaging', 'Biomechanics', 'Tissue Engineering', 'Biosensors', 'Prosthetics', 'Drug Delivery', 'Bioinstrumentation', 'Neural Engineering', 'Biomaterials', 'Regulatory Affairs'] },
    { name: 'Biophysics', topics: ['Membrane Biophysics', 'Protein Folding', 'Molecular Motors', 'Optical Tweezers', 'Ion Channels', 'Biomechanics at Cell Level', 'Fluorescence Microscopy', 'Single-Molecule Techniques', 'Nerve Signal Conduction', 'Thermodynamics in Biology'] },
    { name: 'Botany', topics: ['Plant Anatomy', 'Photosynthesis', 'Plant Reproduction', 'Plant Taxonomy', 'Plant Ecology', 'Plant Physiology', 'Seed Dispersal', 'Plant Hormones', 'Angiosperms', 'Ethnobotany'] },
    { name: 'British Literature', topics: ['Beowulf and Old English', 'Chaucer', 'Shakespeare', 'Metaphysical Poetry', 'Romantic Poetry', 'Victorian Novel', 'Modernism', 'Postwar British Fiction', 'Postcolonial Writing', 'Contemporary Drama'] },
    { name: 'Business Strategy', topics: ['Competitive Analysis', 'Market Positioning', 'Growth Strategies', 'SWOT Analysis', 'Innovation Management', 'Corporate Governance', 'Mergers and Acquisitions', 'Blue Ocean Strategy', 'Scenario Planning', 'Strategic Leadership'] },
    { name: 'Byzantine Empire', topics: ['Foundation of Constantinople', 'Justinian I', 'Byzantine Church', 'Greek Fire', 'Iconoclasm', 'Byzantine Art', 'Relations with Islam', 'The Crusades', 'Decline and Fall', 'Legacy in Eastern Europe'] },
    { name: 'Cardiology', topics: ['Heart Anatomy', 'Cardiac Cycle', 'Arrhythmias', 'Coronary Artery Disease', 'Heart Failure', 'Valvular Disease', 'Congenital Heart Defects', 'ECG Interpretation', 'Cardiac Surgery', 'Preventive Cardiology'] },
    { name: 'Cell Biology', topics: ['Cell Structure', 'Cell Division', 'Membrane Transport', 'Cell Signalling', 'Apoptosis', 'Cytoskeleton', 'Organelles', 'Cell Cycle', 'Stem Cells', 'Cell Culture Techniques'] },
    { name: 'Chemical Engineering', topics: ['Mass and Energy Balances', 'Thermodynamics', 'Fluid Mechanics', 'Heat Transfer', 'Mass Transfer', 'Reaction Engineering', 'Separation Processes', 'Process Control', 'Safety and Hazards', 'Process Design'] },
    { name: 'Children\'s Literature', topics: ['Picture Books', 'Fairy Tales and Folklore', 'Classic Children\'s Novels', 'Young Adult Fiction', 'Fantasy for Children', 'Illustration and Design', 'Themes of Childhood', 'Censorship', 'Educational Literature', 'Contemporary Children\'s Books'] },
    { name: 'Chinese History', topics: ['Dynastic Periods', 'Confucianism', 'Silk Road', 'Tang and Song Dynasties', 'Ming Dynasty', 'Opium Wars', 'Republic of China', 'Cultural Revolution', 'Modern China', 'Chinese Philosophy'] },
    { name: 'Civil Engineering', topics: ['Structural Engineering Basics', 'Concrete and Steel', 'Soil Mechanics', 'Hydraulics', 'Transportation Engineering', 'Foundation Design', 'Bridge Design', 'Environmental Engineering', 'Project Management', 'Building Codes'] },
    { name: 'Classical Music', topics: ['Baroque Period', 'Classical Period', 'Romantic Era', 'Orchestration', 'Music Theory Basics', 'Opera', 'Chamber Music', 'Symphonic Form', 'Key Composers', 'Twentieth-Century Classical'] },
    { name: 'Climate Science', topics: ['Greenhouse Effect', 'Climate Models', 'Ice Ages', 'Ocean Currents', 'Carbon Cycle', 'Climate Feedbacks', 'Sea Level Rise', 'Extreme Weather Events', 'Climate Policy', 'Paleoclimatology'] },
    { name: 'Cognitive Linguistics', topics: ['Conceptual Metaphor', 'Prototype Theory', 'Mental Spaces', 'Construction Grammar', 'Embodied Cognition', 'Frame Semantics', 'Linguistic Relativity', 'Cognitive Grammar', 'Categorisation', 'Language and Thought'] },
    { name: 'Cognitive Psychology', topics: ['Memory', 'Attention', 'Perception', 'Decision Making', 'Language Processing', 'Problem Solving', 'Mental Imagery', 'Cognitive Load', 'Executive Function', 'Cognitive Development'] },
    { name: 'Cold War', topics: ['Origins', 'Nuclear Arms Race', 'Korean War', 'Cuban Missile Crisis', 'Vietnam War', 'Space Race', 'Proxy Wars', 'Détente', 'Fall of the Berlin Wall', 'Legacy'] },
    { name: 'Colonial History', topics: ['European Expansion', 'Colonialism in Africa', 'British Raj', 'Dutch East Indies', 'French Colonialism', 'Colonial Economics', 'Resistance and Rebellion', 'Settler Colonialism', 'Decolonisation', 'Neo-Colonialism'] },
    { name: 'Combinatorics', topics: ['Counting Principles', 'Permutations', 'Combinations', 'Generating Functions', 'Graph Enumeration', 'Pigeonhole Principle', 'Inclusion-Exclusion', 'Ramsey Theory', 'Partition Theory', 'Combinatorial Proofs'] },
    { name: 'Communication Studies', topics: ['Interpersonal Communication', 'Mass Media', 'Rhetoric', 'Nonverbal Communication', 'Organisational Communication', 'Intercultural Communication', 'Media Effects', 'Journalism', 'Public Relations', 'Digital Communication'] },
    { name: 'Comparative Religion', topics: ['Abrahamic Faiths', 'Eastern Religions', 'Indigenous Beliefs', 'Secular Ethics', 'Religious Texts', 'Ritual and Practice', 'Mysticism', 'Religion and Science', 'New Religious Movements', 'Religious Ethics'] },
    { name: 'Compiler Design', topics: ['Lexical Analysis', 'Parsing', 'Semantic Analysis', 'Intermediate Representation', 'Code Generation', 'Optimisation', 'Register Allocation', 'Garbage Collection', 'Type Systems', 'JIT Compilation'] },
    { name: 'Complex Analysis', topics: ['Complex Numbers', 'Analytic Functions', 'Cauchy-Riemann Equations', 'Contour Integration', 'Cauchy Integral Theorem', 'Laurent Series', 'Residue Theorem', 'Conformal Mapping', 'Entire Functions', 'Riemann Surfaces'] },
    { name: 'Computational Biology', topics: ['Sequence Analysis', 'Structural Bioinformatics', 'Systems Biology', 'Evolutionary Modelling', 'Network Biology', 'Single-Cell Genomics', 'Molecular Dynamics', 'CRISPR Informatics', 'Population Genetics Models', 'Pathway Analysis'] },
    { name: 'Computer Networks', topics: ['OSI Model', 'TCP/IP', 'Routing and Switching', 'DNS', 'HTTP and HTTPS', 'Network Security', 'Wireless Networks', 'Software-Defined Networking', 'Content Delivery Networks', 'Network Troubleshooting'] },
    { name: 'Computer Vision', topics: ['Image Processing', 'Feature Detection', 'Object Recognition', 'Convolutional Neural Networks', 'Image Segmentation', 'Optical Flow', '3D Reconstruction', 'Face Recognition', 'Video Analysis', 'Generative Models'] },
    { name: 'Conflict Studies', topics: ['Causes of War', 'Conflict Resolution', 'Genocide Studies', 'Civil Wars', 'Terrorism', 'Peacekeeping', 'Humanitarian Law', 'Post-Conflict Reconstruction', 'Mediation', 'International Security'] },
    { name: 'Constitutional Law', topics: ['Constitutional Principles', 'Separation of Powers', 'Judicial Review', 'Fundamental Rights', 'Federalism', 'Freedom of Speech', 'Due Process', 'Equal Protection', 'Constitutional Amendments', 'Comparative Constitutions'] },
    { name: 'Contract Law', topics: ['Offer and Acceptance', 'Consideration', 'Intention to Create Legal Relations', 'Capacity', 'Terms and Conditions', 'Misrepresentation', 'Breach of Contract', 'Remedies', 'Exclusion Clauses', 'Frustration'] },
    { name: 'Control Theory', topics: ['Open-Loop vs Closed-Loop', 'Transfer Functions', 'PID Control', 'Stability Analysis', 'Root Locus', 'Bode Plots', 'State-Space Representation', 'Optimal Control', 'Robust Control', 'Digital Control'] },
    { name: 'Cosmology', topics: ['Big Bang Theory', 'Cosmic Microwave Background', 'Dark Energy', 'Large Scale Structure', 'Inflation Theory', 'Baryon Asymmetry', 'Nucleosynthesis', 'Cosmic Web', 'Future of the Universe', 'Multiverse Theories'] },
    { name: 'Creative Writing', topics: ['Character Development', 'Plot Structure', 'Dialogue', 'World Building', 'Point of View', 'Show Don\'t Tell', 'Revision Techniques', 'Genre Writing', 'Flash Fiction', 'Writing Habits'] },
    { name: 'Criminal Law', topics: ['Elements of Crime', 'Homicide', 'Defences', 'Sentencing', 'Evidence Law', 'Criminal Procedure', 'White-Collar Crime', 'Drug Offences', 'Sexual Offences', 'Juvenile Justice'] },
    { name: 'Criminology', topics: ['Crime Theories', 'Social Learning Theory', 'Strain Theory', 'Labelling Theory', 'Victimology', 'Organised Crime', 'Cybercrime', 'Crime Prevention', 'Policing', 'Prison and Rehabilitation'] },
    { name: 'Cryptography', topics: ['Symmetric Encryption', 'Public Key Cryptography', 'Hash Functions', 'Digital Signatures', 'Blockchain Basics', 'RSA Algorithm', 'Elliptic Curve Cryptography', 'Zero-Knowledge Proofs', 'Quantum Cryptography', 'Cryptanalysis'] },
    { name: 'Cultural Studies', topics: ['Ideology and Hegemony', 'Popular Culture', 'Identity Politics', 'Representation', 'Postcolonial Theory', 'Subcultures', 'Gender and Culture', 'Globalisation and Culture', 'Media and Culture', 'Cultural Policy'] },
    { name: 'Cybersecurity', topics: ['Threat Modelling', 'Network Security', 'Cryptography Fundamentals', 'Web Security', 'Malware Analysis', 'Social Engineering', 'Incident Response', 'Penetration Testing', 'Cloud Security', 'Security Governance'] },
    { name: 'Dance History', topics: ['Ancient Dance Forms', 'Ballet Origins', 'Romantic Ballet', 'Modern Dance', 'Postmodern Dance', 'Tap and Jazz Dance', 'Latin and Ballroom', 'African Dance Traditions', 'Dance Notation', 'Contemporary Dance'] },
    { name: 'Data Structures', topics: ['Arrays and Lists', 'Stacks and Queues', 'Trees', 'Binary Search Trees', 'Graphs', 'Hash Tables', 'Heaps', 'Balanced Trees', 'Tries', 'Complexity Analysis'] },
    { name: 'Decision Theory', topics: ['Expected Utility', 'Risk and Uncertainty', 'Bayesian Decision Theory', 'Multi-Criteria Decision Making', 'Game Theory Connections', 'Social Choice', 'Heuristics', 'Bounded Rationality', 'Normative vs Descriptive', 'Decision Trees'] },
    { name: 'Demography', topics: ['Population Growth', 'Fertility and Mortality', 'Migration', 'Age Structure', 'Demographic Transition', 'Urbanisation', 'Ageing Populations', 'Population Policy', 'Census Methods', 'Global Population Projections'] },
    { name: 'Dentistry', topics: ['Tooth Anatomy', 'Dental Caries', 'Periodontal Disease', 'Dental Radiology', 'Restorative Dentistry', 'Orthodontics', 'Oral Surgery', 'Preventive Dentistry', 'Paediatric Dentistry', 'Oral Health and Systemic Disease'] },
    { name: 'Dermatology', topics: ['Skin Anatomy', 'Acne', 'Eczema', 'Psoriasis', 'Skin Cancer', 'Infections of the Skin', 'Autoimmune Skin Diseases', 'Wound Healing', 'Cosmetic Dermatology', 'Skin and Systemic Disease'] },
    { name: 'Development Economics', topics: ['Theories of Development', 'Poverty Measurement', 'Foreign Aid', 'Microfinance', 'Trade and Development', 'Institutions and Growth', 'Human Development Index', 'Education and Health', 'Gender and Development', 'Sustainable Development Goals'] },
    { name: 'Developmental Psychology', topics: ['Prenatal Development', 'Cognitive Development', 'Attachment Theory', 'Language Acquisition', 'Moral Development', 'Adolescence', 'Identity Formation', 'Parenting Styles', 'Ageing and Lifespan', 'Cultural Influences'] },
    { name: 'Differential Equations', topics: ['First-Order ODEs', 'Second-Order ODEs', 'Systems of ODEs', 'Laplace Transform', 'Power Series Solutions', 'Numerical Methods', 'Partial Differential Equations', 'Fourier Series', 'Phase Portraits', 'Applications in Physics'] },
    { name: 'Differential Geometry', topics: ['Curves in Space', 'Surfaces', 'Curvature', 'Geodesics', 'Riemannian Manifolds', 'Tensor Calculus', 'Connections', 'Lie Groups', 'Differential Forms', 'Applications in Physics'] },
    { name: 'Digital Art', topics: ['Digital Drawing', 'Photo Manipulation', 'Vector Graphics', '3D Modelling', 'Digital Painting', 'Motion Graphics', 'Generative Art', 'NFTs and Digital Ownership', 'UI and Visual Design', 'Animation Basics'] },
    { name: 'Disability Studies', topics: ['Medical vs Social Model', 'History of Disability', 'Disability Rights Movement', 'Ableism', 'Accessibility', 'Neurodiversity', 'Disability and Employment', 'Representation in Media', 'Disability Policy', 'Intersectionality'] },
    { name: 'Discrete Mathematics', topics: ['Logic and Proofs', 'Set Theory', 'Relations', 'Functions', 'Graph Theory Basics', 'Combinatorics', 'Number Theory Basics', 'Algorithms', 'Boolean Algebra', 'Formal Languages'] },
    { name: 'Documentary Film', topics: ['History of Documentary', 'Modes of Documentary', 'Ethics in Documentary', 'Observational Cinema', 'Propaganda Documentaries', 'Nature Documentaries', 'Political Documentary', 'Personal Documentary', 'Sound and Music', 'Digital Documentary'] },
    { name: 'Dutch Golden Age', topics: ['Rise of the Dutch Republic', 'Dutch East India Company', 'Rembrandt', 'Vermeer', 'Dutch Landscape Painting', 'Calvinist Culture', 'Trade and Commerce', 'Tulip Mania', 'Science and Philosophy', 'Decline of the Republic'] },
    { name: 'Ecology', topics: ['Ecosystems', 'Food Webs', 'Biodiversity', 'Conservation', 'Population Dynamics', 'Community Ecology', 'Nutrient Cycles', 'Succession', 'Biomes', 'Habitat Fragmentation'] },
    { name: 'Econometrics', topics: ['Regression Analysis', 'Time Series', 'Panel Data', 'Hypothesis Testing', 'Causal Inference', 'Instrumental Variables', 'Difference-in-Differences', 'Maximum Likelihood', 'Heteroscedasticity', 'Model Selection'] },
    { name: 'Electrochemistry', topics: ['Redox Reactions', 'Galvanic Cells', 'Electrolysis', 'Electrode Potentials', 'Nernst Equation', 'Batteries', 'Fuel Cells', 'Corrosion', 'Electroplating', 'Electrochemical Biosensors'] },
    { name: 'Electrical Engineering', topics: ['Circuit Analysis', 'AC and DC Circuits', 'Semiconductors', 'Digital Logic', 'Signal Processing', 'Power Systems', 'Electronics', 'Electromagnetic Fields', 'Control Systems', 'Renewable Energy'] },
    { name: 'Electromagnetism', topics: ['Electric Fields', 'Magnetic Fields', 'Faraday\'s Law', 'Maxwell Equations', 'Electromagnetic Waves', 'Circuits', 'Capacitors and Inductors', 'Electromagnetic Induction', 'Wave Propagation', 'Optics and EM'] },
    { name: 'Embryology', topics: ['Fertilisation', 'Cleavage', 'Gastrulation', 'Organogenesis', 'Neurulation', 'Placenta Development', 'Stem Cells', 'Developmental Genetics', 'Congenital Abnormalities', 'Reproductive Technology'] },
    { name: 'Enlightenment History', topics: ['Origins of the Enlightenment', 'Key Thinkers', 'Political Philosophy', 'Science and Reason', 'The Encyclopédie', 'Religious Criticism', 'Women in the Enlightenment', 'Colonial Contradictions', 'Impact on Revolution', 'Legacy'] },
    { name: 'Environmental Chemistry', topics: ['Atmospheric Chemistry', 'Water Chemistry', 'Soil Chemistry', 'Pollutant Fate', 'Pesticides', 'Heavy Metals', 'Ozone Chemistry', 'Green Chemistry', 'Toxicology Basics', 'Environmental Analysis'] },
    { name: 'Environmental Engineering', topics: ['Water Treatment', 'Wastewater Management', 'Air Pollution Control', 'Solid Waste Management', 'Remediation Techniques', 'Environmental Impact Assessment', 'Sustainable Infrastructure', 'Noise Pollution', 'Climate Adaptation Engineering', 'Environmental Monitoring'] },
    { name: 'Environmental Law', topics: ['International Environmental Law', 'Climate Law', 'Biodiversity Law', 'Pollution Regulation', 'Land Use Law', 'Environmental Rights', 'Environmental Litigation', 'EU Environmental Law', 'The Paris Agreement', 'Corporate Environmental Liability'] },
    { name: 'Environmental Philosophy', topics: ['Intrinsic Value of Nature', 'Deep Ecology', 'Ecofeminism', 'Environmental Justice', 'Sustainability Ethics', 'Animal Ethics', 'Future Generations', 'Land Ethics', 'Climate Ethics', 'Wilderness and Culture'] },
    { name: 'Epidemiology', topics: ['Study Design', 'Disease Surveillance', 'Outbreak Investigation', 'Risk Factors', 'Vaccination', 'Cohort Studies', 'Case-Control Studies', 'Bias and Confounding', 'Global Epidemiology', 'Chronic Disease Epidemiology'] },
    { name: 'Epistemology', topics: ['What is Knowledge?', 'Justification', 'Scepticism', 'A Priori and A Posteriori', 'Rationalism vs Empiricism', 'The Gettier Problem', 'Social Epistemology', 'Testimony', 'Reliabilism', 'Feminist Epistemology'] },
    { name: 'Ethics', topics: ['Utilitarianism', 'Deontology', 'Virtue Ethics', 'Applied Ethics', 'Metaethics', 'Moral Relativism', 'Care Ethics', 'Contractarianism', 'Rights Theory', 'Environmental Ethics'] },
    { name: 'Evolutionary Biology', topics: ['Natural Selection', 'Speciation', 'Phylogenetics', 'Adaptation', 'Human Evolution', 'Sexual Selection', 'Genetic Drift', 'Coevolution', 'Evo-Devo', 'Mass Extinctions'] },
    { name: 'Existentialist Literature', topics: ['Sartre', 'Camus', 'Kafka', 'Dostoevsky and Existentialism', 'Simone de Beauvoir', 'Absurdism', 'Freedom and Responsibility', 'Existential Anxiety', 'The Outsider Figure', 'Existentialism in Theatre'] },
    { name: 'Family Law', topics: ['Marriage and Civil Partnership', 'Divorce', 'Child Custody', 'Adoption', 'Domestic Violence Law', 'Property on Separation', 'Child Support', 'Surrogacy', 'Cohabitation Rights', 'International Family Law'] },
    { name: 'Fantasy Literature', topics: ['Tolkien and High Fantasy', 'Mythological Roots', 'World Building', 'Magic Systems', 'Urban Fantasy', 'Dark Fantasy', 'Epic Fantasy Tropes', 'Feminist Fantasy', 'Young Adult Fantasy', 'Contemporary Authors'] },
    { name: 'Fashion History', topics: ['Ancient Dress', 'Medieval Fashion', 'Renaissance Clothing', 'Corsets and Crinolines', '20th Century Fashion', 'Post-War Couture', 'Counterculture Fashion', 'Fashion and Identity', 'Globalisation of Fashion', 'Sustainable Fashion'] },
    { name: 'Feminist Theory', topics: ['First-Wave Feminism', 'Second-Wave Feminism', 'Third-Wave Feminism', 'Intersectionality', 'Patriarchy Theory', 'Gender and Labour', 'Feminist Legal Theory', 'Reproductive Rights', 'Ecofeminism', 'Postmodern Feminism'] },
    { name: 'Film Studies', topics: ['Cinematography', 'Narrative Theory', 'Genre Analysis', 'Film History', 'Sound Design', 'Auteur Theory', 'Editing Techniques', 'Film and Society', 'National Cinemas', 'Film Theory'] },
    { name: 'Fluid Dynamics', topics: ['Viscosity', 'Turbulence', 'Bernoulli Principle', 'Navier-Stokes Equations', 'Aerodynamics', 'Boundary Layers', 'Pipe Flow', 'Compressible Flow', 'Computational Fluid Dynamics', 'Hydraulics'] },
    { name: 'Folk Music', topics: ['Origins of Folk Music', 'British and Irish Folk', 'American Folk Tradition', 'Ballads', 'Instruments', 'Folk Revival', 'Bob Dylan and Folk Rock', 'World Folk Traditions', 'Oral Tradition', 'Contemporary Folk'] },
    { name: 'Food History', topics: ['Ancient Food Cultures', 'Spice Trade', 'Columbian Exchange', 'Industrial Food Production', 'French Cuisine History', 'Food and Empire', 'Food Preservation Methods', 'Modern Gastronomy', 'Fast Food Rise', 'Food and Identity'] },
    { name: 'Food Science', topics: ['Food Chemistry', 'Food Microbiology', 'Food Preservation', 'Sensory Science', 'Nutritional Science', 'Food Processing', 'Food Safety', 'Packaging', 'Fermentation', 'Novel Foods'] },
    { name: 'Forensic Science', topics: ['DNA Analysis', 'Fingerprinting', 'Toxicology', 'Ballistics', 'Digital Forensics', 'Forensic Pathology', 'Bloodstain Pattern Analysis', 'Document Examination', 'Forensic Entomology', 'Crime Scene Investigation'] },
    { name: 'French Literature', topics: ['Medieval French Literature', 'Renaissance Humanism', 'Classical Period', 'Enlightenment Writing', 'Romanticism', 'Realism and Naturalism', 'Symbolism and Poetry', 'Existentialism', 'New Novel', 'Contemporary French Writing'] },
    { name: 'French Revolution', topics: ['Causes', 'Estates General', 'Declaration of Rights', 'Reign of Terror', 'Jacobins and Girondins', 'Napoleon Rise', 'Role of Women', 'Revolutionary Wars', 'Legacy in France', 'Global Impact'] },
    { name: 'Functional Analysis', topics: ['Metric Spaces', 'Normed Spaces', 'Banach Spaces', 'Hilbert Spaces', 'Bounded Linear Operators', 'Fourier Analysis', 'Spectral Theory', 'Distributions', 'Fixed Point Theorems', 'Applications'] },
    { name: 'Game Design', topics: ['Game Mechanics', 'Level Design', 'Narrative Design', 'User Experience', 'Prototyping', 'Balancing and Testing', 'Monetisation', 'Multiplayer Design', 'Game Engines', 'Psychology of Play'] },
    { name: 'Game Theory', topics: ['Nash Equilibrium', 'Zero-Sum Games', 'Cooperative Games', 'Evolutionary Game Theory', 'Auction Theory', 'Bargaining Theory', 'Repeated Games', 'Mechanism Design', 'Signalling Games', 'Behavioural Game Theory'] },
    { name: 'Gender Studies', topics: ['Sex vs Gender', 'Gender Performativity', 'Masculinity Studies', 'Queer Theory', 'Trans Studies', 'Gender and Media', 'Gender and Work', 'Global Gender Issues', 'Intersectionality', 'Gender and Education'] },
    { name: 'Genetic Engineering', topics: ['Recombinant DNA', 'CRISPR-Cas9', 'Gene Therapy', 'Transgenic Organisms', 'Cloning', 'GMO Crops', 'Synthetic Biology', 'Ethical Issues', 'Regulatory Frameworks', 'Genome Editing Applications'] },
    { name: 'Genetics', topics: ['Mendelian Genetics', 'Gene Expression', 'Genetic Disorders', 'Epigenetics', 'Population Genetics', 'Linkage and Recombination', 'Chromosome Structure', 'Genomics', 'Quantitative Genetics', 'Genetic Counselling'] },
    { name: 'Geochemistry', topics: ['Mineral Chemistry', 'Isotope Geochemistry', 'Aqueous Geochemistry', 'Organic Geochemistry', 'Planetary Chemistry', 'Weathering Processes', 'Geochemical Cycles', 'Hydrothermal Systems', 'Cosmochemistry', 'Environmental Geochemistry'] },
    { name: 'Geography', topics: ['Physical Geography', 'Human Geography', 'Cartography', 'Geomorphology', 'Urban Geography', 'Political Geography', 'Economic Geography', 'Population Geography', 'Remote Sensing', 'GIS'] },
    { name: 'Geology', topics: ['Plate Tectonics', 'Mineralogy', 'Sedimentology', 'Volcanology Basics', 'Stratigraphy', 'Structural Geology', 'Geomorphology', 'Economic Geology', 'Hydrogeology', 'Geological Time'] },
    { name: 'Geometry', topics: ['Euclidean Geometry', 'Trigonometry', 'Coordinate Geometry', 'Transformations', 'Non-Euclidean Geometry', 'Circles and Angles', 'Proofs', 'Polygons', 'Solid Geometry', 'Geometric Constructions'] },
    { name: 'German', topics: ['Grammar Fundamentals', 'Vocabulary', 'Pronunciation', 'Case System', 'Reading Comprehension', 'Conversation', 'German Culture', 'Business German', 'German Media', 'Advanced Grammar'] },
    { name: 'German Literature', topics: ['Medieval German Literature', 'Goethe and Schiller', 'Romanticism', 'Naturalism', 'Thomas Mann', 'Brecht and Drama', 'Weimar Culture', 'Post-War Literature', 'Günter Grass', 'Contemporary German Writing'] },
    { name: 'Geotechnical Engineering', topics: ['Soil Classification', 'Effective Stress', 'Consolidation', 'Shear Strength', 'Slope Stability', 'Foundation Types', 'Retaining Structures', 'Ground Investigation', 'Piling', 'Earthquakes and Soil'] },
    { name: 'Graph Theory', topics: ['Paths and Cycles', 'Trees', 'Planarity', 'Graph Colouring', 'Network Flows', 'Matching Theory', 'Directed Graphs', 'Connectivity', 'Spectral Graph Theory', 'Algorithms on Graphs'] },
    { name: 'Graphic Design', topics: ['Typography', 'Colour Theory', 'Layout and Composition', 'Logo Design', 'Branding', 'Print Design', 'Digital Design', 'User Interface Design', 'Motion Graphics', 'Design History'] },
    { name: 'Gravitational Physics', topics: ['Newtonian Gravity', 'General Relativity Basics', 'Gravitational Waves', 'Black Holes', 'Gravitational Lensing', 'Tidal Forces', 'Orbital Mechanics', 'Gravitational Constant', 'Tests of GR', 'Quantum Gravity'] },
    { name: 'Greek Mythology', topics: ['Olympian Gods', 'Creation Myths', 'Heroic Myths', 'The Underworld', 'Mythological Creatures', 'Trojan War', 'Odyssey', 'Theogony', 'Cult and Religion', 'Myth in Art and Culture'] },
    { name: 'Han Dynasty', topics: ['Foundation of the Han', 'Emperor Wu', 'Silk Road Trade', 'Confucian State', 'Han Military', 'Paper and Technology', 'Han Art', 'Social Structure', 'Wang Mang Interregnum', 'Fall of the Han'] },
    { name: 'Health Economics', topics: ['Healthcare Markets', 'Health Insurance', 'Cost-Effectiveness Analysis', 'Pharmaceutical Economics', 'Health Systems Comparison', 'Demand for Health', 'Healthcare Financing', 'Inequality in Health', 'Economic Evaluation', 'Global Health Economics'] },
    { name: 'Hebrew', topics: ['Alphabet and Script', 'Vowel System', 'Basic Grammar', 'Verb Conjugation', 'Vocabulary', 'Biblical Hebrew', 'Modern Hebrew', 'Reading Practice', 'Conversation', 'Hebrew Literature Introduction'] },
    { name: 'Hellenistic Period', topics: ['Alexander\'s Successors', 'Ptolemaic Egypt', 'Seleucid Empire', 'Hellenistic Philosophy', 'Library of Alexandria', 'Hellenistic Art', 'Science and Mathematics', 'Trade and Economy', 'Rome and the Hellenistic World', 'Cultural Fusion'] },
    { name: 'Hindi', topics: ['Devanagari Script', 'Pronunciation', 'Basic Grammar', 'Verb Conjugation', 'Vocabulary', 'Reading Practice', 'Conversation', 'Hindi Film and Culture', 'Formal and Informal Register', 'Hindi Literature Introduction'] },
    { name: 'Historical Linguistics', topics: ['Language Change', 'Sound Change Laws', 'Comparative Method', 'Language Families', 'Proto-Languages', 'Semantic Change', 'Grammaticalisation', 'Language Contact', 'Dead Languages', 'Reconstructing Proto-Indo-European'] },
    { name: 'History of Mathematics', topics: ['Ancient Mathematics', 'Greek Mathematics', 'Islamic Mathematical Tradition', 'European Renaissance Mathematics', 'Newton and Leibniz', 'Euler and the 18th Century', '19th Century Rigour', 'Foundations Crisis', 'Modern Mathematics', 'Famous Unsolved Problems'] },
    { name: 'History of Science', topics: ['Ancient Natural Philosophy', 'Scientific Revolution', 'Enlightenment Science', 'Darwin and Evolution', '19th Century Physics', 'Einstein and Relativity', 'Quantum Revolution', 'Science and Society', 'Cold War Science', 'Biomedical Revolutions'] },
    { name: 'Holocaust Studies', topics: ['Rise of Nazi Germany', 'Antisemitism History', 'Ghettos', 'Extermination Camps', 'Resistance', 'Bystanders and Collaborators', 'Liberation', 'Nuremberg Trials', 'Memory and Commemoration', 'Comparative Genocide'] },
    { name: 'Horror Fiction', topics: ['Gothic Origins', 'Ghost Stories', 'H.P. Lovecraft', 'Stephen King', 'Psychological Horror', 'Body Horror', 'Folk Horror', 'Horror and Society', 'Monsters and Symbolism', 'Contemporary Horror'] },
    { name: 'Human Rights Law', topics: ['UDHR', 'ECHR', 'UN Human Rights System', 'Civil and Political Rights', 'Economic and Social Rights', 'Refugee Law', 'Children\'s Rights', 'Women\'s Rights', 'Enforcement Mechanisms', 'Cultural Relativism'] },
    { name: 'Human-Computer Interaction', topics: ['Usability Principles', 'User Research', 'Interaction Design', 'Prototyping', 'Accessibility', 'Cognitive Aspects', 'Mobile UX', 'Evaluating Interfaces', 'Social Computing', 'Emerging Interfaces'] },
    { name: 'Hydrology', topics: ['Water Cycle', 'Precipitation', 'Evapotranspiration', 'Streamflow', 'Groundwater', 'Flood Modelling', 'Drought', 'Catchment Hydrology', 'Water Quality', 'Remote Sensing in Hydrology'] },
    { name: 'Immunology', topics: ['Innate Immunity', 'Adaptive Immunity', 'Antibodies', 'T Cells', 'Autoimmune Diseases', 'Immunotherapy', 'Vaccines', 'Allergy', 'Immunodeficiency', 'Transplant Immunology'] },
    { name: 'Impressionism', topics: ['Origins in France', 'Monet', 'Renoir', 'Degas', 'Light and Colour', 'Plein Air Painting', 'Post-Impressionism', 'Impressionism and Photography', 'Music and Impressionism', 'Legacy and Influence'] },
    { name: 'Industrial Revolution', topics: ['Mechanisation', 'Factory System', 'Steam Power', 'Textile Industry', 'Social Impact', 'Child Labour', 'Urbanisation', 'Trade and Empire', 'Technological Innovation', 'Working Class Movements'] },
    { name: 'Infectious Disease', topics: ['Bacterial Infections', 'Viral Infections', 'Parasitic Disease', 'Fungal Infections', 'Transmission Routes', 'Antibiotic Resistance', 'Epidemics and Pandemics', 'Emerging Diseases', 'Tropical Medicine', 'Vaccination Programs'] },
    { name: 'Information Theory', topics: ['Entropy', 'Shannon\'s Theorem', 'Data Compression', 'Channel Capacity', 'Error Correction', 'Huffman Coding', 'Mutual Information', 'Kolmogorov Complexity', 'Rate-Distortion Theory', 'Applications'] },
    { name: 'Inorganic Chemistry', topics: ['Coordination Chemistry', 'Crystal Field Theory', 'Transition Metals', 'Main Group Chemistry', 'Bioinorganic Chemistry', 'Solid State Chemistry', 'Acids and Bases', 'Organometallic Chemistry', 'Catalysis', 'Industrial Inorganic Chemistry'] },
    { name: 'Intellectual Property Law', topics: ['Copyright', 'Patents', 'Trademarks', 'Trade Secrets', 'Moral Rights', 'Fair Use and Fair Dealing', 'IP and Technology', 'International IP', 'IP and Creativity', 'Enforcement'] },
    { name: 'International Economics', topics: ['Comparative Advantage', 'Trade Policy', 'Trade Agreements', 'Balance of Payments', 'Exchange Rates', 'Foreign Direct Investment', 'International Finance', 'Development and Trade', 'WTO', 'Globalisation'] },
    { name: 'International Law', topics: ['Sources of International Law', 'State Sovereignty', 'Use of Force', 'International Courts', 'Treaties', 'Diplomatic Relations', 'Law of the Sea', 'International Criminal Law', 'Humanitarian Law', 'Global Governance'] },
    { name: 'International Relations', topics: ['Diplomacy', 'International Law Basics', 'Realism', 'Liberalism', 'Constructivism', 'Foreign Policy Analysis', 'International Organisations', 'Conflict and War', 'Global Governance', 'Security Studies'] },
    { name: 'Islamic Golden Age', topics: ['House of Wisdom', 'Mathematics and Algebra', 'Astronomy', 'Medicine and Avicenna', 'Philosophy and Averroes', 'Literature and Poetry', 'Architecture', 'Trade Networks', 'Decline', 'Legacy to Europe'] },
    { name: 'Italian', topics: ['Pronunciation', 'Basic Grammar', 'Vocabulary', 'Verb Conjugation', 'Reading Comprehension', 'Conversation', 'Italian Culture', 'Regional Dialects', 'Business Italian', 'Italian Literature Introduction'] },
    { name: 'Japanese', topics: ['Hiragana', 'Katakana', 'Kanji', 'Basic Grammar', 'Keigo (Honorifics)', 'Reading Practice', 'Conversation', 'Japanese Culture', 'Verb Conjugation', 'JLPT Preparation'] },
    { name: 'Jazz', topics: ['Blues Origins', 'New Orleans Jazz', 'Swing Era', 'Bebop', 'Cool Jazz', 'Hard Bop', 'Modal Jazz', 'Improvisation', 'Jazz Harmony', 'Contemporary Jazz'] },
    { name: 'Journalism', topics: ['News Writing', 'Investigative Journalism', 'Broadcast Journalism', 'Data Journalism', 'Digital Media', 'Ethics in Journalism', 'Press Freedom', 'Interviewing Techniques', 'Photojournalism', 'Media Law'] },
    { name: 'Korean', topics: ['Hangul Script', 'Pronunciation', 'Basic Grammar', 'Verb Conjugation', 'Vocabulary', 'Reading Practice', 'Conversation', 'Korean Culture', 'Formal and Informal Speech', 'TOPIK Preparation'] },
    { name: 'Labour Economics', topics: ['Labour Supply and Demand', 'Wages', 'Unemployment', 'Trade Unions', 'Discrimination in Labour Markets', 'Human Capital Theory', 'Migration', 'Gig Economy', 'Minimum Wage', 'Labour Market Policy'] },
    { name: 'Landscape Architecture', topics: ['History of Landscape Design', 'Garden Design', 'Urban Landscape', 'Ecological Landscape', 'Site Analysis', 'Materials', 'Planting Design', 'Public Space', 'Sustainable Landscapes', 'Notable Landscape Architects'] },
    { name: 'Latin', topics: ['Declensions', 'Conjugations', 'Syntax', 'Roman Texts', 'Medieval Latin', 'Latin Prose Composition', 'Latin Poetry', 'Cicero', 'Virgil', 'Latin Influence on English'] },
    { name: 'Latin American Literature', topics: ['Colonial Literature', 'Romanticism', 'Modernismo', 'Magical Realism', 'García Márquez', 'Borges', 'Neruda and Poetry', 'Boom Literature', 'Feminist Latin American Writers', 'Contemporary Voices'] },
    { name: 'Legal Philosophy', topics: ['Natural Law', 'Legal Positivism', 'Ronald Dworkin', 'H.L.A. Hart', 'Justice', 'Rule of Law', 'Rights Theories', 'Critical Legal Studies', 'Feminist Jurisprudence', 'Law and Morality'] },
    { name: 'Linear Algebra', topics: ['Vector Spaces', 'Matrices', 'Eigenvalues', 'Linear Transformations', 'Inner Products', 'Orthogonality', 'Determinants', 'Singular Value Decomposition', 'Linear Systems', 'Applications in Data Science'] },
    { name: 'Linguistics', topics: ['Phonology', 'Morphology', 'Syntax', 'Semantics', 'Pragmatics', 'Historical Linguistics', 'Sociolinguistics', 'Psycholinguistics', 'Computational Linguistics', 'Language Acquisition'] },
    { name: 'Logic', topics: ['Propositional Logic', 'Predicate Logic', 'Proof Techniques', 'Modal Logic', 'Logical Fallacies', 'Deductive Reasoning', 'Inductive Reasoning', 'Set Theory Basics', 'Paradoxes', 'Formal Systems'] },
    { name: 'Macroeconomics', topics: ['GDP', 'Inflation', 'Monetary Policy', 'Fiscal Policy', 'International Trade', 'Business Cycles', 'Unemployment', 'Economic Growth', 'Exchange Rates', 'Global Financial System'] },
    { name: 'Machine Learning', topics: ['Supervised Learning', 'Unsupervised Learning', 'Neural Networks', 'Decision Trees', 'Support Vector Machines', 'Regularisation', 'Model Evaluation', 'Feature Engineering', 'Reinforcement Learning', 'Deep Learning Basics'] },
    { name: 'Magical Realism', topics: ['Origins in Latin America', 'García Márquez', 'Isabel Allende', 'Salman Rushdie', 'Magic vs Realism', 'African Magical Realism', 'European Influences', 'Postcolonial Themes', 'Film and Magical Realism', 'Contemporary Authors'] },
    { name: 'Mandarin Chinese', topics: ['Pinyin and Tones', 'Simplified Characters', 'Basic Grammar', 'Vocabulary', 'Reading Comprehension', 'Conversation', 'Business Mandarin', 'Chengyu (Idioms)', 'HSK Preparation', 'Chinese Culture'] },
    { name: 'Manufacturing Engineering', topics: ['Machining Processes', 'Casting and Moulding', 'Welding', 'Additive Manufacturing', 'Quality Control', 'Lean Manufacturing', 'Automation and Robotics', 'Materials Selection', 'Manufacturing Systems', 'Supply Chain'] },
    { name: 'Marine Biology', topics: ['Coral Reefs', 'Deep Sea Ecosystems', 'Marine Mammals', 'Plankton', 'Fisheries', 'Ocean Conservation', 'Invertebrate Biology', 'Marine Ecology', 'Seagrass and Kelp', 'Climate and Ocean Life'] },
    { name: 'Materials Science', topics: ['Crystal Structure', 'Mechanical Properties', 'Metals and Alloys', 'Ceramics', 'Polymers', 'Composites', 'Semiconductors', 'Nanomaterials', 'Biomaterials', 'Failure Analysis'] },
    { name: 'Measure Theory', topics: ['Sigma Algebras', 'Measurable Functions', 'Lebesgue Integral', 'Convergence Theorems', 'Product Measures', 'L^p Spaces', 'Radon-Nikodym Theorem', 'Probability via Measure Theory', 'Fourier Analysis', 'Applications'] },
    { name: 'Mechanical Engineering', topics: ['Statics', 'Dynamics', 'Mechanics of Materials', 'Thermodynamics', 'Fluid Mechanics', 'Heat Transfer', 'Machine Design', 'Manufacturing', 'Control Systems', 'CAD and Simulation'] },
    { name: 'Media Studies', topics: ['Media Theory', 'News and Journalism', 'Advertising Analysis', 'Film and Television', 'Digital Media', 'Social Media', 'Representation', 'Media Ownership', 'Audience Studies', 'Media and Democracy'] },
    { name: 'Medieval Art', topics: ['Byzantine Icons', 'Illuminated Manuscripts', 'Romanesque Art', 'Gothic Cathedral Art', 'Tapestries', 'Stained Glass', 'Medieval Sculpture', 'Reliquaries', 'Art and the Church', 'Transition to Renaissance'] },
    { name: 'Medieval History', topics: ['Feudalism', 'Crusades', 'Black Death', 'Monasticism', 'Medieval Warfare', 'Chivalry', 'Medieval Towns', 'Magna Carta', 'Holy Roman Empire', 'Late Medieval Crisis'] },
    { name: 'Meiji Japan', topics: ['Opening of Japan', 'Meiji Restoration', 'Modernisation', 'Industrialisation', 'Meiji Constitution', 'Military Modernisation', 'Education Reform', 'Western Influence', 'Sino-Japanese War', 'Rise to Imperial Power'] },
    { name: 'Mental Health', topics: ['Depression', 'Anxiety Disorders', 'Schizophrenia', 'Bipolar Disorder', 'PTSD', 'Eating Disorders', 'Mental Health Stigma', 'Therapy Approaches', 'Medication', 'Mental Health Policy'] },
    { name: 'Meteorology', topics: ['Atmosphere Structure', 'Weather Systems', 'Cloud Formation', 'Fronts', 'Severe Weather', 'Climate Patterns', 'Weather Forecasting', 'Jet Streams', 'El Niño', 'Weather Instruments'] },
    { name: 'Microbiology', topics: ['Bacteria', 'Viruses', 'Fungi', 'Microbial Genetics', 'Industrial Microbiology', 'Microbial Ecology', 'Pathogenic Microbes', 'Antibiotic Resistance', 'Microbiome', 'Sterilisation and Disinfection'] },
    { name: 'Microeconomics', topics: ['Supply and Demand', 'Elasticity', 'Market Structures', 'Consumer Theory', 'Production Theory', 'Externalities', 'Public Goods', 'Game Theory Basics', 'Behavioural Economics', 'Welfare Economics'] },
    { name: 'Migration Studies', topics: ['Types of Migration', 'Push and Pull Factors', 'Refugee Law', 'Economic Impacts', 'Cultural Integration', 'Diaspora Communities', 'Internal Migration', 'Climate Migration', 'Border Politics', 'Migrant Rights'] },
    { name: 'Military History', topics: ['Ancient Warfare', 'Medieval Battles', 'Age of Gunpowder', 'Napoleonic Warfare', 'World War I Tactics', 'World War II Strategy', 'Cold War Conflicts', 'Asymmetric Warfare', 'Naval History', 'Air Power'] },
    { name: 'Modernist Poetry', topics: ['Origins of Modernism', 'T.S. Eliot', 'Ezra Pound', 'W.B. Yeats', 'Imagism', 'Free Verse', 'Confessional Poetry', 'The Harlem Renaissance', 'Surrealism in Poetry', 'Legacy of Modernist Poetry'] },
    { name: 'Molecular Biology', topics: ['DNA Structure', 'Transcription', 'Translation', 'Gene Regulation', 'Molecular Techniques', 'PCR', 'Gel Electrophoresis', 'Recombinant DNA', 'Sequencing Methods', 'Non-Coding RNA'] },
    { name: 'Mongol Empire', topics: ['Genghis Khan', 'Conquest of Asia', 'Mongol Military', 'Pax Mongolica', 'Kublai Khan', 'Il-Khanate', 'Mongols and Religion', 'Mongol Empire Trade', 'Black Death Connection', 'Decline and Legacy'] },
    { name: 'Music Theory', topics: ['Scales and Modes', 'Intervals', 'Chords and Harmony', 'Rhythm and Metre', 'Counterpoint', 'Form and Analysis', 'Voice Leading', 'Modulation', 'Atonality', 'Ear Training'] },
    { name: 'Musicology', topics: ['Musicological Methods', 'Western Music History', 'Ethnomusicology', 'Music Analysis', 'Performance Practice', 'Music and Culture', 'Music and Technology', 'Popular Music Studies', 'Music Psychology', 'Archival Research'] },
    { name: 'Nanotechnology', topics: ['Nanoscale Science', 'Carbon Nanotubes', 'Quantum Dots', 'Nanomedicine', 'Nanosensors', 'Self-Assembly', 'Nanofabrication', 'Environmental Impacts', 'Nano-Electronics', 'Future of Nanotechnology'] },
    { name: 'Napoleonic Wars', topics: ['Rise of Napoleon', 'French Revolutionary Wars', 'Battle of Austerlitz', 'Peninsular War', 'Russian Campaign', 'Battle of Waterloo', 'Continental System', 'Napoleonic Law', 'Congress of Vienna', 'Legacy'] },
    { name: 'Narratology', topics: ['Story vs Discourse', 'Narrative Voice', 'Focalization', 'Time and Narrative', 'Character Theory', 'Narrative Structure', 'Unreliable Narrator', 'Intertextuality', 'Narrative in Film', 'Digital Narratives'] },
    { name: 'Nationalism Studies', topics: ['Origins of Nationalism', 'Ethnic vs Civic Nationalism', 'Nation-Building', 'Colonial Nationalism', 'Nationalism and Religion', 'Nationalist Movements', 'Globalisation and Nationalism', 'Populism', 'Secessionism', 'Post-National Identity'] },
    { name: 'Neurophilosophy', topics: ['Mind-Brain Identity', 'Eliminative Materialism', 'Consciousness', 'Free Will and Neuroscience', 'Moral Neuroscience', 'Perception and Reality', 'Memory and Personal Identity', 'Emotion and Reason', 'Mental Causation', 'Critique of Folk Psychology'] },
    { name: 'Neuroscience', topics: ['Neural Circuits', 'Synaptic Transmission', 'Brain Regions', 'Neuroplasticity', 'Neurodegenerative Diseases', 'Sensory Systems', 'Motor Systems', 'Cognitive Neuroscience', 'Developmental Neuroscience', 'Imaging Techniques'] },
    { name: 'Neuropsychology', topics: ['Brain and Behaviour', 'Traumatic Brain Injury', 'Stroke and Neuropsychology', 'Memory Disorders', 'Language Disorders', 'Attention Disorders', 'Dementia', 'Neuropsychological Assessment', 'Rehabilitation', 'Developmental Disorders'] },
    { name: 'Norse Mythology', topics: ['Asgard and the Nine Worlds', 'Odin', 'Thor', 'Loki', 'Creation Myth', 'Ragnarok', 'Valkyries', 'Norse Cosmology', 'Edda Texts', 'Influence on Culture'] },
    { name: 'Nuclear Physics', topics: ['Radioactivity', 'Nuclear Structure', 'Fission', 'Fusion', 'Nuclear Models', 'Particle Detectors', 'Nuclear Reactions', 'Radiation Safety', 'Nuclear Power', 'Nuclear Weapons'] },
    { name: 'Number Theory', topics: ['Prime Numbers', 'Divisibility', 'Modular Arithmetic', 'Diophantine Equations', 'Quadratic Residues', 'Continued Fractions', 'Elliptic Curves', 'Riemann Hypothesis', 'Cryptographic Applications', 'Algebraic Number Theory'] },
    { name: 'Numerical Analysis', topics: ['Floating Point Arithmetic', 'Root Finding', 'Interpolation', 'Numerical Integration', 'Numerical ODEs', 'Linear Systems', 'Eigenvalue Problems', 'Iterative Methods', 'Error Analysis', 'Finite Element Method'] },
    { name: 'Nutrition', topics: ['Macronutrients', 'Micronutrients', 'Energy Metabolism', 'Dietary Guidelines', 'Sports Nutrition', 'Clinical Nutrition', 'Nutritional Assessment', 'Malnutrition', 'Gut Microbiome', 'Nutrition and Chronic Disease'] },
    { name: 'Obstetrics', topics: ['Prenatal Care', 'Normal Labour', 'Complications of Pregnancy', 'Caesarean Section', 'Postnatal Care', 'Foetal Monitoring', 'Hypertension in Pregnancy', 'Gestational Diabetes', 'Premature Birth', 'Maternal Mortality'] },
    { name: 'Oceanography', topics: ['Ocean Circulation', 'Tides', 'Marine Geology', 'Chemical Oceanography', 'Biological Oceanography', 'Deep Ocean', 'Sea Level Change', 'Ocean and Climate', 'Coral Bleaching', 'Ocean Exploration'] },
    { name: 'Oncology', topics: ['Cancer Biology', 'Types of Cancer', 'Cancer Staging', 'Surgery', 'Chemotherapy', 'Radiotherapy', 'Immunotherapy', 'Targeted Therapy', 'Palliative Care', 'Cancer Prevention'] },
    { name: 'Operating Systems', topics: ['Process Management', 'Threads and Concurrency', 'Memory Management', 'Virtual Memory', 'File Systems', 'I/O Systems', 'Scheduling', 'Deadlocks', 'Security', 'Virtualisation'] },
    { name: 'Optics', topics: ['Reflection', 'Refraction', 'Diffraction', 'Interference', 'Polarisation', 'Lasers', 'Optical Fibres', 'Lenses and Mirrors', 'Wave Optics', 'Photonics'] },
    { name: 'Organic Chemistry', topics: ['Functional Groups', 'Reaction Mechanisms', 'Stereochemistry', 'Spectroscopy', 'Synthesis', 'Aromatic Chemistry', 'Carbonyl Chemistry', 'Amines', 'Polymers', 'Natural Products'] },
    { name: 'Organisational Psychology', topics: ['Motivation at Work', 'Leadership Theories', 'Team Dynamics', 'Organisational Culture', 'Job Satisfaction', 'Stress and Well-being', 'Selection and Recruitment', 'Organisational Change', 'Performance Management', 'Workplace Diversity'] },
    { name: 'Ottoman Empire', topics: ['Rise of the Ottomans', 'Suleiman the Magnificent', 'Ottoman Governance', 'Janissaries', 'Ottoman Religion', 'Architecture and Art', 'Ottoman Trade', 'Decline', 'Young Turks', 'Legacy'] },
    { name: 'Paediatrics', topics: ['Child Development', 'Paediatric Immunisation', 'Common Childhood Illnesses', 'Neonatology', 'Nutrition in Children', 'Genetic Disorders in Children', 'Child Mental Health', 'Adolescent Medicine', 'Paediatric Emergency', 'Chronic Disease in Childhood'] },
    { name: 'Palaeobotany', topics: ['Fossil Plants', 'Plant Evolution', 'Carboniferous Forests', 'Seed Plants Origins', 'Flowering Plant Origins', 'Pollen Analysis', 'Plant Extinctions', 'Climate Reconstruction', 'Amber and Preservation', 'Palaeobotany Methods'] },
    { name: 'Palaeoclimatology', topics: ['Ice Cores', 'Tree Rings', 'Sediment Records', 'Ocean Sediments', 'Past Ice Ages', 'Milankovitch Cycles', 'PETM Event', 'Snowball Earth', 'Climate and Human Evolution', 'Future Climate Lessons'] },
    { name: 'Palaeontology', topics: ['Fossilisation', 'Dinosaurs', 'Mass Extinctions', 'Marine Fossils', 'Early Life on Earth', 'Human Fossils', 'Plant Fossils', 'Evolution of Mammals', 'Cambrian Explosion', 'Dating Methods'] },
    { name: 'Particle Physics', topics: ['Standard Model', 'Quarks and Leptons', 'Force Carriers', 'Higgs Boson', 'Antimatter', 'Particle Accelerators', 'Neutrinos', 'CP Violation', 'Beyond Standard Model', 'Cosmological Implications'] },
    { name: 'Pathology', topics: ['Cell Injury', 'Inflammation', 'Neoplasia', 'Haemodynamic Disorders', 'Infectious Pathology', 'Immunological Pathology', 'Genetic Pathology', 'Cardiovascular Pathology', 'Respiratory Pathology', 'Neuropathology'] },
    { name: 'Peace Studies', topics: ['Peace Theory', 'Conflict Prevention', 'Peacebuilding', 'Nonviolent Resistance', 'Post-Conflict Reconciliation', 'Disarmament', 'Humanitarian Intervention', 'Human Security', 'Justice and Peace', 'Peace Movements'] },
    { name: 'Pedagogy', topics: ['Learning Theories', 'Curriculum Design', 'Assessment Methods', 'Differentiated Instruction', 'Classroom Management', 'Constructivism', 'Digital Pedagogy', 'Inclusive Education', 'Teacher Development', 'Education Policy'] },
    { name: 'Performance Art', topics: ['Origins of Performance Art', 'Fluxus', 'Marina Abramović', 'Body Art', 'Political Performance', 'Site-Specific Performance', 'Duration Art', 'Audience Participation', 'Digital Performance', 'Contemporary Practitioners'] },
    { name: 'Persian Empire', topics: ['Achaemenid Empire', 'Cyrus the Great', 'Darius I', 'Persian Government', 'Persian Wars with Greece', 'Zoroastrianism', 'Persian Art and Architecture', 'Royal Road', 'Alexander\'s Conquest', 'Legacy'] },
    { name: 'Pharmacology', topics: ['Drug Mechanisms', 'Pharmacokinetics', 'Pharmacodynamics', 'Drug Interactions', 'Analgesics', 'Antibiotics', 'Cardiovascular Drugs', 'CNS Drugs', 'Cancer Pharmacology', 'Drug Development'] },
    { name: 'Phenomenology', topics: ['Husserl', 'Heidegger', 'Intentionality', 'Being-in-the-World', 'Embodiment', 'Merleau-Ponty', 'Time Consciousness', 'Intersubjectivity', 'Phenomenology and Science', 'Applied Phenomenology'] },
    { name: 'Philosophy of Language', topics: ['Reference and Meaning', 'Speech Act Theory', 'Frege and Russell', 'Wittgenstein', 'Semantic Holism', 'Truth and Language', 'Language and Thought', 'Pragmatics', 'Metaphor', 'Indeterminacy of Translation'] },
    { name: 'Philosophy of Mind', topics: ['Consciousness', 'Dualism', 'Functionalism', 'Qualia', 'Free Will', 'The Hard Problem', 'Mental Causation', 'Eliminative Materialism', 'Extended Mind', 'Artificial Minds'] },
    { name: 'Philosophy of Science', topics: ['Scientific Method', 'Popper and Falsificationism', 'Kuhn and Paradigms', 'Scientific Realism', 'Induction Problem', 'Laws of Nature', 'Explanation', 'Reductionism', 'Values in Science', 'Underdetermination'] },
    { name: 'Photography', topics: ['Exposure Triangle', 'Composition', 'Portrait Photography', 'Landscape Photography', 'Lighting', 'Street Photography', 'Post-Processing', 'History of Photography', 'Film vs Digital', 'Contemporary Photographers'] },
    { name: 'Physical Chemistry', topics: ['Thermodynamics', 'Chemical Kinetics', 'Quantum Chemistry', 'Statistical Mechanics', 'Spectroscopy', 'Electrochemistry', 'Surface Chemistry', 'Molecular Orbital Theory', 'Phase Equilibria', 'Transport Phenomena'] },
    { name: 'Physiology', topics: ['Homeostasis', 'Cardiovascular Physiology', 'Respiratory Physiology', 'Renal Physiology', 'Neurophysiology', 'Endocrine System', 'Gastrointestinal Physiology', 'Exercise Physiology', 'Reproductive Physiology', 'Acid-Base Balance'] },
    { name: 'Planetary Science', topics: ['Terrestrial Planets', 'Gas Giants', 'Ice Giants', 'Moons', 'Asteroids and Comets', 'Planet Formation', 'Exoplanets', 'Planetary Atmospheres', 'Impact Cratering', 'Planetary Geology'] },
    { name: 'Plant Ecology', topics: ['Plant Communities', 'Succession', 'Plant-Soil Interactions', 'Plant-Animal Interactions', 'Invasive Species', 'Plant Adaptations', 'Fire Ecology', 'Tropical Forests', 'Grasslands', 'Global Change and Plants'] },
    { name: 'Political Economy', topics: ['Classical Political Economy', 'Marxist Political Economy', 'Keynesianism', 'Neoliberalism', 'Varieties of Capitalism', 'Global Political Economy', 'State and Market', 'Inequality', 'Financialisation', 'Green Political Economy'] },
    { name: 'Political Philosophy', topics: ['Social Contract', 'Justice', 'Liberty', 'Democracy Theory', 'Power and Authority', 'Equality', 'Communitarianism', 'Liberalism', 'Marxism', 'Republicanism'] },
    { name: 'Political Sociology', topics: ['State Theory', 'Social Movements', 'Political Parties', 'Voting Behaviour', 'Elite Theory', 'Political Culture', 'Civil Society', 'Nationalism', 'Democracy and Society', 'Global Power'] },
    { name: 'Population Biology', topics: ['Population Growth Models', 'Carrying Capacity', 'Age Structure', 'Interspecific Competition', 'Predator-Prey Models', 'Metapopulations', 'Island Biogeography', 'Minimum Viable Population', 'Extinction Risks', 'Conservation Genetics'] },
    { name: 'Post-Colonial Studies', topics: ['Colonialism and Its Legacy', 'Frantz Fanon', 'Edward Said and Orientalism', 'Subaltern Studies', 'Hybridity', 'Mimicry', 'Decolonisation', 'Postcolonial Literature', 'Race and Empire', 'Global South Perspectives'] },
    { name: 'Postmodern Fiction', topics: ['Metafiction', 'Intertextuality', 'Unreliable Narrators', 'Thomas Pynchon', 'Don DeLillo', 'Postmodern Play', 'Magical Elements', 'Fragmented Narrative', 'History in Postmodern Fiction', 'Critiques of Postmodernism'] },
    { name: 'Probability', topics: ['Sample Spaces', 'Conditional Probability', 'Bayes Theorem', 'Random Variables', 'Probability Distributions', 'Central Limit Theorem', 'Law of Large Numbers', 'Generating Functions', 'Markov Chains', 'Stochastic Processes'] },
    { name: 'Product Design', topics: ['Design Process', 'User Research', 'Prototyping', 'Materials and Manufacturing', 'Ergonomics', 'Sustainability in Design', 'Design History', 'Digital Product Design', 'Branding', 'Design Thinking'] },
    { name: 'Propaganda Studies', topics: ['Definition and History', 'World War I Propaganda', 'Nazi Propaganda', 'Soviet Propaganda', 'Cold War Propaganda', 'Advertising and Propaganda', 'Digital Propaganda', 'Counter-Propaganda', 'Propaganda Techniques', 'Media Literacy'] },
    { name: 'Psycholinguistics', topics: ['Language Acquisition', 'Speech Perception', 'Word Recognition', 'Sentence Processing', 'Language Production', 'Bilingualism', 'Language and Memory', 'Reading', 'Language Disorders', 'Neurolinguistics'] },
    { name: 'Psychiatry', topics: ['Mental Status Examination', 'Psychotic Disorders', 'Mood Disorders', 'Personality Disorders', 'Anxiety Disorders', 'Addiction Psychiatry', 'Child Psychiatry', 'Biological Psychiatry', 'Psychotherapy', 'Psychiatric Ethics'] },
    { name: 'Psychology', topics: ['Research Methods', 'Biological Psychology', 'Social Psychology', 'Clinical Psychology', 'Abnormal Psychology', 'Developmental Psychology', 'Cognitive Psychology', 'Personality Theories', 'Motivation', 'Health Psychology'] },
    { name: 'Public Administration', topics: ['Bureaucracy Theory', 'Public Policy Process', 'Public Budgeting', 'Administrative Law', 'E-Government', 'Intergovernmental Relations', 'Ethics in Public Service', 'Performance Management', 'Public Sector Reform', 'Comparative Administration'] },
    { name: 'Public Health', topics: ['Health Promotion', 'Disease Prevention', 'Health Policy', 'Global Health', 'Environmental Health', 'Mental Health in Public Health', 'Epidemiology Basics', 'Social Determinants', 'Health Inequalities', 'Pandemic Preparedness'] },
    { name: 'Public International Law', topics: ['Customary International Law', 'Treaty Law', 'Statehood and Recognition', 'Use of Force', 'International Criminal Court', 'Law of the Sea', 'Diplomatic Immunity', 'Human Rights Law', 'Environmental International Law', 'Dispute Settlement'] },
    { name: 'Public Policy', topics: ['Policy Cycle', 'Problem Definition', 'Policy Analysis', 'Decision Making', 'Implementation', 'Evaluation', 'Evidence-Based Policy', 'Stakeholder Analysis', 'Comparative Policy', 'Policy Failure'] },
    { name: 'Quantum Computing', topics: ['Qubits', 'Superposition', 'Entanglement', 'Quantum Gates', 'Quantum Algorithms', 'Shor\'s Algorithm', 'Grover\'s Algorithm', 'Error Correction', 'Quantum Hardware', 'Quantum Advantage'] },
    { name: 'Quantum Field Theory', topics: ['Fields and Particles', 'Feynman Diagrams', 'QED', 'QCD', 'Gauge Theories', 'Renormalisation', 'Symmetry Breaking', 'Higgs Mechanism', 'Path Integrals', 'Beyond Standard Model'] },
    { name: 'Race Studies', topics: ['Concepts of Race', 'History of Racism', 'Systemic Racism', 'Whiteness Studies', 'Critical Race Theory', 'Race and Law', 'Race and Health', 'Anti-Racism', 'Intersectionality', 'Global Perspectives on Race'] },
    { name: 'Radio Astronomy', topics: ['Radio Telescopes', 'Cosmic Radio Sources', 'Pulsars', 'The CMB', 'Active Galaxies', 'Hydrogen Line', 'SETI', 'Radio Interferometry', 'Masers', 'History of Radio Astronomy'] },
    { name: 'Real Analysis', topics: ['Real Number System', 'Sequences and Limits', 'Continuity', 'Differentiation', 'Riemann Integration', 'Series', 'Uniform Convergence', 'Metric Spaces', 'Compactness', 'Measure Theory Introduction'] },
    { name: 'Reformation History', topics: ['Martin Luther', 'Causes of the Reformation', 'Calvin and Reformed Theology', 'English Reformation', 'Council of Trent', 'Anabaptists', 'Reformation and Print', 'Wars of Religion', 'Social Impact', 'Legacy'] },
    { name: 'Relativity', topics: ['Special Relativity', 'Time Dilation', 'Length Contraction', 'Mass-Energy Equivalence', 'Spacetime', 'General Relativity', 'Curved Spacetime', 'Black Holes and GR', 'Gravitational Waves', 'Tests of Relativity'] },
    { name: 'Religious Studies', topics: ['World Religions Overview', 'Sacred Texts', 'Ritual and Practice', 'Mysticism', 'Religion and Science', 'Secularisation', 'New Religious Movements', 'Religion and Politics', 'Gender and Religion', 'Religion and Ethics'] },
    { name: 'Renaissance Art', topics: ['Italian Renaissance', 'Northern Renaissance', 'Linear Perspective', 'Leonardo da Vinci', 'Michelangelo', 'Raphael', 'Venetian Painting', 'Patronage', 'Sculpture', 'Mannerism'] },
    { name: 'Rhetoric', topics: ['Classical Rhetoric', 'Aristotle\'s Rhetoric', 'Cicero and Roman Oratory', 'Persuasion Techniques', 'Ethos, Pathos, Logos', 'Modern Rhetoric', 'Political Speech', 'Figures of Speech', 'Debate', 'Digital Rhetoric'] },
    { name: 'Risk Management', topics: ['Risk Identification', 'Risk Assessment', 'Quantitative Risk Analysis', 'Risk Mitigation', 'Financial Risk', 'Operational Risk', 'Enterprise Risk Management', 'Cyber Risk', 'Crisis Management', 'Insurance Basics'] },
    { name: 'Robotics', topics: ['Kinematics', 'Sensors', 'Actuators', 'Control Systems', 'Path Planning', 'Robot Operating System', 'Computer Vision for Robots', 'Human-Robot Interaction', 'Industrial Robotics', 'Autonomous Vehicles'] },
    { name: 'Roman History', topics: ['Roman Republic', 'Punic Wars', 'Julius Caesar', 'Transition to Empire', 'Augustus and the Principate', 'Pax Romana', 'Roman Military', 'Roman Law', 'Crisis of the Third Century', 'Fall of the Western Roman Empire'] },
    { name: 'Roman Mythology', topics: ['Roman Gods', 'Roman vs Greek Mythology', 'Foundation Myths', 'Romulus and Remus', 'Aeneid', 'Ovid\'s Metamorphoses', 'Underworld', 'Roman Religion and State', 'Mystery Cults', 'Legacy in Western Culture'] },
    { name: 'Russian Literature', topics: ['Pushkin', 'Gogol', 'Dostoevsky', 'Tolstoy', 'Chekhov', 'Turgenev', 'Silver Age Poetry', 'Soviet Era Writing', 'Bulgakov', 'Contemporary Russian Literature'] },
    { name: 'Russian Revolution', topics: ['Late Tsarist Russia', '1905 Revolution', 'World War I and Russia', 'February Revolution', 'October Revolution', 'Lenin and Bolsheviks', 'Civil War', 'Red Terror', 'Formation of USSR', 'Legacy'] },
    { name: 'Science Communication', topics: ['Public Understanding of Science', 'Science Journalism', 'Communicating Uncertainty', 'Science and Social Media', 'Visualising Data', 'Science Policy Communication', 'Misinformation', 'Science Writing', 'Documentaries', 'Engaging Public'] },
    { name: 'Science Fiction', topics: ['Origins of Sci-Fi', 'Jules Verne and H.G. Wells', 'Golden Age Sci-Fi', 'Cyberpunk', 'Feminist Science Fiction', 'Dystopian Fiction', 'Hard vs Soft Sci-Fi', 'Film and TV Sci-Fi', 'Afrofuturism', 'Contemporary Sci-Fi'] },
    { name: 'Sculpture', topics: ['Ancient Sculpture', 'Greek and Roman Sculpture', 'Medieval Sculpture', 'Renaissance Sculpture', 'Baroque Sculpture', 'Rodin', 'Abstract Sculpture', 'Installation Art', 'Materials and Techniques', 'Contemporary Sculpture'] },
    { name: 'Seismology', topics: ['Earthquake Causes', 'Seismic Waves', 'Richter and Moment Magnitude', 'Seismographs', 'Fault Systems', 'Earthquake Hazards', 'Tsunami Generation', 'Earthquake Prediction', 'Earth\'s Interior', 'Induced Seismicity'] },
    { name: 'Semiotics', topics: ['Sign, Signifier, Signified', 'Saussure', 'Peirce', 'Denotation and Connotation', 'Myth and Ideology', 'Roland Barthes', 'Visual Semiotics', 'Semiotics of Film', 'Narrative Semiotics', 'Applied Semiotics'] },
    { name: 'Set Theory', topics: ['Naive Set Theory', 'Zermelo-Fraenkel Axioms', 'Cardinality', 'Ordinal Numbers', 'Cantor\'s Theorem', 'Continuum Hypothesis', 'Axiomatic Set Theory', 'Well-Ordering', 'Infinite Sets', 'Set Theory and Logic'] },
    { name: 'Silk Road', topics: ['Origins of the Silk Road', 'Trade Goods', 'Cultural Exchange', 'Religion along the Silk Road', 'Cities and Oases', 'Chinese Perspective', 'Islamic Empires and Trade', 'Mongol Empire and Trade', 'Maritime Silk Road', 'Legacy and Modern Belt and Road'] },
    { name: 'Social Choice Theory', topics: ['Arrow\'s Impossibility Theorem', 'Voting Systems', 'Condorcet Paradox', 'Social Welfare Functions', 'Preference Aggregation', 'Majority Rule', 'Strategic Voting', 'Judgement Aggregation', 'Fair Division', 'Applications'] },
    { name: 'Social Psychology', topics: ['Conformity', 'Obedience', 'Attitudes and Persuasion', 'Group Dynamics', 'Prejudice and Discrimination', 'Social Identity', 'Prosocial Behaviour', 'Aggression', 'Interpersonal Attraction', 'Social Cognition'] },
    { name: 'Social Work', topics: ['Social Work Values', 'Case Management', 'Child Protection', 'Mental Health Social Work', 'Community Social Work', 'Social Work Law', 'Working with Families', 'Older Adults', 'Anti-Oppressive Practice', 'Social Work Research'] },
    { name: 'Sociology', topics: ['Social Stratification', 'Sociological Theory', 'Culture and Society', 'Social Institutions', 'Deviance', 'Race and Ethnicity', 'Gender and Society', 'Globalisation', 'Research Methods', 'Sociology of Health'] },
    { name: 'Software Engineering', topics: ['Requirements Engineering', 'Design Patterns', 'Testing Strategies', 'Version Control', 'Agile Methodology', 'System Architecture', 'Code Review', 'Continuous Integration', 'Software Security', 'Technical Debt'] },
    { name: 'Soil Science', topics: ['Soil Formation', 'Soil Texture', 'Soil Chemistry', 'Soil Biology', 'Nutrient Cycles', 'Soil Water', 'Soil Classification', 'Land Degradation', 'Soil and Climate', 'Sustainable Soil Management'] },
    { name: 'Solid State Physics', topics: ['Crystal Structure', 'Band Theory', 'Semiconductors', 'Metals and Conductors', 'Superconductivity', 'Magnetism', 'Phonons', 'Optical Properties', 'Defects', 'Nanoscale Effects'] },
    { name: 'Sound Engineering', topics: ['Sound Fundamentals', 'Microphones', 'Mixing Consoles', 'Equalization', 'Compression', 'Digital Audio', 'Studio Recording', 'Live Sound', 'Mastering', 'Acoustics for Engineers'] },
    { name: 'Space Exploration', topics: ['History of Space Exploration', 'Moon Landings', 'Space Stations', 'Robotic Missions', 'Mars Exploration', 'Space Telescopes', 'Commercial Spaceflight', 'Life Support', 'Satellite Technology', 'Future of Space Exploration'] },
    { name: 'Spanish', topics: ['Pronunciation', 'Basic Grammar', 'Vocabulary', 'Verb Conjugation', 'Subjunctive Mood', 'Reading Comprehension', 'Conversation', 'Regional Varieties', 'Business Spanish', 'Spanish Literature Introduction'] },
    { name: 'Sports Science', topics: ['Exercise Physiology', 'Sports Psychology', 'Biomechanics', 'Strength and Conditioning', 'Sports Nutrition', 'Injury Prevention', 'Talent Identification', 'Performance Analysis', 'Recovery Methods', 'Ethics in Sport'] },
    { name: 'Statistics', topics: ['Descriptive Statistics', 'Probability Basics', 'Hypothesis Testing', 'Confidence Intervals', 'Regression Analysis', 'ANOVA', 'Non-Parametric Tests', 'Bayesian Statistics', 'Experimental Design', 'Statistical Computing'] },
    { name: 'Stoicism', topics: ['Core Principles', 'Marcus Aurelius', 'Epictetus', 'Seneca', 'The Stoic View of Nature', 'Stoic Ethics', 'Emotions in Stoicism', 'Stoicism vs Epicureanism', 'Modern Stoicism', 'Practical Exercises'] },
    { name: 'Structural Biology', topics: ['Protein Structure', 'X-Ray Crystallography', 'Cryo-EM', 'NMR Spectroscopy', 'Nucleic Acid Structure', 'Membrane Proteins', 'Enzyme Mechanisms', 'Structural Genomics', 'Drug Design', 'Molecular Machines'] },
    { name: 'Sustainability', topics: ['Renewable Energy', 'Circular Economy', 'Sustainable Agriculture', 'Green Building', 'Sustainable Cities', 'Climate Action', 'Biodiversity Conservation', 'Sustainable Finance', 'Life Cycle Assessment', 'Policy Frameworks'] },
    { name: 'Swahili', topics: ['Swahili Script and Pronunciation', 'Noun Classes', 'Verb Conjugation', 'Vocabulary', 'Grammar Fundamentals', 'Reading Practice', 'Conversation', 'East African Culture', 'Swahili Literature', 'Swahili as Lingua Franca'] },
    { name: 'Theatre Studies', topics: ['History of Theatre', 'Greek Drama', 'Elizabethan Theatre', 'Modern Drama', 'Brecht', 'Stanislavski', 'Theatre Design', 'Physical Theatre', 'Musical Theatre', 'Contemporary Playwrights'] },
    { name: 'Theoretical Computer Science', topics: ['Automata Theory', 'Formal Languages', 'Computability', 'Complexity Theory', 'P vs NP', 'Algorithms Theory', 'Cryptography Theory', 'Information Theory', 'Quantum Computation', 'Logic in Computer Science'] },
    { name: 'Thermodynamics', topics: ['Zeroth Law', 'First Law', 'Second Law', 'Third Law', 'Entropy', 'Heat Transfer', 'Phase Transitions', 'Thermodynamic Cycles', 'Statistical Thermodynamics', 'Applications'] },
    { name: 'Topology', topics: ['Topological Spaces', 'Continuity', 'Connectedness', 'Compactness', 'Homeomorphisms', 'Manifolds', 'Fundamental Group', 'Homotopy', 'Homology', 'Algebraic Topology'] },
    { name: 'Toxicology', topics: ['Dose-Response Relationships', 'Routes of Exposure', 'Mechanisms of Toxicity', 'Organ Toxicology', 'Environmental Toxicology', 'Food Toxicology', 'Forensic Toxicology', 'Regulatory Toxicology', 'Risk Assessment', 'Antidotes and Treatment'] },
    { name: 'Translation Studies', topics: ['Theory of Translation', 'Equivalence', 'Literary Translation', 'Localisation', 'Machine Translation', 'Interpreting', 'Ethics of Translation', 'Postcolonial Translation', 'Bible Translation History', 'Subtitling'] },
    { name: 'Turkish', topics: ['Alphabet and Pronunciation', 'Vowel Harmony', 'Agglutination', 'Verb Conjugation', 'Vocabulary', 'Grammar Fundamentals', 'Reading Comprehension', 'Conversation', 'Turkish Culture', 'Ottoman vs Modern Turkish'] },
    { name: 'Typography', topics: ['History of Type', 'Typeface Classification', 'Readability and Legibility', 'Layout and Grid', 'Web Typography', 'Type and Branding', 'Calligraphy', 'Custom Type Design', 'Type in Motion', 'Contemporary Typography'] },
    { name: 'Urban Planning', topics: ['History of City Planning', 'Zoning', 'Transport Planning', 'Housing Policy', 'Urban Regeneration', 'Sustainable Cities', 'Public Space', 'Smart Cities', 'Community Participation', 'Urban Planning Law'] },
    { name: 'Veterinary Science', topics: ['Animal Anatomy', 'Animal Diseases', 'Veterinary Surgery', 'Farm Animal Medicine', 'Small Animal Medicine', 'Wildlife Medicine', 'Zoonotic Diseases', 'Animal Nutrition', 'Veterinary Pharmacology', 'Animal Welfare'] },
    { name: 'Viking Age', topics: ['Norse Society', 'Viking Ships', 'Raids and Invasions', 'Scandinavian Settlements', 'Trade Networks', 'Viking Religion', 'Sagas', 'Runes', 'Exploration and America', 'End of the Viking Age'] },
    { name: 'Virology', topics: ['Viral Structure', 'Replication Cycles', 'Pathogenesis', 'Antiviral Therapies', 'Emerging Viruses', 'Influenza', 'HIV', 'Coronaviruses', 'Vaccine Development', 'Viral Evolution'] },
    { name: 'Volcanology', topics: ['Eruption Types', 'Magma Chemistry', 'Volcanic Hazards', 'Monitoring Techniques', 'Famous Eruptions', 'Volcanic Landforms', 'Submarine Volcanoes', 'Supervolcanoes', 'Volcanoes and Climate', 'Volcanic Benefits'] },
    { name: 'Wildlife Conservation', topics: ['Biodiversity Loss', 'Endangered Species', 'Protected Areas', 'Anti-Poaching', 'Wildlife Law', 'Captive Breeding', 'Rewilding', 'Conservation Genetics', 'Community Conservation', 'Conservation Economics'] },
    { name: 'World War I', topics: ['Causes', 'Alliance Systems', 'Trench Warfare', 'Major Battles', 'The Western Front', 'Eastern Front', 'Home Front', 'War at Sea', 'Treaty of Versailles', 'Legacy'] },
    { name: 'World War II', topics: ['Rise of Fascism', 'Blitzkrieg', 'Battle of Britain', 'Eastern Front', 'Holocaust', 'Pacific Theatre', 'D-Day', 'Home Front', 'Atomic Bomb', 'Post-War Order'] },
    { name: 'Zoology', topics: ['Animal Classification', 'Vertebrate Biology', 'Invertebrate Biology', 'Animal Physiology', 'Evolutionary Zoology', 'Animal Ecology', 'Ethology', 'Comparative Anatomy', 'Conservation Biology', 'Marine Zoology'] },
];

// ============================================================
// Main
// ============================================================

async function main() {
    const adminId = process.env.ADMIN_ID;
    if (!adminId) { console.error('ADMIN_ID not set in .env'); process.exit(1); }
    if (!process.env.XAI_API_KEY) { console.error('XAI_API_KEY not set in .env'); process.exit(1); }
    const personalFeed = await Feeds.findOne({ where: { feed_owner: adminId, is_group: false } });
    if (!personalFeed) { console.error(`Personal feed not found for ADMIN_ID: ${adminId}`); process.exit(1); }
    const viewerFeedId = personalFeed.feed_id;
    const defaultPhoto = process.env.DEFAULT_GROUP_IMAGE || '';
    const total = SUBJECTS.length;
    // ── Phase 1: Image search + DB creation ───────────────────────────────────
    console.log(`Phase 1/4: Creating ${total} feeds and channels...\n`);
    const feedData = []; // { feedId, subjectName, topicChannels }
    let completedTimes = [];
    const eta = (done) => {
        if (completedTimes.length === 0) return '?';
        const avg = completedTimes.reduce((a, b) => a + b, 0) / completedTimes.length;
        const secs = Math.round((total - done) * avg);
        return secs >= 60 ? `${Math.floor(secs / 60)}m ${secs % 60}s` : `${secs}s`;
    };
    for (let i = 0; i < total; i++) {
        const { name: subjectName, topics } = SUBJECTS[i];
        const startTime = Date.now();
        process.stdout.write(`[${i + 1}/${total}] ${subjectName} — image...`);
        try {
            // Check if feed already exists
            const existingFeed = await Feeds.findOne({ where: { feed_name: subjectName, is_group: true } });
            if (existingFeed) {
                const existingChannels = await FeedChannels.findAll({
                    where: { feed_id: existingFeed.feed_id, channel_name: { [Op.ne]: 'Main' } },
                    attributes: ['channel_id', 'channel_name'],
                });
                feedData.push({ feedId: existingFeed.feed_id, subjectName, topicChannels: existingChannels });
                console.log(` (exists, skipping)`);
                continue;
            }

            let feedPhoto = defaultPhoto;
            const imageResult = await fetchOpenverseImage(subjectName);
            if (imageResult?.url) {
                feedPhoto = imageResult.url;
                process.stdout.write(` ✓`);
            } else {
                process.stdout.write(` (default)`);
            }
            process.stdout.write(` | feed + channels...`);
            const feedId = v4();
            await Feeds.create({
                feed_id: feedId,
                feed_name: subjectName,
                feed_photo: feedPhoto,
                follower_count: 1,
                type: 'public',
                is_group: true,
                feed_owner: process.env.ADMIN_ID,
            });
            const topicChannels = [];
            await FeedChannels.create({
                channel_id: v4(),
                channel_name: 'Main',
                feed_id: feedId,
                is_posts: true,
                is_chat: true,
                display_order: 0,
            });
            for (let t = 0; t < topics.length; t++) {
                const ch = await FeedChannels.create({
                    channel_id: v4(),
                    channel_name: topics[t],
                    feed_id: feedId,
                    is_posts: true,
                    is_chat: true,
                    display_order: t + 1,
                });
                topicChannels.push({ channel_id: ch.channel_id, channel_name: ch.channel_name });
            }
            const existingFollower = await Followers.findOne({ where: { follower_id: viewerFeedId, feed_id: feedId } });
            if (!existingFollower) {
                await Followers.create({ follow_id: v4(), follower_id: viewerFeedId, feed_id: feedId });
            }
            feedData.push({ feedId, subjectName, topicChannels });
            const elapsed = (Date.now() - startTime) / 1000;
            completedTimes.push(elapsed);
            if (completedTimes.length > 10) completedTimes.shift();
            console.log(` ✓ | ${elapsed.toFixed(1)}s — ETA: ${eta(i + 1)}`);
        } catch (err) {
            console.log(` FAILED`);
            console.error(`  ${err.message}`);
        }
    }
    // ── Phase 2: Build + submit batch ─────────────────────────────────────────
    // Skip subjects that already have a knowledge graph
    const needsGraph = [];
    for (const d of feedData) {
        const existing = await KnowledgeGraphs.findOne({ where: { feed_id: d.feedId } });
        if (!existing) needsGraph.push(d);
    }
    if (needsGraph.length === 0) {
        console.log('\nAll knowledge graphs already exist. Seed complete.');
        process.exit(0);
    }
    console.log(`\nPhase 2/4: Submitting batch of ${needsGraph.length} knowledge graph requests (${feedData.length - needsGraph.length} already exist)...`);
    const batchRequests = needsGraph.map(({ feedId, subjectName, topicChannels }) => ({
        custom_id: feedId,
        method: 'POST',
        url: '/v1/chat/completions',
        body: {
            model: 'grok-4-1-fast-non-reasoning',
            max_tokens: 8192,
            response_format: { type: 'json_object' },
            messages: [
                { role: 'system', content: GRAPH_SYSTEM_PROMPT },
                { role: 'user', content: `Create a knowledge graph for the subject "${subjectName}" with these topics: ${topicChannels.map(t => t.channel_name).join(', ')}` },
            ],
        },
    }));
    const batchInputPath = path.join(__dirname, '..', 'temp_batch_input.jsonl');
    fs.writeFileSync(batchInputPath, batchRequests.map(r => JSON.stringify(r)).join('\n'));
    const uploadedFile = await grok.files.create({
        file: await toFile(fs.createReadStream(batchInputPath), 'batch_input.jsonl', { type: 'application/jsonl' }),
        purpose: 'batch',
    });
    fs.unlinkSync(batchInputPath);
    const batch = await grok.batches.create({
        input_file_id: uploadedFile.id,
        endpoint: '/v1/chat/completions',
        completion_window: '24h',
        // @ts-ignore — xAI requires name, OpenAI SDK doesn't type it
        name: 'seed-knowledge-graphs',
    });
    const batchId = batch.batch_id;
    console.log(`  Batch submitted: ${batchId}`);

    // ── Phase 3: Poll ──────────────────────────────────────────────────────────
    // xAI uses { state: { num_pending, num_success, num_error, num_requests } }
    // Batch is done when num_pending === 0 and num_requests > 0
    console.log('\nPhase 3/4: Waiting for batch to complete (polling every 30s)...');

    const retrieveBatch = () => fetch(`https://api.x.ai/v1/batches/${batchId}`, {
        headers: { Authorization: `Bearer ${process.env.XAI_API_KEY}`, 'Content-Type': 'application/json' },
    }).then(r => r.json());

    let batchStatus = await retrieveBatch();
    while (batchStatus.state?.num_pending !== 0 || batchStatus.state?.num_requests === 0) {
        await sleep(30000);
        batchStatus = await retrieveBatch();
        const s = batchStatus.state || {};
        console.log(`  [${new Date().toLocaleTimeString()}] ${s.num_success || 0}/${s.num_requests || 0} done, ${s.num_error || 0} failed, ${s.num_pending || 0} pending`);
    }

    const s = batchStatus.state || {};
    if (s.num_error > 0 && s.num_success === 0) {
        console.error(`Batch failed entirely: ${s.num_error} errors`);
        process.exit(1);
    }
    console.log(`  Batch complete: ${s.num_success} succeeded, ${s.num_error} failed.`);

    // ── Phase 4: Save graphs to DB ─────────────────────────────────────────────
    console.log('\nPhase 4/4: Saving knowledge graphs...\n');

    // Fetch all results via xAI's paginated results endpoint
    const allResults = [];
    let paginationToken = undefined;
    do {
        const url = new URL(`https://api.x.ai/v1/batches/${batchId}/results`);
        url.searchParams.set('page_size', '100');
        if (paginationToken) url.searchParams.set('pagination_token', paginationToken);
        const res = await fetch(url, { headers: { Authorization: `Bearer ${process.env.XAI_API_KEY}` } });
        const data = await res.json();
        if (!res.ok) { console.error('Failed to fetch results:', JSON.stringify(data)); process.exit(1); }
        allResults.push(...(data.results || []));
        paginationToken = data.pagination_token || null;
    } while (paginationToken);

    const feedDataMap = Object.fromEntries(needsGraph.map(d => [d.feedId, d]));
    let saved = 0, failed = 0;
    let totalInputTokens = 0, totalOutputTokens = 0;

    for (const result of allResults) {
        const data = feedDataMap[result.batch_request_id];
        if (!data) continue;

        const completion = result.batch_result?.response?.chat_get_completion;
        if (!completion) {
            console.log(`  FAILED: ${data.subjectName} — no completion in response`);
            failed++;
            continue;
        }

        totalInputTokens += completion.usage?.prompt_tokens || 0;
        totalOutputTokens += completion.usage?.completion_tokens || 0;

        try {
            const content = completion.choices[0].message.content;
            const parsed = JSON.parse(content);
            const nodeCount = await saveGraph(data.feedId, data.subjectName, data.topicChannels, parsed);
            console.log(`  ✓ ${data.subjectName} (${nodeCount} nodes)`);
            saved++;
        } catch (err) {
            console.log(`  FAILED: ${data.subjectName} — ${err.message}`);
            failed++;
        }
    }
    // Batch API pricing for grok-4-1-fast-non-reasoning (50% discount applied):
    // $0.10/M input, $0.25/M output
    const inputCost = (totalInputTokens / 1_000_000) * 0.10;
    const outputCost = (totalOutputTokens / 1_000_000) * 0.25;
    const totalCost = inputCost + outputCost;
    console.log(`\nGraphs: ${saved} saved, ${failed} failed`);
    console.log(`Tokens: ${totalInputTokens.toLocaleString()} input, ${totalOutputTokens.toLocaleString()} output`);
    console.log(`Cost:   $${inputCost.toFixed(4)} input + $${outputCost.toFixed(4)} output = $${totalCost.toFixed(4)} total (batch rate)`);
    console.log('Seed complete.');
    process.exit(0);
}

main().catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
});