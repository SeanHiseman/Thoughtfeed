import api from '../api';
import { AuthContext } from '../components/authContext';
import { ChunkFeeds } from '../functions/chunkFeeds';
import CombinedFeedWidget from '../components/content/combinedFeedWidget';
import ContentWidget from '../components/content/contentWidget';
import FeedWidget from '../components/content/feedWidget';
import SwipeableAside from '../components/swipeableAside';
import useFeedsPerRow from '../functions/useFeedsPerRow';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';

const FETCH_LIMIT = 20;

const SearchResults = () => {
	const [combinedFeeds, setCombinedFeeds] = useState([]);
	const [errorMessage, setErrorMessage] = useState('');
	const [feedPage, setFeedPage] = useState(0);
	const [feeds, setFeeds] = useState([]);
	const [filterView, setFilterView] = useState('all');
	const [hasMoreFeeds, setHasMoreFeeds] = useState(true);
	const [hasMorePosts, setHasMorePosts] = useState(true);
	const [isLoading, setIsLoading] = useState(false);
	const [postPage, setPostPage] = useState(0);
	const [posts, setPosts] = useState([]);
	const [searchParams] = useSearchParams();
	const keyword = (searchParams.get('keyword') || '').trim();
	const { isAuthenticated, viewer } = useContext(AuthContext);
	const { rightClasses, updateFeeds, closeDrawers, mobileOpen } = useOutletContext();
	const [refreshTrigger, setRefreshTrigger] = useState(0);
	const shownPostIdsRef = useRef([]);
	const shownFeedIdsRef = useRef([]);
	const scrollRef = useRef(null);
	const feedsPerRow = useFeedsPerRow();

	const isMobile = () => window.matchMedia("(max-width:768px)").matches;

	const computedRightClasses = [
		rightClasses,
		isMobile() && mobileOpen === "right" ? "open" : ""
	].filter(Boolean).join(" ");

	const fetchPosts = useCallback(async (page = 0) => {
		try {
			setIsLoading(true);
			const recentUpvotes = JSON.parse(localStorage.getItem('recentUpvotes') || '[]');
			const response = await api.post('/search', {
				keyword,
				limit: FETCH_LIMIT,
				feedOffset: 0,
				postOffset: page * FETCH_LIMIT,
				recentUpvotes,
			});
			const { message, posts: newPosts, success } = response.data || {};
			if (!success) {
				setErrorMessage(message || 'Failed to fetch posts');
				setHasMorePosts(false);
				return;
			}
			if (!newPosts || newPosts.length === 0) {
				if (page === 0) {
					setPosts([]);
					shownPostIdsRef.current = [];
					setErrorMessage(message || '');
				}
				setHasMorePosts(false);
				return;
			}
			if (page === 0) {
				setPosts(newPosts);
				shownPostIdsRef.current = newPosts.map(p => p?.post_id);
			} else {
				setPosts(prev => [...prev, ...newPosts]);
				shownPostIdsRef.current = [...shownPostIdsRef.current, ...newPosts.map(p => p?.post_id)];
			}
		} catch (error) {
			setErrorMessage(error.response?.data?.message || 'Failed to fetch posts');
			setHasMorePosts(false);
		} finally {
			setIsLoading(false);
		}
	}, [keyword]);

	const fetchFeeds = useCallback(async (page = 0) => {
		try {
			const recentUpvotes = JSON.parse(localStorage.getItem('recentUpvotes') || '[]');
			const response = await api.post('/search', {
				keyword,
				limit: 60,
				feedOffset: page * 60,
				postOffset: 0,
				recentUpvotes
			});
			const newFeeds = response.data?.feeds || [];
			if (page === 0) {
				setCombinedFeeds(response.data?.combinedFeeds || []);
			}
			if (newFeeds.length === 0) {
				setHasMoreFeeds(false);
				return;
			}
			if (page === 0) {
				setFeeds(newFeeds);
				shownFeedIdsRef.current = newFeeds.map(f => f?.feed_id);
			} else {
				setFeeds(prev => [...prev, ...newFeeds]);
				shownFeedIdsRef.current = [...shownFeedIdsRef.current, ...newFeeds.map(f => f?.feed_id)];
			}
		} catch (error) {
			setErrorMessage(error.response?.data?.message || 'Failed to fetch feeds');
			setHasMoreFeeds(false);
		}
	}, [keyword]);

	const loadMore = useCallback(async () => {
		if (isLoading || (!hasMorePosts && !hasMoreFeeds)) return;
		setIsLoading(true);
		if (hasMorePosts) {
			const next = postPage + 1;
			await fetchPosts(next);
			setPostPage(next);
		}
		if (hasMoreFeeds) {
			const next = feedPage + 1;
			await fetchFeeds(next);
			setFeedPage(next);
		}
		setIsLoading(false);
	}, [isLoading, fetchPosts, fetchFeeds, postPage, feedPage, hasMorePosts, hasMoreFeeds]);

	const handlePostRemoved = (removedId) => {
		setPosts(prev => prev.filter(p => p.post_id !== removedId));
	};

	const handleScroll = useCallback(() => {
		const element = scrollRef.current;
		if (!element || isLoading) return;
		const threshold = window.innerHeight * 1.5;
		if (element.scrollTop + element.clientHeight >= element.scrollHeight - threshold) {
			loadMore();
		}
	}, [loadMore, isLoading]);

	const renderPostWidget = (post) => (
		<div key={`post-${post?.post_id}`} className="large-mar-bottom">
			{post?.parentPost && <ContentWidget post={post.parentPost} showAsParent />}
			<ContentWidget onPostRemoved={handlePostRemoved} post={post} parent={post?.parentPost || null} />
		</div>
	);

	const combinedItems = useMemo(() => {
		if (filterView !== 'all') return [];
		const allFeeds = [...combinedFeeds, ...feeds];
		const feedTriplets = ChunkFeeds(allFeeds, feedsPerRow).map(f => ({ type: 'feedTriplet', data: f }));
		const postItems = posts.map(p => ({ type: 'post', data: p }));
		const interspersed = [];
		const POSTS_PER_BLOCK = 5;
		let postIndex = 0;
		let feedIndex = 0;
		while (postIndex < postItems.length || feedIndex < feedTriplets.length) {
			for (let i = 0; i < POSTS_PER_BLOCK && postIndex < postItems.length; i++) {
				interspersed.push(postItems[postIndex]);
				postIndex++;
			}
			if (feedIndex < feedTriplets.length) {
				interspersed.push(feedTriplets[feedIndex]);
				feedIndex++;
			}
		}
		return interspersed;
	}, [filterView, combinedFeeds, posts, feeds, feedsPerRow]);

	useEffect(() => {
		if (!keyword) return;
		setIsLoading(true);
		setCombinedFeeds([]);
		setFeedPage(0);
		setPostPage(0);
		setFeeds([]);
		setPosts([]);
		setHasMorePosts(true);
		setHasMoreFeeds(true);
		shownPostIdsRef.current = [];
		shownFeedIdsRef.current = [];
		Promise.all([fetchPosts(0), fetchFeeds(0)]).then(() => setIsLoading(false));
	}, [fetchPosts, fetchFeeds, keyword]);

	useEffect(() => {
		if (!refreshTrigger || !keyword) return;
		setIsLoading(true);
		setCombinedFeeds([]);
		setFeedPage(0);
		setPostPage(0);
		setFeeds([]);
		setPosts([]);
		setHasMorePosts(true);
		setHasMoreFeeds(true);
		shownPostIdsRef.current = [];
		shownFeedIdsRef.current = [];
		Promise.all([fetchPosts(0), fetchFeeds(0)]).then(() => setIsLoading(false));
	}, [refreshTrigger, fetchPosts, fetchFeeds, keyword]);

	const visibleFeeds = useMemo(() => {
		if (filterView === 'subjects') return feeds.filter(f => f.is_group && !f.is_combined_feed);
		if (filterView === 'users') return feeds.filter(f => !f.is_group && !f.is_combined_feed);
		return feeds;
	}, [feeds, filterView]);

	const isInitialLoad = isLoading && posts.length === 0 && feeds.length === 0;

	const FILTER_OPTIONS = [
		{ key: 'all', label: 'All' },
		{ key: 'lessons', label: 'Lessons' },
		{ key: 'subjects', label: 'Subjects' },
		{ key: 'users', label: 'Users' },
	];

	document.title = 'Search';
	return (
		<div className="standard-container">
			<div ref={scrollRef} onScroll={handleScroll} className="channel-feed">
				{isInitialLoad ? (
					<span className="text-xl faded-text">Loading results...</span>
				) : (posts.length === 0 && feeds.length === 0) ? (
					<span className="text-xl faded-text">{keyword ? "No results found" : "Enter a search term"}</span>
				) : (
					<>
						{filterView === 'all' && (
							<div className="flex flex-col w-99">
								{combinedItems.map((item, idx) =>
									item.type === 'post' ? (
										renderPostWidget(item.data)
									) : (
										<div key={`feedtriplet-${idx}`} className="grid grid-cols-3 feed-card-grid gap-3 w-full large-mar-bottom">
											{item.data.map(feed => feed?.is_combined_feed ? (
												<CombinedFeedWidget key={feed.feed_id} feed={feed} onFollowChange={updateFeeds} />
											) : (
												<FeedWidget key={feed.feed_id} feed={feed} isAuthenticated={isAuthenticated} updateFeeds={updateFeeds} viewerId={viewer?.feed_id} />
											))}
										</div>
									)
								)}
							</div>
						)}
						{filterView === 'lessons' && (
							posts.length === 0 && !isLoading
								? <span className="large-text faded-text">No matches for this filter</span>
								: <div className="flex flex-col w-99">{posts.map(post => renderPostWidget(post))}</div>
						)}
						{filterView === 'subjects' && (() => {
							const subjectFeeds = [...combinedFeeds, ...visibleFeeds];
							return subjectFeeds.length === 0 && !isLoading
								? <span className="large-text faded-text">No matches for this filter</span>
								: (
									<div className="flex flex-col w-99">
										<div className="grid grid-cols-3 feed-card-grid gap-3 w-full large-mar-bottom">
											{subjectFeeds.map(feed => feed?.is_combined_feed ? (
												<CombinedFeedWidget key={feed.feed_id} feed={feed} onFollowChange={updateFeeds} />
											) : (
												<FeedWidget key={feed.feed_id} feed={feed} isAuthenticated={isAuthenticated} updateFeeds={updateFeeds} viewerId={viewer?.feed_id} />
											))}
										</div>
									</div>
								);
						})()}
						{filterView === 'users' && (
							visibleFeeds.length === 0 && !isLoading
								? <span className="large-text faded-text">No matches for this filter</span>
								: (
									<div className="flex flex-col w-99">
										<div className="grid grid-cols-3 feed-card-grid gap-3 w-full large-mar-bottom">
											{visibleFeeds.map(feed => (
												<FeedWidget key={feed.feed_id} feed={feed} isAuthenticated={isAuthenticated} updateFeeds={updateFeeds} viewerId={viewer?.feed_id} />
											))}
										</div>
									</div>
								)
						)}
						{isLoading && <p className="text-lg faded-text flex justify-center py-4">Loading more...</p>}
					</>
				)}
			</div>
			<SwipeableAside className={computedRightClasses} position="right" isOpen={mobileOpen === "right"} onClose={closeDrawers}>
				{keyword && <p className="large-text bold">Results for "{keyword}"</p>}
				<nav className="channel-list">
					<ul>
						{FILTER_OPTIONS.map(opt => (
							<li key={opt.key} className={`channel-link ${filterView === opt.key ? 'selected' : ''}`} onClick={() => setFilterView(opt.key)}>
								{opt.label}
							</li>
						))}
					</ul>
				</nav>
				<div className="error-message">{errorMessage}</div>
			</SwipeableAside>
		</div>
	);
};

export default SearchResults;
