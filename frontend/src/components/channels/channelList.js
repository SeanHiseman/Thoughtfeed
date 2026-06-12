import api from '../../api';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { AuthContext } from '../../components/authContext';
import { CSS } from '@dnd-kit/utilities';
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core';
import { hasUnreadMessages } from '../../functions/channelViewTracking';
import { Link, useLocation } from 'react-router-dom';
import { UnreadContext } from '../messages/unreadContext';
import { useCallback, useContext, useEffect, useState } from 'react';

const encodePathSegment = (segment) => encodeURIComponent(segment || '');

const SortableFeedChannelItem = ({ channel, id, onChannelClick, url }) => {
	const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
	const location = useLocation();
	const isSelected = location.pathname === url;

	const style = {
		transform: CSS.Transform.toString(transform),
		transition,
		opacity: isDragging ? 0.7 : 1,
		cursor: 'grab',
		touchAction: 'none'
	};

	const hasUnread = hasUnreadMessages(channel?.channel_id, channel?.updated_at, channel?.is_chat);

	return (
		<Link
			ref={setNodeRef}
			style={{ ...style, pointerEvents: isDragging ? 'none' : 'auto' }}
			to={url}
			onClick={onChannelClick}
			{...attributes}
			{...listeners}
		>
			<div className={`channel-link ${isSelected ? 'selected' : ''}`}>
				<span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{channel?.channel_name}</span>
				{hasUnread && !isSelected && (
					<span style={{ marginLeft: '8px', color: '#ff4444', fontWeight: 'bold', fontSize: '20px', flexShrink: 0 }}>•</span>
				)}
			</div>
		</Link>
	);
};

