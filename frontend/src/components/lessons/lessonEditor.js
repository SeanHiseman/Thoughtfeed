import api from '../../api';
import { DragDropContext, Droppable, Draggable } from 'react-beautiful-dnd';
import { FaCircleNotch, FaGripVertical, FaMinus, FaPlus, FaSave, FaTimes, FaTrash } from 'react-icons/fa';
import { useCallback, useState } from 'react';

const parseLessonContent = (lc) => {
    const parsed = typeof lc === 'string' ? JSON.parse(lc) : lc;
    return JSON.parse(JSON.stringify(parsed));
};

const ConceptsEditor = ({ concepts, onChange }) => (
    <div className="lesson-editor-concepts">
        <label className="lesson-editor-label">Concepts</label>
        {(concepts || []).map((c, i) => (
            <div key={i} className="lesson-editor-option-row">
                <input className="lesson-editor-input" value={c} onChange={e => {
                    const copy = [...concepts];
                    copy[i] = e.target.value;
                    onChange(copy);
                }} />
                <button className="lesson-editor-icon-btn lesson-editor-delete-btn" title="Remove" onClick={() => {
                    onChange(concepts.filter((_, j) => j !== i));
                }}><FaMinus /></button>
            </div>
        ))}
        <button className="lesson-editor-add-btn" onClick={() => onChange([...(concepts || []), ''])}><FaPlus /> Add concept</button>
    </div>
);

const SourcesEditor = ({ sources, onChange }) => (
    <div className="lesson-editor-sources">
        <label className="lesson-editor-label">Sources</label>
        {(sources || []).map((src, i) => (
            <div key={i} className="lesson-editor-source-row">
                <input className="lesson-editor-input" placeholder="Title" value={src.title || ''} onChange={e => {
                    const copy = [...sources];
                    copy[i] = { ...copy[i], title: e.target.value };
                    onChange(copy);
                }} />
                <input className="lesson-editor-input" placeholder="URL" value={src.url || ''} onChange={e => {
                    const copy = [...sources];
                    copy[i] = { ...copy[i], url: e.target.value };
                    onChange(copy);
                }} />
                <button className="lesson-editor-icon-btn lesson-editor-delete-btn" title="Remove source" onClick={() => {
                    onChange(sources.filter((_, j) => j !== i));
                }}><FaTrash /></button>
            </div>
        ))}
        <button className="lesson-editor-add-btn" onClick={() => onChange([...(sources || []), { title: '', url: '' }])}><FaPlus /> Add source</button>
    </div>
);

