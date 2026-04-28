import { useCallback, useContext, useEffect, useState } from 'react';
import { AuthContext } from '../../components/authContext';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useOutletContext } from 'react-router-dom';
import SwipeableAside from '../../components/swipeableAside';
import api from '../../api';
import GraphViewer from './graphViewer';
import '../../css/knowledgeGraph.css';

const KnowledgeGraphPage = () => {
    const { graphId } = useParams();
    const navigate = useNavigate();
    const { rightClasses, closeDrawers, mobileOpen } = useOutletContext();

    const computedRightClasses = [
        rightClasses,
        window.matchMedia('(max-width:768px)').matches && mobileOpen === 'right' ? 'open' : ''
    ].filter(Boolean).join(' ');

    return (
        <div className="standard-container">
            <div className="channel-feed">
                {graphId
                    ? <GraphView graphId={graphId} navigate={navigate} />
                    : <ListView navigate={navigate} />
                }
            </div>
            <SwipeableAside className={computedRightClasses} position="right" isOpen={mobileOpen === 'right'} onClose={closeDrawers}>
                <p className="large-text bold">Knowledge Graphs</p>
                <p className="small-text faded-text">Visual topic learning maps</p>
            </SwipeableAside>
        </div>
    );
};

// ============================================================
// List View — browse & create graphs
// ============================================================
const ListView = ({ navigate }) => {
    const [graphs, setGraphs] = useState([]);
    const [loading, setLoading] = useState(true);

    const fetchGraphs = useCallback(async () => {
        try {
            const res = await api.get('/knowledge/list');
            if (res.data.success) setGraphs(res.data.graphs);
        } catch (err) {
            console.error('Failed to fetch graphs:', err);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { fetchGraphs(); }, [fetchGraphs]);

    return (
        <div className="knowledge-page">
            <div className="knowledge-header">
                <h1>Knowledge Graphs</h1>
            </div>

            <div className="knowledge-empty" style={{ marginBottom: 'var(--medium-margin)' }}>
                <p>Knowledge graphs are created from topic pages. Visit <Link to="/subjects">Subjects</Link> to browse topics and create a graph.</p>
            </div>

            {loading ? (
                <div className="knowledge-loading">Loading graphs...</div>
            ) : graphs.length === 0 ? (
                <div className="knowledge-empty">
                    <p>No knowledge graphs yet.</p>
                </div>
            ) : (
                <div className="knowledge-grid">
                    {graphs.map(graph => (
                        <Link key={graph.graph_id} to={`/knowledge/${graph.graph_id}`} className="knowledge-card">
                            <h3 className="knowledge-card-title">{graph.title}</h3>
                            <div className="knowledge-card-footer">
                                <span className="knowledge-card-nodes">{graph.node_count} nodes</span>
                                <span className="knowledge-card-arrow">→</span>
                            </div>
                        </Link>
                    ))}
                </div>
            )}
        </div>
    );
};

// ============================================================
// Graph View — full graph + viewer
// ============================================================
const GraphView = ({ graphId, navigate }) => {
    const [graph, setGraph] = useState(null);
    const [progress, setProgress] = useState({});
    const [channels, setChannels] = useState([]);
    const [loading, setLoading] = useState(true);
    const { user } = useContext(AuthContext);
    const canEdit = graph?.is_owner || user?.site_role === 'admin' || user?.site_role === 'mod';

    useEffect(() => {
        const fetchGraph = async () => {
            try {
                const res = await api.get(`/knowledge/${graphId}`);
                if (res.data.success) {
                    setGraph(res.data.graph);
                    setProgress(res.data.progress || {});
                    // Fetch channels for topic dropdown in edit mode
                    if (res.data.graph.feed_id) {
                        const chanRes = await api.get(`/get_feed_channels/${res.data.graph.feed_id}`);
                        if (chanRes.data.success) setChannels(chanRes.data.channels || []);
                    }
                }
            } catch (err) {
                console.error('Failed to fetch graph:', err);
            } finally {
                setLoading(false);
            }
        };
        fetchGraph();
    }, [graphId]);

    if (loading) return <div className="knowledge-loading">Loading graph...</div>;
    if (!graph) return <div className="knowledge-empty"><p>Graph not found.</p></div>;

    return (
        <div className="graph-viewer-container">
            <div className="graph-viewer-header">
                <button className="back-btn" onClick={() => navigate('/knowledge')}>
                    &larr; Back
                </button>
                <div>
                    <h2>{graph.title}</h2>
                    {graph.description && <p className="graph-subtitle">{graph.description}</p>}
                </div>
            </div>
            <GraphViewer graph={graph} setGraph={setGraph} progress={progress} setProgress={setProgress} canEdit={canEdit} channels={channels} />
        </div>
    );
};

export default KnowledgeGraphPage;
