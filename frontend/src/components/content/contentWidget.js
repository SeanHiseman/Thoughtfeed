import api from '../../api';
import FeedPhoto from '../common/FeedPhoto';
import { AuthContext } from '../authContext';
import ContentDisplay from './contentDisplay';
import ConfirmModal from '../modals/confirmModal';
import LessonContent from '../lessons/lessonViewer';
import LessonEditor from '../lessons/lessonEditor';
import { FaArrowDown, FaArrowLeft, FaArrowRight, FaArrowUp, FaArrowsAlt, FaBookmark, FaChevronDown, FaChevronUp, FaComments, FaCommentSlash, FaEdit, FaEllipsisV, FaCompress, FaExpand, FaGlobe, FaLock, FaQuoteRight, FaRegBookmark, FaReply, FaRetweet, FaShare, FaSync, FaTrash } from 'react-icons/fa';
import feedNameFontSize from '../../functions/feedNameFontSize';
import { FormatNumber } from '../../functions/formatNumber';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import LoginModal from '../modals/loginModal';
import MembershipModal from '../modals/membershipModal';
import MoveLessonModal from '../modals/moveLessonModal';
import QuotePostModal from '../modals/quotePostModal';
import SaveToChannelModal from '../modals/saveToChannelModal';
import SharePostModal from '../modals/sharePostModal';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import useTimeAgo from '../../functions/useTimeAgo';