const SectionBlock = ({ section, index, onChange, onRemove }) => {
    const update = (field, value) => {
        onChange(index, { ...section, [field]: value });
    };
    const updateNested = (path, value) => {
        const copy = JSON.parse(JSON.stringify(section));
        const keys = path.split('.');
        let obj = copy;
        for (let i = 0; i < keys.length - 1; i++) {
            const k = isNaN(keys[i]) ? keys[i] : Number(keys[i]);
            obj = obj[k];
        }
        const lastKey = isNaN(keys[keys.length - 1]) ? keys[keys.length - 1] : Number(keys[keys.length - 1]);
        obj[lastKey] = value;
        onChange(index, copy);
    };
    const hasConcepts = section.type === 'content' || section.type === 'written';

    return (
        <div className="lesson-editor-block">
            <div className="lesson-editor-block-header">
                <span className="lesson-editor-block-type">{section.type}</span>
                <button className="lesson-editor-icon-btn lesson-editor-delete-btn" onClick={() => onRemove(index)} title="Remove section"><FaTrash /></button>
            </div>
            {section.type === 'content' && (
                <div className="lesson-editor-fields">
                    <label className="lesson-editor-label">Title</label>
                    <input className="lesson-editor-input" value={section.title || ''} onChange={e => update('title', e.target.value)} />
                    <label className="lesson-editor-label">Body</label>
                    <textarea className="lesson-editor-textarea" rows={8} value={section.body || ''} onChange={e => update('body', e.target.value)} />
                </div>
            )}
            {section.type === 'quiz' && (
                <div className="lesson-editor-fields">
                    {(section.question_bank || []).map((q, qi) => (
                        <div key={qi} className="lesson-editor-quiz-question">
                            <div className="lesson-editor-quiz-question-header">
                                <span className="lesson-editor-label">Question {qi + 1}</span>
                                {section.question_bank.length > 1 && (
                                    <button className="lesson-editor-icon-btn lesson-editor-delete-btn" title="Remove question" onClick={() => {
                                        const bank = [...section.question_bank];
                                        bank.splice(qi, 1);
                                        onChange(index, { ...section, question_bank: bank });
                                    }}><FaTrash /></button>
                                )}
                            </div>
                            <textarea className="lesson-editor-textarea" rows={2} value={q.question || ''} onChange={e => updateNested(`question_bank.${qi}.question`, e.target.value)} />
                            <label className="lesson-editor-label">Options</label>
                            {(q.options || []).map((opt, oi) => (
                                <div key={oi} className="lesson-editor-option-row">
                                    <input
                                        type="radio"
                                        name={`correct-${index}-${qi}`}
                                        checked={q.correct === oi}
                                        onChange={() => updateNested(`question_bank.${qi}.correct`, oi)}
                                        title="Mark as correct"
                                    />
                                    <input className="lesson-editor-input" value={opt} onChange={e => {
                                        const opts = [...q.options];
                                        opts[oi] = e.target.value;
                                        updateNested(`question_bank.${qi}.options`, opts);
                                    }} />
                                    {q.options.length > 2 && (
                                        <button className="lesson-editor-icon-btn lesson-editor-delete-btn" title="Remove option" onClick={() => {
                                            const opts = [...q.options];
                                            opts.splice(oi, 1);
                                            const newCorrect = q.correct >= oi && q.correct > 0 ? q.correct - 1 : q.correct;
                                            const copy = JSON.parse(JSON.stringify(section));
                                            copy.question_bank[qi].options = opts;
                                            copy.question_bank[qi].correct = Math.min(newCorrect, opts.length - 1);
                                            onChange(index, copy);
                                        }}><FaMinus /></button>
                                    )}
                                </div>
                            ))}
                            <button className="lesson-editor-add-btn" onClick={() => {
                                const copy = JSON.parse(JSON.stringify(section));
                                copy.question_bank[qi].options.push('');
                                onChange(index, copy);
                            }}><FaPlus /> Add option</button>
                            <label className="lesson-editor-label">Explanation</label>
                            <textarea className="lesson-editor-textarea" rows={2} value={q.explanation || ''} onChange={e => updateNested(`question_bank.${qi}.explanation`, e.target.value)} />
                            <ConceptsEditor concepts={q.concepts || []} onChange={val => updateNested(`question_bank.${qi}.concepts`, val)} />
                        </div>
                    ))}
                    <button className="lesson-editor-add-btn" onClick={() => {
                        const bank = [...(section.question_bank || [])];
                        bank.push({ question: '', options: ['', '', '', ''], correct: 0, explanation: '', concepts: [] });
                        onChange(index, { ...section, question_bank: bank });
                    }}><FaPlus /> Add question</button>
                </div>
            )}
            {section.type === 'written' && (
                <div className="lesson-editor-fields">
                    <label className="lesson-editor-label">Question</label>
                    <textarea className="lesson-editor-textarea" rows={2} value={section.question || ''} onChange={e => update('question', e.target.value)} />
                    <label className="lesson-editor-label">Expected answer</label>
                    <textarea className="lesson-editor-textarea" rows={3} value={section.expected_answer || ''} onChange={e => update('expected_answer', e.target.value)} />
                </div>
            )}
            {section.type === 'image' && (
                <div className="lesson-editor-fields">
                    <label className="lesson-editor-label">Title</label>
                    <input className="lesson-editor-input" value={section.title || ''} onChange={e => update('title', e.target.value)} />
                    <label className="lesson-editor-label">Image URL</label>
                    <input className="lesson-editor-input" value={section.url || ''} onChange={e => update('url', e.target.value)} />
                    {section.url && <><img className="lesson-editor-preview-img" src={section.url} alt={section.alt || ''} onError={e => { e.target.style.display = 'none'; e.target.nextSibling && (e.target.nextSibling.style.display = 'block'); } } /><p className="lesson-editor-img-error" style={{ display: 'none' }}>Image failed to load — check the URL is a direct image link</p></>}
                    <label className="lesson-editor-label">Alt text</label>
                    <input className="lesson-editor-input" value={section.alt || ''} onChange={e => update('alt', e.target.value)} />
                    <label className="lesson-editor-label">Caption</label>
                    <input className="lesson-editor-input" value={section.caption || ''} onChange={e => update('caption', e.target.value)} />
                </div>
            )}
            {section.type === 'video' && (
                <div className="lesson-editor-fields">
                    <label className="lesson-editor-label">Title</label>
                    <input className="lesson-editor-input" value={section.title || ''} onChange={e => update('title', e.target.value)} />
                    <label className="lesson-editor-label">YouTube Video ID</label>
                    <input className="lesson-editor-input" value={section.videoId || ''} onChange={e => update('videoId', e.target.value)} />
                    {section.videoId && (
                        <div className="lesson-editor-video-preview">
                            <iframe src={`https://www.youtube.com/embed/${section.videoId}`} title={section.title || 'Video'} style={{ width: '100%', height: '200px', border: 'none', borderRadius: '8px' }} />
                        </div>
                    )}
                </div>
            )}
            {section.type === 'chart' && (
                <div className="lesson-editor-fields">
                    <label className="lesson-editor-label">Title</label>
                    <input className="lesson-editor-input" value={section.title || ''} onChange={e => update('title', e.target.value)} />
                    <label className="lesson-editor-label">Image URL (overrides chart data)</label>
                    <input className="lesson-editor-input" value={section.url || ''} onChange={e => update('url', e.target.value)} />
                    {section.url && <><img className="lesson-editor-preview-img" src={section.url} alt={section.title || ''} onError={e => { e.target.style.display = 'none'; if (e.target.nextSibling) e.target.nextSibling.style.display = 'block'; }} /><p className="lesson-editor-img-error" style={{ display: 'none' }}>Image failed to load — check the URL is a direct image link</p></>}
                    <label className="lesson-editor-label">Chart type</label>
                    <select className="lesson-editor-input" value={section.chart_type || 'bar'} onChange={e => update('chart_type', e.target.value)}>
                        <option value="bar">Bar</option>
                        <option value="line">Line</option>
                        <option value="pie">Pie</option>
                    </select>
                    <label className="lesson-editor-label">Caption</label>
                    <input className="lesson-editor-input" value={section.caption || ''} onChange={e => update('caption', e.target.value)} />
                    <label className="lesson-editor-label">Source</label>
                    <input className="lesson-editor-input" value={section.source || ''} onChange={e => update('source', e.target.value)} />
                    <label className="lesson-editor-label">Source URL</label>
                    <input className="lesson-editor-input" value={section.sourceUrl || ''} onChange={e => update('sourceUrl', e.target.value)} />
                    <label className="lesson-editor-label">Data (JSON)</label>
                    <textarea className="lesson-editor-textarea" rows={4} value={JSON.stringify(section.data || [], null, 2)} onChange={e => {
                        try { update('data', JSON.parse(e.target.value)); } catch {}
                    }} />
                </div>
            )}
            {section.type === 'diagram' && (
                <div className="lesson-editor-fields">
                    <label className="lesson-editor-label">Title</label>
                    <input className="lesson-editor-input" value={section.title || ''} onChange={e => update('title', e.target.value)} />
                    <label className="lesson-editor-label">Image URL (overrides D3 diagram)</label>
                    <input className="lesson-editor-input" value={section.url || ''} onChange={e => update('url', e.target.value)} />
                    {section.url && <><img className="lesson-editor-preview-img" src={section.url} alt={section.title || ''} onError={e => { e.target.style.display = 'none'; if (e.target.nextSibling) e.target.nextSibling.style.display = 'block'; }} /><p className="lesson-editor-img-error" style={{ display: 'none' }}>Image failed to load — check the URL is a direct image link</p></>}
                    <label className="lesson-editor-label">Caption</label>
                    <input className="lesson-editor-input" value={section.caption || ''} onChange={e => update('caption', e.target.value)} />
                    <label className="lesson-editor-label">Description</label>
                    <textarea className="lesson-editor-textarea" rows={4} value={section.description || ''} onChange={e => update('description', e.target.value)} />
                </div>
            )}
            {section.type === 'interactive' && (
                <div className="lesson-editor-fields">
                    <label className="lesson-editor-label">Title</label>
                    <input className="lesson-editor-input" value={section.title || ''} onChange={e => update('title', e.target.value)} />
                    <label className="lesson-editor-label">Description</label>
                    <textarea className="lesson-editor-textarea" rows={4} value={section.description || ''} onChange={e => update('description', e.target.value)} />
                </div>
            )}
            {section.type === 'takeaways' && (
                <div className="lesson-editor-fields">
                    <label className="lesson-editor-label">Takeaway items</label>
                    {(section.items || []).map((item, i) => (
                        <div key={i} className="lesson-editor-option-row">
                            <input className="lesson-editor-input" value={item} onChange={e => {
                                const items = [...section.items];
                                items[i] = e.target.value;
                                update('items', items);
                            }} />
                            {section.items.length > 1 && (
                                <button className="lesson-editor-icon-btn lesson-editor-delete-btn" title="Remove" onClick={() => {
                                    const items = [...section.items];
                                    items.splice(i, 1);
                                    update('items', items);
                                }}><FaMinus /></button>
                            )}
                        </div>
                    ))}
                    <button className="lesson-editor-add-btn" onClick={() => update('items', [...(section.items || []), ''])}><FaPlus /> Add takeaway</button>
                </div>
            )}
            {hasConcepts && (
                <ConceptsEditor concepts={section.concepts || []} onChange={val => update('concepts', val)} />
            )}
        </div>
    );
};