const ChannelList = ({ canReorder = false, channels, feedId, feedName, isChat, isGroup, isSaved, onChannelClick, setChannels, setKnowledgeGraphs }) => {
	const [errorMessage, setErrorMessage] = useState('');
	const location = useLocation();
	const { state: unreadState } = useContext(UnreadContext);
	const urlLetter = isGroup ? 's' : 'u';
	const { viewer } = useContext(AuthContext);

	const getFeedChannels = useCallback(async () => {
		try {
			if (!isChat) {
				//Check localStorage first
				const cached = localStorage.getItem(`feedChannels_${feedId}`);
				if (cached) {
					const parsed = JSON.parse(cached);
					// If this is a group feed and cache lacks knowledgeGraph, re-fetch from API
					const nodesLackTopicName = parsed.knowledgeGraph?.nodes?.length && !parsed.knowledgeGraph.nodes[0].topic_name;
					if (isGroup && setKnowledgeGraphs && (!parsed.knowledgeGraph || nodesLackTopicName)) {
						// fall through to API fetch below
					} else {
						setChannels(parsed.channels || parsed);
						if (parsed.knowledgeGraph && setKnowledgeGraphs) setKnowledgeGraphs(parsed.knowledgeGraph);
						return;
					}
				}
				//Fetch from API as backup if localStorage is empty
				const response = await api.get(`/get_feed_channels/${feedId}`);
				if (response.data.success) {
					const channels = response.data?.channels || [];
					setChannels(channels);
					if (response.data.knowledgeGraph && setKnowledgeGraphs) setKnowledgeGraphs(response.data.knowledgeGraph);
					//Cache channels + knowledge graphs in localStorage
					localStorage.setItem(`feedChannels_${feedId}`, JSON.stringify({
						channels,
						knowledgeGraph: response.data.knowledgeGraph || null
					}));
				} else {
					setErrorMessage(response.data?.message || 'Error getting channels');
					setChannels([]);
				}
			} else {
				const storedChats = localStorage.getItem('connectionChats');
				if (storedChats) {
					const parsed = JSON.parse(storedChats);
					const storedConnections = localStorage.getItem('connections');
					if (storedConnections) {
						const connections = JSON.parse(storedConnections);
						const conn = connections.find(c => c?.feed_name === feedName);
						if (conn && parsed[conn.feed_id]) {
							setChannels(parsed[conn.feed_id]);
							return; //Return so /get_chats is not called
						}
					}
				}
				const response = await api.get(`/get_chats/${viewer?.feed_id}`, {
					params: { connectionName: feedName }
				});
				if (response.data?.success) {
					const chats = response.data?.chats || [];
					setChannels(chats);
					const storedConnections = localStorage.getItem('connections');
					if (storedConnections) {
						const connections = JSON.parse(storedConnections);
						const conn = connections.find(c => c?.feed_name === feedName);
						if (conn) {
							const existingChats = localStorage.getItem('connectionChats');
							const parsed = existingChats ? JSON.parse(existingChats) : {};
							parsed[conn.feed_id] = chats;
							localStorage.setItem('connectionChats', JSON.stringify(parsed));
						}
					}
				} else {
					setErrorMessage(response.data?.message || 'Error getting chats from API');
					setChannels([]);
				}
			}
		} catch (error) {
			setErrorMessage(error.response?.data?.message || 'Error getting channels');
			setTimeout(() => { setErrorMessage(''); }, 5000);
			setChannels([]);
		}
	}, [feedId, feedName, isChat, isGroup, setChannels, setKnowledgeGraphs, viewer?.feed_id]);

	useEffect(() => {
		getFeedChannels();
	}, [getFeedChannels]);

	// Poll for topic channels and knowledge graph while subject setup is in progress
	useEffect(() => {
		if (!feedId || isChat || !localStorage.getItem(`feedSetupInProgress_${feedId}`)) return;
		const poll = async () => {
			try {
				const response = await api.get(`/get_feed_channels/${feedId}`);
				if (!response.data.success) return;
				const newChannels = response.data.channels || [];
				setChannels(newChannels);
				if (response.data.knowledgeGraph && setKnowledgeGraphs) {
					setKnowledgeGraphs(response.data.knowledgeGraph);
				}
				const nodeCount = response.data.knowledgeGraph?.node_count || 0;
				if (nodeCount > 0) {
					localStorage.setItem(`lessonsExpected_${feedId}`, String(nodeCount));
					localStorage.removeItem(`feedSetupInProgress_${feedId}`);
					localStorage.setItem(`feedChannels_${feedId}`, JSON.stringify({
						channels: newChannels,
						knowledgeGraph: response.data.knowledgeGraph || null
					}));
					clearInterval(intervalId);
				}
			} catch {}
		};
		const intervalId = setInterval(poll, 3000);
		poll();
		return () => clearInterval(intervalId);
	}, [feedId, isChat, setChannels, setKnowledgeGraphs]);

	const sensors = useSensors(
		useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
		useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
		useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
	);

	const handleDragEnd = async (event) => {
		const { active, over } = event;
		if (isChat || !active || !over || active?.id === over?.id) {
			return;
		}
		const oldIndex = nonMainChannels.findIndex(c => c?.channel_id === active?.id);
		const newIndex = nonMainChannels.findIndex(c => c?.channel_id === over?.id);
		if (oldIndex === -1 || newIndex === -1) {
			return;
		}
		const reorderedChannels = arrayMove(nonMainChannels, oldIndex, newIndex);
		const finalChannels = mainChannel ? [mainChannel, ...reorderedChannels] : reorderedChannels;
		setChannels(finalChannels);
		const orderedChannelIds = reorderedChannels.map(channel => channel?.channel_id);
		try {
			await api.put('/reorder_feed_channels', {
				feed_id: feedId,
				orderedChannelIds: orderedChannelIds
			});
		} catch (error) {
			setErrorMessage(error.response?.data?.message || 'Error saving order');
			setTimeout(() => { setErrorMessage(''); }, 5000);
			getFeedChannels();
		}
	};

	const currentChannels = Array.isArray(channels) ? channels : [];
	const mainChannel = currentChannels.find(channel => channel?.channel_name === 'Main' || channel?.title === 'Main');
	const nonMainChannels = currentChannels
		.filter(channel => channel?.channel_name !== 'Main' && channel?.title !== 'Main')
		.sort((a, b) => new Date(b?.updated_at || 0) - new Date(a?.updated_at || 0));

	const orderedChannels = mainChannel ? [mainChannel, ...nonMainChannels] : nonMainChannels;

	if (!isChat) {
		const validFeedChannels = nonMainChannels.filter(channel => channel && typeof channel?.channel_id === 'string');
		const channelIdsForDnd = validFeedChannels.map(channel => channel?.channel_id);
		if (canReorder) {
			return (
				<DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
					<SortableContext items={channelIdsForDnd} strategy={verticalListSortingStrategy}>
						<nav className="channel-list">
							{errorMessage && <div className="error-message">{errorMessage}</div>}
							<ul>
								{mainChannel && (() => {
									const url = isSaved
										? `/saved/${encodePathSegment(mainChannel?.channel_name)}`
										: `/${urlLetter}/${encodePathSegment(feedName)}/${encodePathSegment(mainChannel?.channel_name)}`;
									const isSelected = location.pathname === url;
									return (
										<Link key={mainChannel?.channel_id} to={url} onClick={onChannelClick}>
											<div className={`channel-link ${isSelected ? 'selected' : ''}`}>
												<span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{mainChannel.channel_name}</span>
											</div>
										</Link>
									);
								})()}
								{validFeedChannels.map(channel => (
									<SortableFeedChannelItem
										key={channel?.channel_id}
										id={channel?.channel_id}
										channel={channel}
										onChannelClick={onChannelClick}
										url={isSaved ? `/saved/${encodePathSegment(channel?.channel_name)}` : `/${urlLetter}/${encodePathSegment(feedName)}/${encodePathSegment(channel?.channel_name)}`}
									/>
								))}
							</ul>
						</nav>
					</SortableContext>
				</DndContext>
			);
		}
		return (
			<nav className="channel-list">
				{errorMessage && <div className="error-message">{errorMessage}</div>}
				<ul>
					{orderedChannels.map(channel => {
						const url = `/${urlLetter}/${encodePathSegment(feedName)}/${encodePathSegment(channel?.channel_name)}`;
						const isSelected = location.pathname === url;
						const hasUnread = hasUnreadMessages(channel?.channel_id, channel?.updated_at, channel?.is_chat);
						return (
							<Link key={channel?.channel_id || channel?.channelId} to={url} onClick={onChannelClick}>
								<div className={`channel-link ${isSelected ? 'selected' : ''}`}>
									<span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{channel?.channel_name}</span>
									{hasUnread && !isSelected && (
										<span style={{ marginLeft: '8px', color: '#ff4444', fontWeight: 'bold', fontSize: '20px', flexShrink: 0 }}>•</span>
									)}
								</div>
							</Link>
						);
					})}
				</ul>
			</nav>
		);
	}
	return (
		<nav className="channel-list">
			<p className="channel-header-text" style={{ margin: 0 }}>Chats</p>
			{errorMessage && <div className="error-message">{errorMessage}</div>}
			<ul>
				{orderedChannels.map(channel => {
					const chatUrl = `/connections/${encodePathSegment(feedName)}/${channel?.chat_id}`;
					const isSelected = location.pathname === chatUrl;
					return (
					<Link key={channel?.chat_id} to={chatUrl}>
						<div className={`channel-link ${isSelected ? 'selected' : ''}`}>
							<span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{channel?.title}</span>
							{unreadState.chatCounts[channel?.chat_id] > 0 && (
								<span className="unread-count">
									{unreadState.chatCounts[channel?.chat_id]}
								</span>
							)}
						</div>
					</Link>
				); })}
			</ul>
		</nav>
	);
};

export default ChannelList;