const ContentWidget = ({ canRemove = false, collapsed = false, display = false, feed, isDraft = false, isQuoted = false, onNextLesson, onPostRemoved, onPrevLesson, openNextIds = new Set(), openPrevIds = new Set(), parent, post, prevLessons, showAsParent = false, sharedPost = false }) => {
	const authContext = useContext(AuthContext);
	const { isAuthenticated = false, viewer = null, user = null } = authContext || {};
	const [canRemoveState, setCanRemoveState] = useState(canRemove);
	const [contentHeight, setContentHeight] = useState(0);
	const [downvotes, setDownvotes] = useState(post?.downvotes);
	const { feed_name, channel_name, post_id } = useParams();
	const location = useLocation();
	const isReplyMode = location.pathname.endsWith('/reply');
	const fullscreenRef = useRef(null);
	const [hasCodeOrApp, setHasCodeOrApp] = useState(false); //To prevent images and text having the fullscreen button
	const [hasUpvoted, setHasUpvoted] = useState(post?.has_upvoted || false);
    const [hasDownvoted, setHasDownvoted] = useState(post?.has_downvoted || false);
	const [hasReposted, setHasReposted] = useState(post?.has_reposted || false);
	const [repostCount, setRepostCount] = useState(post?.repost_count || 0);
	const [hasViewed, setHasViewed] = useState(false);
	const [isFullscreenMode, setIsFullscreenMode] = useState(false);
	const [isLessonPrivate, setIsLessonPrivate] = useState(post?.is_private || false);
	const [isLoaded, setIsLoaded] = useState(false);
	const [isOverflowing, setIsOverflowing] = useState(false);
	const [isSaved, setIsSaved] = useState(post?.is_saved);
	const navigate = useNavigate();
	const [pendingDeleteAction, setPendingDeleteAction] = useState(null);
	const [postErrorMessage, setPostErrorMessage] = useState('');
	const [replies, setReplies] = useState([]);
	const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
	const [showExpandButton, setShowExpandButton] = useState(false);
	const [showFullContent, setShowFullContent] = useState(false);
	const [showLoginModal, setShowLoginModal] = useState(false);
	const [showMembershipModal, setShowMembershipModal] = useState(false);
	const [showMoveLessonModal, setShowMoveLessonModal] = useState(false);
	const [showReplies, setShowReplies] = useState(showAsParent ? false : (post_id ? (post?.replies > 0) : false));
	const [showSaveModal, setShowSaveModal] = useState(false);
	const [showShareModal, setShowShareModal] = useState(false);
	const [showQuoteModal, setShowQuoteModal] = useState(false);
	const [showOptionsDropdown, setShowOptionsDropdown] = useState(false);
	const [showRepostDropdown, setShowRepostDropdown] = useState(false);
	const [showFullLesson, setShowFullLesson] = useState(false);
	const [collapsedNextLessons, setCollapsedNextLessons] = useState((post?.next_lessons || []).slice(0, 3));
	const [collapsedGeneratingNode, setCollapsedGeneratingNode] = useState(null);
	const [collapsedPrevLessons, setCollapsedPrevLessons] = useState((post?.prev_lessons || []).slice(0, 3));
	const [showBranchPrevLessons, setShowBranchPrevLessons] = useState(false);
	// Lazily fetch lesson_content if this is a lesson post without it (e.g. just-created)
	const [lazyLessonContent, setLazyLessonContent] = useState(null);
	useEffect(() => {
		if (post?.is_lesson && !post?.lesson_content && post?.post_id && !lazyLessonContent) {
			api.get(`/lesson_content/${post.post_id}`).then(res => {
				if (res.data?.lesson_content) setLazyLessonContent(res.data.lesson_content);
			}).catch(() => {});
		}
	}, [post?.is_lesson, post?.lesson_content, post?.post_id, lazyLessonContent]);
	const [editingLesson, setEditingLesson] = useState(false);
	const [editableLessonContent, setEditableLessonContent] = useState(null);
	const [regenerating, setRegenerating] = useState(false);
	const rawLessonContent = editableLessonContent || post?.lesson_content || lazyLessonContent;
	const effectiveLessonContent = typeof rawLessonContent === 'string' ? (() => { try { return JSON.parse(rawLessonContent); } catch { return null; } })() : rawLessonContent;
	// Poll while lesson is generating in background (_streaming: true)
	useEffect(() => {
		if (!effectiveLessonContent?._streaming || !post?.post_id) return;
		const interval = setInterval(async () => {
			try {
				const res = await api.get(`/lesson_content/${post.post_id}`);
				const lc = res.data?.lesson_content;
				if (lc) {
					setEditableLessonContent(lc);
					if (!lc._streaming) {
						setRegenerating(false);
						clearInterval(interval);
					}
				}
			} catch {}
		}, 3000);
		return () => clearInterval(interval);
	}, [effectiveLessonContent?._streaming, post?.post_id]);
	const dropdownRef = useRef(null);
	const repostDropdownRef = useRef(null);
	const [upvotes, setUpvotes] = useState(post?.upvotes);
	const [views, setViews] = useState(post?.views);
    const channelName = post?.parentChannel?.channel_name;
    const feedName = post?.parentChannel?.feed?.feed_name;
	const parentFeed = post?.parentChannel?.feed;
	const [isFollowingFeed, setIsFollowingFeed] = useState(() => {
		if (!parentFeed?.feed_id) return false;
		try {
			const followedFeeds = JSON.parse(localStorage.getItem('followedFeeds') || '[]');
			return followedFeeds.some(f => f.feed_id === parentFeed.feed_id);
		} catch { return false; }
	});

	useEffect(() => {
		if (!parentFeed?.feed_id) return;
		const handler = (e) => {
			if (e.detail?.feedId !== parentFeed.feed_id) return;
			setIsFollowingFeed(e.detail.isFollowing);
		};
		window.addEventListener('feedFollowChanged', handler);
		return () => window.removeEventListener('feedFollowChanged', handler);
	}, [parentFeed?.feed_id]);
	const canEditLesson = post?.is_lesson && (user?.site_role === 'admin' || user?.site_role === 'mod');
	const isReply = showAsParent ? false : post?.parent_id !== null; //Read only means not displaying widget as a reply
	const isViewingOwnPost = post?.poster_id === viewer?.feed_id || (!post?.poster_id && post?.is_lesson && parentFeed?.feed_id === viewer?.feed_id);
	const timeAgo = useTimeAgo(post?.created_at);
	const urlPrefix = (post?.parentChannel?.feed?.is_group) ? 's' : 'u';
	const contentContainerRef = useRef(null);
	const hasMembership = user?.has_membership;

	//Sync local state with prop changes
	useEffect(() => {
		if (post) {
			setUpvotes(post?.upvotes);
			setDownvotes(post?.downvotes);
			setHasUpvoted(post?.has_upvoted || false);
			setHasDownvoted(post?.has_downvoted || false);
			setIsSaved(post?.is_saved);
			setViews(post?.views);
			setHasReposted(post?.has_reposted || false);
			setRepostCount(post?.repost_count || 0);
		}
	}, [post]);

	const confirmDelete = async () => {
		setShowDeleteConfirm(false);
		try {
			let url;
			let dataPayload;
			if (isDraft) {
				url = "/remove_draft";
				dataPayload = {
					draft: { draft_id: post?.draft_id, isPosting: false }
				};
			} else {
				url = "/remove_post";
				dataPayload = {
					post: { post_id: post?.post_id, ...(post?.parent_id != null && { parent_id: post?.parent_id })}
				};
			}
			const response = await api.delete(url, { data: dataPayload });
			if (response.data?.success) {
				// If this is a lesson post, clear the knowledge graph cache so the node shows as ungenerated
				if (!isDraft && post?.is_lesson) {
					const feedId = post?.parentChannel?.feed?.feed_id;
					if (feedId) localStorage.removeItem(`feedChannels_${feedId}`);
				}
				onPostRemoved(isDraft ? post?.draft_id : post?.post_id);
				if (!isDraft && !location.pathname.startsWith('/search')) {
					if (post?.parent_id) {
						navigate(`/${urlPrefix}/${post?.parentChannel?.feed?.feed_name}/${post?.parentChannel?.channel_name}/${post?.parent_id}`);
					} else {
						navigate(`/${urlPrefix}/${post?.parentChannel?.feed?.feed_name}/${post?.parentChannel?.channel_name}`);
					}
				}
			} else {
				setPostErrorMessage(`Error removing ${pendingDeleteAction}`);
			}
		} catch (error) {
			setPostErrorMessage(error.response?.data?.message || `Error removing ${pendingDeleteAction}`);
			setTimeout(() => setPostErrorMessage(""), 3000);
		}
		setPendingDeleteAction(null);
	};

	const cancelDelete = () => {
		setShowDeleteConfirm(false);
		setPendingDeleteAction(null);
	};

	const deleteClick = () => {
		const item = isReply ? "reply" : isDraft ? "draft" : "post";
		setPendingDeleteAction(item);
		setShowDeleteConfirm(true);
	};

	const regenerateLesson = async () => {
		setShowOptionsDropdown(false);
		setRegenerating(true);
		try {
			await api.post('/generate_lesson', { postId: post?.post_id });
			setEditableLessonContent({ _streaming: true, title: post?.title });
			setShowFullLesson(true);
		} catch (err) {
			setPostErrorMessage(err.response?.data?.error || 'Failed to start regeneration');
			setTimeout(() => setPostErrorMessage(''), 3000);
		} finally {
			setRegenerating(false);
		}
	};

	const getReplies = useCallback(async (postId) => {
		try {
			const response = await api.get(`/post_replies/${postId}`);
			const processedReplies = response.data.map(reply => ({
				...reply,
				showSubReplies: false,
				subReplies: []
			}));
			setReplies(processedReplies);
		} catch (error){
			setPostErrorMessage(error.response?.data?.message || 'Error getting replies');
			setTimeout(() => setPostErrorMessage(""), 3000);
		}
	}, []);

	const handleLoginRedirect = () => {
		setShowLoginModal(true);
	};

	const incrementViews = useCallback(
		async (postId) => {
			if (!isAuthenticated) return; //Only count views if user is logged in
			try {
				if (!hasViewed && (!isAuthenticated || (isAuthenticated && viewer?.feed_id !== post?.poster_id))) { //Do not add views for own content
					const response = await api.post('/increment_views', { postId });
					if (response.data?.success) {
						setViews((prev) => prev + 1);
					}
					setHasViewed(true);
				}
			} catch (error) {
				setPostErrorMessage(error.response?.data?.message || 'Error incrementing views');
				setTimeout(() => setPostErrorMessage(""), 3000);
			}
		},
		[hasViewed, post?.poster_id, viewer?.feed_id]
	);

    const postVote = async (postId, voteType) => {
        if (!isAuthenticated) return;
        try {
            const response = await api.post('/content_vote', {
                postId: postId,
                feedId: viewer?.feed_id,
                voteType,
            });
			if (response.data?.success) {
				setUpvotes(response.data.upvotes);
				setDownvotes(response.data.downvotes);
				setHasUpvoted(response.data.hasUpvoted);
				setHasDownvoted(response.data.hasDownvoted);
                if (voteType === 'upvote' && !hasUpvoted) {
                    const storedUpvotes = JSON.parse(localStorage.getItem('recentUpvotes') || '[]');
                    const updatedUpvotes = [{ post_id: postId }, ...storedUpvotes];
                    const trimmedUpvotes = updatedUpvotes.slice(0, 100);
                    localStorage.setItem('recentUpvotes', JSON.stringify(trimmedUpvotes));
                    window.dispatchEvent(new CustomEvent('lessonInteraction', { detail: { post_id: postId, action: 'upvote' } }));
                }
            }
            if (!hasViewed) {
                await incrementViews(postId);
            }
        } catch (error) {
            setPostErrorMessage(error.response?.data?.message || 'Error voting');
            setTimeout(() => setPostErrorMessage(""), 3000);
        }
    };

	const replyRemoved = (replyId) => {
		if (!isAuthenticated) return;
		setReplies((prevReplies) => prevReplies.filter((r) => r?.post_id !== replyId));
	};
  
	const savePost = async () => {
		if (!isAuthenticated) return;
        try {
            if (isSaved) {
                await api.delete('/remove_saved_post', {
                    data: {
                        channelId: post?.parentChannel?.channel_id,
                        feedId: viewer?.feed_id,
                        postId: post?.post_id
                    }
                });
            } else {
                await api.post('/save_post', {
                    channelId: post?.parentChannel?.channel_id,
                    feedId: viewer?.feed_id,
                    postId: post?.post_id
                });
				if (!hasViewed) {
					await incrementViews(post?.post_id);
				}
            }
            setIsSaved(!isSaved);
			setTimeout(() => setPostErrorMessage(""), 3000);
        } catch (error) {
            setPostErrorMessage(error.response?.data?.message || 'Error saving post');
			setTimeout(() => setPostErrorMessage(""), 3000);
        }
    };

	const toggleLessonVisibility = async () => {
		try {
			const { data } = await api.post('/publish_lesson', { post_id: post?.post_id });
			if (data.success) {
				setIsLessonPrivate(data.is_private);
			}
		} catch {
			setPostErrorMessage('Failed to update visibility');
			setTimeout(() => setPostErrorMessage(''), 3000);
		}
	};

	const toggleFeedFollow = async () => {
		if (!isAuthenticated) { setShowLoginModal(true); return; }
		try {
			const url = isFollowingFeed ? 'unfollow_feed' : 'follow_feed';
			await api.post(`/${url}`, { followerId: viewer?.feed_id, followedFeedId: parentFeed?.feed_id });
			const followed = JSON.parse(localStorage.getItem('followedFeeds') || '[]');
			if (!isFollowingFeed) {
				if (!followed.some(f => f.feed_id === parentFeed.feed_id)) followed.push(parentFeed);
			} else {
				const idx = followed.findIndex(f => f.feed_id === parentFeed.feed_id);
				if (idx !== -1) followed.splice(idx, 1);
			}
			localStorage.setItem('followedFeeds', JSON.stringify(followed));
			if (parentFeed?.is_group) localStorage.removeItem("lessonsFeedMeta");
			if (parentFeed?.feed_id) {
				window.dispatchEvent(new CustomEvent('feedFollowChanged', { detail: { feedId: parentFeed.feed_id, isFollowing: !isFollowingFeed } }));
			}
			setIsFollowingFeed(!isFollowingFeed);
		} catch (error) {
			setPostErrorMessage(error.response?.data?.message || 'Error updating follow');
			setTimeout(() => setPostErrorMessage(''), 3000);
		}
	};

	const toggleRepost = async () => {
		if (!isAuthenticated) {
			setPostErrorMessage('Please log in to repost');
			setTimeout(() => setPostErrorMessage(""), 3000);
			return;
		}
		try {
			await incrementViews(post?.post_id);
			const response = await api.post('/toggle_repost', {
				postId: post?.post_id,
				feedId: viewer?.feed_id,
				isExternal: false
			});
			if (response.data?.success) {
				setHasReposted(response.data?.reposted);
				setRepostCount(response.data?.repost_count);
				window.dispatchEvent(new CustomEvent('repostToggled', {
					detail: {
						post_id: post?.post_id,
						is_reposted: response.data?.reposted,
						feed_id: viewer?.feed_id
					}
				}));
			}
		} catch (error) {
			setPostErrorMessage(error.response?.data?.message || 'Error reposting');
			setTimeout(() => setPostErrorMessage(""), 3000);
		}
	};

	const handleBookmarkClick = async () => {
		await incrementViews(post?.post_id);
		if (isSaved) {
			//Unsave directly by sending empty channelIds
			try {
				const response = await api.post('/save_post_to_channels', {
					postId: post.post_id,
					channelIds: [],
					isExternal: false,
					feedId: viewer?.feed_id,
					channelId: post.parentChannel?.channel_id || post.channel_id
				});
				if (response.data?.success) {
					setIsSaved(false);
				}
			} catch (error) {
				setPostErrorMessage(error.response?.data?.message || 'Error unsaving post');
				setTimeout(() => setPostErrorMessage(""), 3000);
			}
		} else {
			//Show modal to select channels
			setShowSaveModal(true);
		}
	};

	useEffect(() => {
		let timeoutId;
		if (post) {
			setIsLoaded(true);
		} else {
			timeoutId = setTimeout(() => setIsLoaded(true), 5000);
		}
		return () => clearTimeout(timeoutId);
	}, [post]);

	useEffect(() => {
		if (isAuthenticated && (isViewingOwnPost || feed?.isAdmin || feed?.isMod) && !canRemoveState) {
			setCanRemoveState(true);
		}
	}, [isViewingOwnPost, feed?.isAdmin, feed?.isMod, canRemoveState, isAuthenticated]);

	useEffect(() => {
		if (showReplies) {
			getReplies(post?.post_id);
			if (!hasViewed) {
				incrementViews(post?.post_id);
			}
		}
	}, [getReplies, hasViewed, incrementViews, post?.post_id, showReplies]);

	// Close dropdowns when clicking outside
	useEffect(() => {
		const handleClickOutside = (event) => {
			if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
				setShowOptionsDropdown(false);
			}
			if (repostDropdownRef.current && !repostDropdownRef.current.contains(event.target)) {
				setShowRepostDropdown(false);
			}
		};
		document.addEventListener('mousedown', handleClickOutside);
		return () => document.removeEventListener('mousedown', handleClickOutside);
	}, []);

	const toggleFullscreen = () => {
		const element = fullscreenRef.current
		if (!element) return
		const request =	element.requestFullscreen
			|| element.webkitRequestFullscreen
			|| element.mozRequestFullScreen
			|| element.msRequestFullscreen
		const exit = document.exitFullscreen
			|| document.webkitExitFullscreen
			|| document.mozCancelFullScreen
			|| document.msExitFullscreen
		document.fullscreenElement ? exit?.call(document) : request?.call(element)
	}

	//Fullscreen handling for different browsers
	useEffect(() => {
		const handler = () =>
			setIsFullscreenMode(
				Boolean(
					document.fullscreenElement
					|| document.webkitFullscreenElement
					|| document.mozFullScreenElement
					|| document.msFullscreenElement
				)
			)
		document.addEventListener('fullscreenchange', handler)
		document.addEventListener('webkitfullscreenchange', handler)
		document.addEventListener('mozfullscreenchange', handler)
		document.addEventListener('MSFullscreenChange', handler)
		return () => {
			document.removeEventListener('fullscreenchange', handler)
			document.removeEventListener('webkitfullscreenchange', handler)
			document.removeEventListener('mozfullscreenchange', handler)
			document.removeEventListener('MSFullscreenChange', handler)
		}
	}, [])

	const toggleReplies = () => {
		const scroller = document.querySelector('.channel-feed');
		const savedScrollTop = scroller?.scrollTop;
		setShowReplies((prev) => !prev);
		if (scroller && savedScrollTop !== undefined) {
			requestAnimationFrame(() => { scroller.scrollTop = savedScrollTop; });
		}
	};

	const isInteractiveElement = (el) => {
		const interactiveTags = ['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'A'];
		if (interactiveTags.includes(el.tagName)) return true;
		if (el.getAttribute('role') === 'button') return true;
		if (el.onclick || el.getAttribute('onclick')) return true;
		return false;
	};

	const handleLessonClick = (e) => {
		if (showFullLesson) return;
		let target = e.target;
		while (target && target !== e.currentTarget) {
			if (isInteractiveElement(target)) return;
			target = target.parentNode;
		}
		setShowFullLesson(true);
	};

	const handleContentHeightChange = (height) => {
		setContentHeight(height);
	};

	const handleOverflowChange = (overflowing) => {
		setIsOverflowing(overflowing);
		setShowExpandButton(overflowing);
	};

	const renderReplyContent = (reply) => {
		return (
			<div className="tree-reply-content">
				<div className="feed-info">
					<Link className="feed-link" to={`/u/${reply?.poster?.feed_name}`}>
						<FeedPhoto className="small-feed-photo" photo={reply?.poster?.feed_photo} alt="Feed" loading="lazy" />
						<p className="feed-list-text" style={feedNameFontSize(reply?.poster?.feed_name, 35, 80)}>{reply?.poster?.feed_name}</p>
					</Link>
				</div>
				<ContentDisplay isAuthenticated={isAuthenticated} content={reply?.content} onCodeAppChange={setHasCodeOrApp} showFullContent={false} showScrollBar={false} />
				<div className="tree-reply-footer">
					<p className="small-text">{reply?.upvotes - reply?.downvotes} votes</p>
					<Link to={`/${urlPrefix}/${post?.parentChannel?.feed?.feed_name}/${post?.parentChannel?.channel_name}/${post?.post_id}/reply`}>
						<button className="small-icon" title="Reply">
							<FaReply />
						</button>
					</Link>
					{reply?.replies > 0 && (
						<p className="small-text" style={{ margin: 0 }}>{reply?.replies} {reply?.replies === 1 ? 'reply' : 'replies'}</p>
					)}
				</div>
			</div>
		);
	};

	if (!isLoaded) {
		return <p className="small-text faded-text">Loading content…</p>;
	}

	const isLesson = post?.is_lesson && effectiveLessonContent;

	return (
		<><div className={`content-item ${isReply ? 'reply' : ''} ${isLesson ? 'lesson' : ''} ${isLesson && isLessonPrivate ? 'private-post' : ''}`} style={{
			...(showAsParent ? { borderBottomRightRadius: 0 } : {}),
			...(isQuoted ? { borderTopRightRadius: 0, borderBottomRightRadius: 0 } : {})
		}}>
			{postErrorMessage && <div className="small-text faded-text">{postErrorMessage}</div>}
			{post?.title && !isLesson && (
				<div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: 'var(--large-margin)' }}>
					<Link to={`/${urlPrefix}/${post?.parentChannel?.feed?.feed_name}/${post?.parentChannel?.channel_name}/${post?.post_id}`} className="title-container" onClick={() => incrementViews(post?.post_id)} style={{ display: 'block', flex: 1 }}>
						<span className="large-text" style={{ marginLeft: 0 }}>
							{post?.title || '\u00A0'}
						</span>
					</Link>
				</div>
			)}
			{post?.is_lesson && effectiveLessonContent?._streaming && !effectiveLessonContent?.sections?.length ? (
				<p className="small-text faded-text">Creating lesson...</p>
			) : post?.is_lesson && effectiveLessonContent?._error ? (
				<p className="small-text faded-text">{effectiveLessonContent._error}</p>
			) : post?.is_lesson && !effectiveLessonContent ? (
				<p className="small-text faded-text">Loading lesson...</p>
			) : isLesson ? (
				editingLesson ? (
					<LessonEditor
						lessonContent={effectiveLessonContent}
						postId={post.post_id}
						onClose={() => setEditingLesson(false)}
						onSaved={(updated) => setEditableLessonContent(updated)}
					/>
				) : (
				<>
				<div className="lesson-clip-wrapper">
					<button
						className="lesson-collapse-btn"
						onClick={() => setShowFullLesson(prev => !prev)}
						title={showFullLesson ? 'Show less' : 'Show more'}
					>
						{showFullLesson ? <FaChevronUp /> : <FaChevronDown />}
					</button>
					<div className={`lesson-clip ${showFullLesson ? 'lesson-clip-expanded' : ''}`} onClick={handleLessonClick} style={{ cursor: !showFullLesson ? 'pointer' : 'default' }}>
						<LessonContent lessonContent={effectiveLessonContent} openNextIds={openNextIds} openPrevIds={openPrevIds} postId={post.post_id} channelId={post.channel_id} feedId={post.poster_id} hideNextLessons={collapsed || !showFullLesson} hidePrevLessons={collapsed} initialChatMessages={post.chat_messages} maxSections={showFullLesson ? undefined : 1} nextLessons={post.next_lessons} onNextLesson={onNextLesson} onNextLessonsUpdate={collapsed ? setCollapsedNextLessons : undefined} onPrevLesson={onPrevLesson} onPrevLessonsUpdate={collapsed ? setCollapsedPrevLessons : undefined} prevLessons={prevLessons ?? post?.prev_lessons} />
						{!showFullLesson && (
							<>
								<div className="lesson-clip-fade" />
								<div className="lesson-click-to-expand">click to expand</div>
							</>
						)}
					</div>
				</div>
				{collapsed && showFullLesson && (onNextLesson || onPrevLesson) && (collapsedPrevLessons.length > 0 || (collapsedNextLessons.some(l => l.graph_id) && collapsedNextLessons.length > 0)) && (
					<div className="lesson-container">
					<div className="lesson-next-options">
						{collapsedPrevLessons.length > 0 && collapsedNextLessons.some(l => l.graph_id) && collapsedNextLessons.length > 0 && (
							<button
								className="lesson-nav-toggle"
								onClick={e => { e.stopPropagation(); setShowBranchPrevLessons(p => !p); }}
								title={showBranchPrevLessons ? 'Show next lessons' : 'Show previous lessons'}
							>
								<span className={showBranchPrevLessons ? 'active' : 'faded'}>Previous</span>
								<span className="toggle-slash">/</span>
								<span className={!showBranchPrevLessons ? 'active' : 'faded'}>Next</span>
							</button>
						)}
						<div className="lesson-next-list">
							{(showBranchPrevLessons ? collapsedPrevLessons : collapsedNextLessons).map(lesson => {
								const hasLesson = !!lesson.post_id;
								const isGenerating = showBranchPrevLessons ? false : (collapsedGeneratingNode === lesson.node_id || lesson.is_generating);
								return (
									<button
										key={lesson.node_id || lesson.post_id}
										className={`lesson-next-item${!hasLesson && !showBranchPrevLessons ? ' lesson-next-generate' : ''}${hasLesson && (showBranchPrevLessons ? openPrevIds.has(String(lesson.post_id)) : openNextIds.has(String(lesson.post_id))) ? ' open' : ''}`}
										disabled={isGenerating}
										onClick={async (e) => {
											e.stopPropagation();
											if (showBranchPrevLessons) {
												onPrevLesson(lesson);
											} else {
												if (!hasLesson) setCollapsedGeneratingNode(lesson.node_id);
												await onNextLesson(lesson);
												setCollapsedGeneratingNode(null);
											}
										}}
									>
										<div className="lesson-next-info">
											<span className="lesson-next-title">{lesson.title}</span>
											{lesson.description && <span className="lesson-next-desc">{lesson.description}</span>}
										</div>
										{showBranchPrevLessons ? (
											<FaArrowLeft className="lesson-next-arrow" />
										) : (
											isGenerating
												? <span className="lesson-next-generating">Creating lesson...</span>
												: hasLesson
													? <FaArrowRight className="lesson-next-arrow" />
													: <span className="lesson-next-badge">Create lesson</span>
										)}
									</button>
								);
							})}
						</div>
					</div>
					</div>
				)}
				</>
				)
			) : (
			<div ref={fullscreenRef}
				onClick={() => incrementViews(post?.post_id)}
				style={{
					position: 'relative',
					width: '100%',
					display: 'flex',
					flexDirection: 'column',
					...(isFullscreenMode
						? { height: '100vh', overflow: 'hidden' }
						: { height: 'auto', overflow: 'visible' })
				}}
			>
				<div ref={contentContainerRef} style={{
					position: 'relative',
					flex: isFullscreenMode ? 1 : 'initial',
					display: 'flex',
					flexDirection: 'column',
					overflow: isFullscreenMode ? 'hidden' : 'visible'
				}}>
					<div className="display-div" style={isFullscreenMode ? {
						flex: 1,
						display: 'flex',
						flexDirection: 'column',
						overflow: 'hidden',
						paddingLeft: 'var(--large-margin)',
						paddingRight: 'var(--large-margin)'
					} : {
						paddingLeft: 'var(--large-margin)',
						paddingRight: 'var(--large-margin)'
					}}>
						<ContentDisplay
							post={post}
							isAuthenticated={isAuthenticated}
							isFullscreen={isFullscreenMode}
							onCodeAppChange={setHasCodeOrApp}
							onOverflowChange={handleOverflowChange}
							showFullContent={showFullContent || isFullscreenMode}
							showScrollBar={!showExpandButton || showFullContent || isFullscreenMode}
							onHeightChange={handleContentHeightChange}
						/>
					</div>
				</div>
				<div className="content-footer" style={{ justifyContent: (showExpandButton && !isFullscreenMode) ? 'space-between' : 'flex-end' }}>
					{showExpandButton && !isFullscreenMode && (
						<button
							className="small-icon"
							onClick={(e) => {
								e.stopPropagation();
								setShowFullContent(!showFullContent);
								if (!showFullContent && contentContainerRef.current) {
									contentContainerRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
								};
								incrementViews(post?.post_id);
							}}
						>
							{showFullContent ? <FaChevronUp /> : <FaChevronDown />}
							<p className="icon-text">{showFullContent ? 'Show less' : 'Show more'}</p>
						</button>
					)}
					{(fullscreenRef.current?.requestFullscreen || fullscreenRef.current?.webkitRequestFullscreen) && hasCodeOrApp && (
						<button className="large-icon" onClick={toggleFullscreen} title={isFullscreenMode ? "Close full-screen" : "Full-screen"}>
							{isFullscreenMode ? <FaCompress /> : <FaExpand />}
						</button>
					)}
				</div>
			</div>
			)}
			<div className={`content-metadata${!post?.poster_id ? ' no-poster' : ''}`}>
				{!isDraft && isReply && !!post?.poster_id && (
					<div className="metadata-top-row">
						<div className="feed-info">
							<Link className="feed-link" onClick={() => incrementViews(post?.post_id)} to={display ? '/welcome' : `/u/${post?.poster?.feed_name}`}>
								<FeedPhoto className="small-feed-photo" photo={post?.poster?.feed_photo} loading="lazy" />
								<p className="feed-list-text" title={post?.poster?.feed_name}>{post?.poster?.feed_name ?? 'Anonymous'}</p>
							</Link>
						</div>
					</div>
				)}
				{!isDraft && !isReply && !!parentFeed?.feed_id && (
					<div className="metadata-top-row">
						<div className="feed-info">
							<Link className="feed-link" onClick={() => incrementViews(post?.post_id)} to={display ? '/welcome' : `/${urlPrefix}/${feedName}/${channelName}`}>
								<FeedPhoto className={`small-feed-photo${parentFeed?.is_group ? '' : ' circle'}`} photo={parentFeed?.feed_photo} loading="lazy" />
								<p className="feed-list-text" title={parentFeed?.feed_name}>{parentFeed?.feed_name}</p>
							</Link>
							{!display && isAuthenticated && viewer?.feed_id !== parentFeed?.feed_id && (
								<button className="follow-button" onClick={toggleFeedFollow}>
									{isFollowingFeed ? 'Unfollow' : 'Follow'}
								</button>
							)}
						</div>
					</div>
				)}
				<div className="metadata-bottom-row">
					{/* {!isDraft && (
						<div className="vote-container">
							{sharedPost ? (
								<p className="small-text">{FormatNumber(upvotes - downvotes)} {Math.abs(upvotes - downvotes) === 1 ? 'vote' : 'votes'}</p>
							) : (isAuthenticated || display) ? (
								!isViewingOwnPost ? (
									<div className="post-button-group">
										<button className={`large-icon ${hasUpvoted ? 'vote-disabled' : 'vote-enabled'} no-mar`} onClick={() => postVote(post?.post_id, 'upvote')} title={hasUpvoted ? 'Remove upvote' : 'Upvote'}>
											<FaArrowUp />
										</button>
										<p className="small-text">{FormatNumber(upvotes - downvotes)}</p>
										<button className={`large-icon ${hasDownvoted ? 'vote-disabled' : 'vote-enabled'} no-mar`} onClick={() => postVote(post?.post_id, 'downvote')} title={hasDownvoted ? 'Remove downvote' : 'Downvote'}>
											<FaArrowDown />
										</button>
									</div>
								) : (
									!post?.is_private && <p className="small-text">{FormatNumber(upvotes - downvotes)} {Math.abs(upvotes - downvotes) === 1 ? 'vote' : 'votes'}</p>
								)
							) : (
								<div className="post-button-group">
									<button className="large-icon no-mar" onClick={handleLoginRedirect} style={{ padding: 0 }} title="Login to vote">
										<FaArrowUp />
									</button>
									<p className="small-text no-mar">{FormatNumber(upvotes - downvotes)}</p>
									<button className="large-icon no-mar" onClick={handleLoginRedirect} style={{ padding: 0 }} title="Login to vote">
										<FaArrowDown />
									</button>
								</div>
							)}
						</div>
					)} */}
					{/* Replies hidden
					{!isDraft && !display && !sharedPost && !(post?.is_private && isViewingOwnPost) && (
						<div className="post-button-group reply-buttons">
							<button className="large-icon" data-content-id={post?.post_id} onClick={() => {
								if (showAsParent) {
									navigate(`/${urlPrefix}/${post?.parentChannel?.feed?.feed_name}/${post?.parentChannel?.channel_name}/${post?.post_id}`);
								} else {
									toggleReplies();
								}
							}} title={showAsParent ? "View Replies" : showReplies ? "Close Replies" : "Show Replies"}>
								{showReplies && !showAsParent ? <FaCommentSlash /> : <FaComments />}
								<p className="small-text" id={`reply-count-${post?.post_id}`}>{post?.replies}</p>
							</button>
						</div>
					)}
					*/}
					<div className="metadata-right-group">
						{!sharedPost && isAuthenticated && (post?.poster_id === viewer?.feed_id || canRemoveState || canEditLesson) && !showAsParent && (
							<div className="post-button-group options-buttons" style={{ position: 'relative', zIndex: showOptionsDropdown ? 1001 : 'auto' }} ref={dropdownRef}>
								<button className="large-icon" onClick={() => setShowOptionsDropdown(!showOptionsDropdown)} title="Options">
									<FaEllipsisV />
								</button>
								{showOptionsDropdown && (
									<div className="dropdown-menu dropdown-above">
										{post?.poster_id && viewer?.feed_id && post?.poster_id === viewer?.feed_id && (
											<button
												style={{
													display: 'flex',
													alignItems: 'center',
													gap: '8px',
													width: '100%',
													padding: '12px 16px',
													border: 'none',
													background: 'none',
													color: 'var(--lightest)',
													cursor: 'pointer',
													fontSize: '14px',
													textAlign: 'left'
												}}
												onClick={() => {
													setShowOptionsDropdown(false);
													navigate(
														isDraft
															? `/${urlPrefix}/${feed_name}/${channel_name}/${post?.draft_id}/edit`
															: `/${urlPrefix}/${post?.parentChannel?.feed?.feed_name}/${post?.parentChannel?.channel_name}/${post?.post_id}/edit`,
														{ state: { editData: post, isDraft: isDraft, parentPost: parent } }
													);
												}}
												onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--bg-hover)'}
												onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
											>
												<FaEdit /> {isReply ? "Edit Reply" : isDraft ? "Edit draft" : isLesson ? "Edit lesson" : "Edit post"}
											</button>
										)}
										{canEditLesson && effectiveLessonContent && (
											<button
												style={{
													display: 'flex',
													alignItems: 'center',
													gap: '8px',
													width: '100%',
													padding: '12px 16px',
													border: 'none',
													background: 'none',
													color: 'var(--lightest)',
													cursor: 'pointer',
													fontSize: '14px',
													textAlign: 'left'
												}}
												onClick={() => {
													setShowOptionsDropdown(false);
													setEditingLesson(true);
													setShowFullLesson(true);
												}}
												onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--bg-hover)'}
												onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
											>
												<FaEdit /> Edit lesson
											</button>
										)}
										{canEditLesson && (
											<button
												style={{
													display: 'flex',
													alignItems: 'center',
													gap: '8px',
													width: '100%',
													padding: '12px 16px',
													border: 'none',
													background: 'none',
													color: 'var(--lightest)',
													cursor: 'pointer',
													fontSize: '14px',
													textAlign: 'left'
												}}
												onClick={() => {
													setShowOptionsDropdown(false);
													setShowMoveLessonModal(true);
												}}
												onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--bg-hover)'}
												onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
											>
												<FaArrowsAlt /> Move lesson
											</button>
										)}
										{canEditLesson && (
											<button
												style={{
													display: 'flex',
													alignItems: 'center',
													gap: '8px',
													width: '100%',
													padding: '12px 16px',
													border: 'none',
													background: 'none',
													color: 'var(--lightest)',
													cursor: regenerating ? 'not-allowed' : 'pointer',
													fontSize: '14px',
													textAlign: 'left',
													opacity: regenerating ? 0.5 : 1
												}}
												onClick={regenerating ? undefined : regenerateLesson}
												onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--bg-hover)'}
												onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
											>
												<FaSync /> {regenerating ? 'Regenerating...' : 'Regenerate lesson'}
											</button>
										)}
										{canRemoveState && (
											<button
												style={{
													display: 'flex',
													alignItems: 'center',
													gap: '8px',
													width: '100%',
													padding: '12px 16px',
													border: 'none',
													background: 'none',
													color: '#ff4444',
													cursor: 'pointer',
													fontSize: '14px',
													textAlign: 'left',
												}}
												onClick={() => {
													setShowOptionsDropdown(false);
													deleteClick();
												}}
												onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--bg-hover)'}
												onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
											>
												<FaTrash /> {isReply ? "Delete Reply" : isDraft ? "Delete draft" : isLesson ? "Delete lesson" : "Delete post"}
											</button>
										)}
									</div>
								)}
							</div>
						)}
						{!sharedPost && !isDraft && isAuthenticated && (
							<div className="post-button-group save-share-buttons">
								<button className="large-icon" title={isSaved ? (isLesson ? 'Unsave lesson' : 'Unsave post') : (isLesson ? 'Save lesson' : 'Save post')} onClick={handleBookmarkClick}>
									{isSaved ? <FaBookmark /> : <FaRegBookmark />}
								</button>
								{!isLessonPrivate && (
									<div style={{ position: 'relative' }} ref={repostDropdownRef}>
										<button
											className="large-icon"
											style={{ color: hasReposted ? '#17bf63' : undefined }}
											title="Repost / Quote"
											onClick={() => setShowRepostDropdown(prev => !prev)}
										>
											<FaRetweet />
										</button>
										{showRepostDropdown && (
											<div className="dropdown-menu dropdown-above">
												<button
													style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%', padding: '12px 16px', border: 'none', background: 'none', color: 'var(--lightest)', cursor: 'pointer', fontSize: '14px', textAlign: 'left' }}
													onClick={() => { setShowRepostDropdown(false); toggleRepost(); }}
													onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--bg-hover)'}
													onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
												>
													<FaRetweet /> {hasReposted ? 'Remove repost' : 'Repost'}
												</button>
												<button
													style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%', padding: '12px 16px', border: 'none', background: 'none', color: 'var(--lightest)', cursor: 'pointer', fontSize: '14px', textAlign: 'left' }}
													onClick={async () => { setShowRepostDropdown(false); await incrementViews(post?.post_id); setShowQuoteModal(true); }}
													onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--bg-hover)'}
													onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
												>
													<FaQuoteRight /> Quote
												</button>
											</div>
										)}
									</div>
								)}
								{!isLessonPrivate && (
									<button className="large-icon" title={isLesson ? 'Share lesson' : 'Share post'} onClick={async () => { await incrementViews(post?.post_id); setShowShareModal(true); }}>
										<FaShare />
									</button>
								)}
								{post?.is_lesson && isViewingOwnPost && (
									<button className="large-icon visibility-toggle" title={isLessonPrivate ? 'Make public' : 'Make private'} onClick={toggleLessonVisibility}>
										{isLessonPrivate ? <><FaGlobe /> <span className="visibility-label">Make public</span></> : <><FaLock /> <span className="visibility-label">Make private</span></>}
									</button>
								)}
							</div>
						)}
						{!display && !post?.is_lesson && (
							<div className="date-container">
								<p className="small-text faded-text" style={{ margin: '0px', textAlign: 'right' }}>
									{!isReply && post_id ? new Date(post?.created_at).toLocaleDateString() : timeAgo}
								</p>
							</div>
						)}
					</div>
				</div>
			</div>
			{/* Replies hidden
			{!isReplyMode && showReplies && (
				<div className="reply-section">
					{isAuthenticated && !feed?.is_locked && (
						<div>
							<button
								className="large-icon"
								disabled={showAsParent}
								onClick={() => navigate(
									`/${urlPrefix}/${post?.parentChannel?.feed?.feed_name}/${post?.parentChannel?.channel_name}/${post?.post_id}/reply`,
									{ state: { replyingTo: post } } 
								)}
								title="Reply"
							>
								<FaReply /><p className="icon-text">Reply</p>
							</button>
						</div>
					)}
					{replies.length !== 0 ? (
						replies.map((reply) => (
							<ContentWidget
								canRemove={canRemoveState}
								feed={feed}
								key={reply?.post_id}
								onPostRemoved={replyRemoved}
								parent={post}
								post={reply}
								showAsParent={showAsParent} />
						))
					) : (
						<p className="small-text faded-text" style={{ marginLeft: '5px' }}>No replies</p>
					)}
					{replies.length > 0 && (
						<div className="replies-footer">
							<button className="small-icon" onClick={toggleReplies} title="Close Replies">
								<FaChevronUp />
							</button>
						</div>
					)}
				</div>
			)}
			*/}
		</div>
		<ConfirmModal isOpen={showDeleteConfirm} onConfirm={confirmDelete} onCancel={cancelDelete} title={`Delete ${pendingDeleteAction}`} message={`Are you sure you want to delete this ${pendingDeleteAction}?`} />
		<LoginModal isOpen={showLoginModal} onClose={() => setShowLoginModal(false)} message="Please log in to vote on posts." title="Login Required" />
		{showQuoteModal && <QuotePostModal post={post} onClose={() => setShowQuoteModal(false)} />}
		{showSaveModal && <SaveToChannelModal post={post} isExternal={false} onClose={() => setShowSaveModal(false)} onSaveComplete={(saved) => { setIsSaved(saved); }} />}
		{showShareModal && <SharePostModal post={post} isExternal={false} onClose={() => setShowShareModal(false)} />}
		{showMembershipModal && <MembershipModal isOpen={showMembershipModal} onClose={() => setShowMembershipModal(false)} message="Get membership to see post context notes." />}
		{showMoveLessonModal && <MoveLessonModal isOpen={showMoveLessonModal} onClose={() => setShowMoveLessonModal(false)} post={post} onMoved={() => window.location.reload()} />}
		</>
	);
};

export default ContentWidget;