const ADD_SECTION_TYPES = [
    { type: 'content', label: 'Text' },
    { type: 'quiz', label: 'Quiz' },
    { type: 'written', label: 'Written' },
    { type: 'image', label: 'Image' },
    { type: 'video', label: 'Video' },
    { type: 'takeaways', label: 'Takeaways' },
];

const newSection = (type) => {
    switch (type) {
        case 'content': return { type: 'content', title: '', body: '', concepts: [] };
        case 'quiz': return { type: 'quiz', question_bank: [{ question: '', options: ['', '', '', ''], correct: 0, explanation: '', concepts: [] }] };
        case 'image': return { type: 'image', title: '', url: '', alt: '', caption: '' };
        case 'takeaways': return { type: 'takeaways', items: [''] };
        case 'video': return { type: 'video', title: '', videoId: '' };
        case 'written': return { type: 'written', question: '', expected_answer: '', concepts: [] };
        default: return { type };
    }
};

const reorder = (list, startIndex, endIndex) => {
    const result = Array.from(list);
    const [removed] = result.splice(startIndex, 1);
    result.splice(endIndex, 0, removed);
    return result;
};

const PartEditor = ({ sections, sources, onChange, onSourcesChange, partTitle, onTitleChange }) => {
    const handleSectionChange = useCallback((idx, updated) => {
        const copy = [...sections];
        copy[idx] = updated;
        onChange(copy);
    }, [sections, onChange]);

    const handleRemove = useCallback((idx) => {
        onChange(sections.filter((_, i) => i !== idx));
    }, [sections, onChange]);

    const handleAdd = (type) => {
        onChange([...sections, newSection(type)]);
    };

    const onDragEnd = useCallback((result) => {
        if (!result.destination) return;
        onChange(reorder(sections, result.source.index, result.destination.index));
    }, [sections, onChange]);

    return (
        <div className="lesson-editor-part">
            {partTitle !== undefined && (
                <>
                    <label className="lesson-editor-label">Part title</label>
                    <input className="lesson-editor-input" value={partTitle} onChange={e => onTitleChange(e.target.value)} />
                </>
            )}
            <DragDropContext onDragEnd={onDragEnd}>
                <Droppable droppableId="lesson-sections">
                    {(provided) => (
                        <div ref={provided.innerRef} {...provided.droppableProps}>
                            {sections.map((section, idx) => (
                                <Draggable key={idx} draggableId={`section-${idx}`} index={idx}>
                                    {(provided, snapshot) => (
                                        <div
                                            ref={provided.innerRef}
                                            {...provided.draggableProps}
                                            className={snapshot.isDragging ? 'lesson-editor-dragging' : ''}
                                        >
                                            <div className="lesson-editor-drag-wrapper">
                                                <div className="lesson-editor-drag-handle" {...provided.dragHandleProps}>
                                                    <FaGripVertical />
                                                </div>
                                                <div style={{ flex: 1 }}>
                                                    <SectionBlock
                                                        index={idx}
                                                        onChange={handleSectionChange}
                                                        onRemove={handleRemove}
                                                        section={section}
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </Draggable>
                            ))}
                            {provided.placeholder}
                        </div>
                    )}
                </Droppable>
            </DragDropContext>
            <div className="lesson-editor-add-section">
                {ADD_SECTION_TYPES.map(({ type, label }) => (
                    <button key={type} className="lesson-editor-add-btn" onClick={() => handleAdd(type)}>
                        <FaPlus /> {label}
                    </button>
                ))}
            </div>
            {onSourcesChange && (
                <SourcesEditor sources={sources || []} onChange={onSourcesChange} />
            )}
        </div>
    );
};

const LessonEditor = ({ lessonContent, postId, onClose, onSaved }) => {
    const [content, setContent] = useState(() => parseLessonContent(lessonContent));
    const [activePart, setActivePart] = useState(content.is_course ? 1 : null);
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);

    const isCourse = content.is_course === true;
    const partKeys = isCourse ? Object.keys(content.parts || {}).sort((a, b) => Number(a) - Number(b)) : [];

    const handleSave = async () => {
        setSaving(true);
        setError('');
        try {
            const { data } = await api.put('/update_lesson_content', { post_id: postId, lesson_content: content });
            if (data.success) {
                onSaved(content);
                onClose();
            } else {
                setError(data.error || 'Save failed');
            }
        } catch (err) {
            setError(err.response?.data?.error || 'Save failed');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="lesson-editor">
            <div className="lesson-editor-toolbar">
                <h2 className="lesson-editor-heading">Edit Lesson</h2>
                <div className="lesson-editor-toolbar-actions">
                    <button className="lesson-editor-save-btn" onClick={handleSave} disabled={saving}>
                        {saving ? <><FaCircleNotch className="spin" /> Saving...</> : <><FaSave /> Save</>}
                    </button>
                    <button className="lesson-editor-cancel-btn" onClick={onClose}><FaTimes /> Cancel</button>
                </div>
            </div>
            {error && <p className="lesson-editor-error">{error}</p>}

            <div className="lesson-editor-fields">
                <label className="lesson-editor-label">Lesson title</label>
                <input className="lesson-editor-input" value={content.title || ''} onChange={e => setContent(prev => ({ ...prev, title: e.target.value }))} />

                {content.description !== undefined && (
                    <>
                        <label className="lesson-editor-label">Description</label>
                        <textarea className="lesson-editor-textarea" rows={3} value={content.description || ''} onChange={e => setContent(prev => ({ ...prev, description: e.target.value }))} />
                    </>
                )}
            </div>

            {isCourse ? (
                <>
                    <div className="lesson-editor-part-tabs">
                        {partKeys.map(k => (
                            <button key={k} className={`lesson-editor-part-tab${Number(k) === activePart ? ' active' : ''}`} onClick={() => setActivePart(Number(k))}>
                                {content.parts[k]?.title || `Part ${k}`}
                            </button>
                        ))}
                        {content.final_test && (
                            <button className={`lesson-editor-part-tab${activePart === 'final' ? ' active' : ''}`} onClick={() => setActivePart('final')}>
                                Final Test
                            </button>
                        )}
                        <button className={`lesson-editor-part-tab${activePart === 'concepts' ? ' active' : ''}`} onClick={() => setActivePart('concepts')}>
                            Concepts
                        </button>
                    </div>
                    {activePart === 'concepts' && (
                        <ConceptsEditor
                            concepts={content.concepts || []}
                            onChange={val => setContent(prev => ({ ...prev, concepts: val }))}
                        />
                    )}
                    {activePart !== 'final' && activePart !== 'concepts' && content.parts[String(activePart)] && (
                        <PartEditor
                            sections={content.parts[String(activePart)].sections || []}
                            partTitle={content.parts[String(activePart)].title}
                            onTitleChange={val => setContent(prev => {
                                const parts = { ...prev.parts, [String(activePart)]: { ...prev.parts[String(activePart)], title: val } };
                                return { ...prev, parts };
                            })}
                            onChange={sects => setContent(prev => {
                                const parts = { ...prev.parts, [String(activePart)]: { ...prev.parts[String(activePart)], sections: sects } };
                                return { ...prev, parts };
                            })}
                        />
                    )}
                    {activePart === 'final' && content.final_test && (
                        <PartEditor
                            sections={content.final_test.sections || []}
                            onChange={sects => setContent(prev => ({ ...prev, final_test: { ...prev.final_test, sections: sects } }))}
                        />
                    )}
                </>
            ) : (
                <>
                    <PartEditor
                        sections={content.sections || []}
                        sources={content.sources}
                        onChange={sects => setContent(prev => ({ ...prev, sections: sects }))}
                        onSourcesChange={srcs => setContent(prev => ({ ...prev, sources: srcs }))}
                    />
                    <ConceptsEditor
                        concepts={content.concepts || []}
                        onChange={val => setContent(prev => ({ ...prev, concepts: val }))}
                    />
                </>
            )}
        </div>
    );
};

export default LessonEditor;
